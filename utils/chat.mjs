import { collection, doc, serverTimestamp, writeBatch } from "firebase/firestore";

export function hasDraft(draft) {
    return Boolean(draft?.text?.trim() || draft?.file);
}

export function participants(email, recipient) {
    return [email.toLowerCase(), recipient.toLowerCase()].sort();
}

// Keep the original ID format so either participant can start the same thread.
export async function chatIdFor(email, recipient) {
    const users = participants(email, recipient);
    const encoder = new TextEncoder();
    const pair = `${encoder.encode(users[0]).length}:${users.join("")}`;
    const digest = await crypto.subtle.digest("SHA-256", encoder.encode(pair));
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function sendChatMessage(db, chat, sender, text) {
    const ref = doc(db, "chats", chat.id);
    const batch = writeBatch(db);
    if (!chat.saved) {
        const users = participants(sender, chat.recipient);
        batch.set(ref, { users }, { merge: true });
    }
    batch.set(doc(collection(ref, "messages")), { sender, text, timestamp: serverTimestamp() });
    await batch.commit();
}

export function isValidEmail(email) {
    const [local, domain, extra] = email.split("@");
    if (!local || !domain || extra !== undefined) return false;
    if (email.length > 254 || local.length > 64) return false;
    if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return false;

    return (
        /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local) &&
        /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)
    );
}

export function recipientOptions(chats, input, currentEmail) {
    const term = input.trim().toLowerCase();
    if (!term) return { term, options: chats };
    if (term === currentEmail.toLowerCase()) {
        return { term, options: [], error: "Enter someone else’s email address." };
    }

    const existing = chats.find(chat => chat.recipient.toLowerCase() === term);
    if (existing) return { term, options: [existing] };

    const options = chats.filter(({ recipient, username }) =>
        recipient.toLowerCase().includes(term) || username.toLowerCase().includes(term)
    );
    if (isValidEmail(term)) options.unshift({ recipient: term });
    return { term, options };
}
