import { chatIdFor, sendChatMessage } from "../utils/chat.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { deleteApp, initializeApp } from "firebase/app";
import {
    collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore,
    query, serverTimestamp, setDoc, where,
} from "firebase/firestore";

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !emulator && "Start the Firestore emulator and set FIRESTORE_EMULATOR_HOST";
const denied = { code: "permission-denied" };

function connect(t, claims) {
    const [host, port] = emulator.split(":");
    const app = initializeApp({ projectId: "demo-comms" }, crypto.randomUUID());
    t.after(() => deleteApp(app));
    const db = getFirestore(app);
    connectFirestoreEmulator(db, host, Number(port), {
        mockUserToken: claims && { sub: app.name, ...claims },
    });
    return db;
}

test("only verified chat participants can access chats and messages", { skip }, async t => {
    const email = "person@example.com";
    const id = crypto.randomUUID();

    function client(claims) {
        const db = connect(t, claims);
        const chat = doc(db, "chats", id);
        return {
            chat,
            inbox: query(collection(db, "chats"), where("users", "array-contains", email)),
            message: doc(chat, "messages", "first"),
        };
    }

    const participant = client({ email, email_verified: true });
    const users = [email, "recipient@example.com"];
    const message = { sender: email, text: "Hello", timestamp: serverTimestamp() };
    await setDoc(participant.chat, { users });
    await setDoc(participant.message, message);
    // Only the server can publish attachment metadata or reserve shared storage.
    await assert.rejects(setDoc(doc(participant.message.parent), {
        ...message, attachment: { pathname: "attachments/forged" },
    }), denied);
    const usage = doc(participant.chat.firestore, "attachmentUsage", "storage");
    await assert.rejects(getDoc(usage), denied);
    await assert.rejects(setDoc(usage, { bytes: 0 }), denied);
    assert.ok((await getDoc(participant.chat)).exists());
    assert.ok((await getDocs(participant.inbox)).docs.some(chat => chat.id === id));
    assert.equal((await getDoc(participant.message)).data().text, message.text);

    for (const claims of [
        undefined, { email }, { email, email_verified: false }, { email_verified: true },
        { email: "other@example.com", email_verified: true },
    ]) {
        const blocked = client(claims);
        await assert.rejects(getDoc(blocked.chat), denied);
        await assert.rejects(getDocs(blocked.inbox), denied);
        await assert.rejects(getDoc(blocked.message), denied);
        await assert.rejects(setDoc(doc(blocked.chat.parent), { users }), denied);
        await assert.rejects(setDoc(doc(blocked.message.parent), message), denied);
    }
});

test("a first message creates a shared conversation atomically", { skip }, async t => {
    const verified = email => connect(t, { email, email_verified: true });
    const a = `First-${crypto.randomUUID()}@example.com`;
    const b = "second@example.com";
    const alice = verified(a);
    const bob = verified(b);
    const id = await chatIdFor(a, b);
    const chat = { id, recipient: b, saved: false };
    const inbox = query(collection(alice, "chats"), where("users", "array-contains", a.toLowerCase()));
    await assert.rejects(sendChatMessage(alice, chat, a, "   "), denied);
    assert.ok((await getDocs(inbox)).empty);
    await assert.rejects(sendChatMessage(alice, { ...chat, saved: true }, a, "No parent"), denied);

    await Promise.all([
        sendChatMessage(alice, chat, a, "Hi"),
        sendChatMessage(bob, { id, recipient: a, saved: false }, b, "Hello"),
    ]);
    assert.deepEqual((await getDocs(inbox)).docs.map(chat => chat.id), [id]);
    const messages = collection(bob, "chats", id, "messages");
    assert.equal((await getDocs(messages)).size, 2);
    await sendChatMessage(alice, { ...chat, saved: true }, a, "Follow-up");
    assert.equal((await getDocs(messages)).size, 3);
    const outsider = "outsider@example.com";
    await assert.rejects(sendChatMessage(verified(outsider), { ...chat, saved: true }, outsider, "No"), denied);
    await assert.rejects(sendChatMessage(alice, { ...chat, saved: true }, b, "Wrong sender"), denied);
});
