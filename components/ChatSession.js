import { collection, FieldPath, limit, onSnapshot, orderBy, query, updateDoc, where } from "firebase/firestore";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useCollection } from "react-firebase-hooks/firestore";
import { db } from "../firebaseconfig";
import { chatIdFor, hasDraft, sendChatMessage } from "../utils/chat.mjs";
import { attachmentErrorMessage, sendAttachment } from "../utils/attachments.mjs";
import getChatDisplayName from "../utils/getChatDisplayName";
import getOtherEmail from "../utils/getOtherEmail";

const ChatContext = createContext(null);

export function useChats() {
    return useContext(ChatContext);
}

function useConversations(user) {
    const email = user.email.toLowerCase();
    const displayName = user.displayName?.trim();
    const submittedNames = useRef(new Map());
    const membership = user.email === email
        ? where("users", "array-contains", email)
        : where("users", "array-contains-any", [user.email, email]);
    const [snapshot, loading, error] = useCollection(query(collection(db, "chats"), membership), {
        snapshotListenOptions: { includeMetadataChanges: true },
    });

    useEffect(() => {
        if (!displayName || !snapshot) return;
        const nameField = new FieldPath("displayNames", email);
        for (const chat of snapshot.docs) {
            if (chat.metadata.hasPendingWrites || chat.get(nameField) === displayName) continue;
            if (submittedNames.current.get(chat.id) === displayName) continue;
            submittedNames.current.set(chat.id, displayName);
            void updateDoc(chat.ref, nameField, displayName).catch(error => {
                console.warn("Couldn’t save the chat display name.", error.code);
            });
        }
    }, [displayName, email, snapshot]);

    const saved = useMemo(() => {
        const chats = new Map();
        for (const doc of snapshot?.docs ?? []) {
            const { users, displayNames } = doc.data();
            const recipient = getOtherEmail(users, user);
            if (!recipient) continue;
            chats.set(doc.id, {
                id: doc.id,
                recipient,
                saved: true,
                pending: doc.metadata.hasPendingWrites,
                username: getChatDisplayName(displayNames, recipient),
            });
        }
        return chats;
    }, [snapshot, user]);

    return { saved, loading, error };
}

// Only messages have timestamps. Keep one latest-message listener per saved chat.
function useLastMessageTimes(saved) {
    const [times, setTimes] = useState(new Map());
    const listeners = useRef(new Map());

    useEffect(() => {
        const subscriptions = listeners.current;
        return () => {
            for (const unsubscribe of subscriptions.values()) unsubscribe();
            subscriptions.clear();
        };
    }, []);

    useEffect(() => {
        for (const [id, unsubscribe] of listeners.current) {
            if (saved.has(id)) continue;
            unsubscribe();
            listeners.current.delete(id);
        }

        for (const { id, pending } of saved.values()) {
            if (pending || listeners.current.has(id)) continue;
            const messages = collection(db, "chats", id, "messages");
            const latest = query(messages, orderBy("timestamp", "desc"), limit(1));
            const unsubscribe = onSnapshot(latest, snapshot => {
                if (snapshot.metadata.hasPendingWrites) return;
                const time = snapshot.docs[0]?.get("timestamp")?.toMillis?.() ?? 0;
                setTimes(previous => new Map(previous).set(id, time));
            }, error => console.warn("Couldn’t load the last message time.", error.code));
            listeners.current.set(id, unsubscribe);
        }
    }, [saved]);

    return times;
}

function mergeDrafts(saved, drafts) {
    const chats = new Map(saved);
    for (const [id, draft] of drafts) {
        const chat = saved.get(id);
        if (chat) {
            // Firestore shows a new chat locally before the server allows message reads.
            const creating = chat.pending && draft.recipient && draft.sending;
            chats.set(id, { ...chat, saved: !creating, draft });
        } else if (draft.recipient) {
            chats.set(id, {
                id,
                recipient: draft.recipient,
                username: getChatDisplayName(null, draft.recipient),
                saved: false,
                draft,
            });
        }
    }
    return chats;
}

// One instance per signed-in user, kept across page changes but never persisted.
export function ChatSession({ user, children }) {
    const { saved, loading, error } = useConversations(user);
    const [drafts, setDrafts] = useState(new Map());
    const lastMessageTimes = useLastMessageTimes(saved);
    const composer = useRef(null);
    const uploads = useRef(new Map());

    useEffect(() => {
        const active = uploads.current;
        return () => {
            for (const controller of active.values()) controller.abort();
            active.clear();
        };
    }, []);

    const chatsById = mergeDrafts(saved, drafts);
    const draftChats = [];
    const conversations = [];
    for (const chat of chatsById.values()) {
        if (hasDraft(chat.draft)) draftChats.push(chat);
        else if (saved.has(chat.id)) conversations.push(chat);
    }
    draftChats.sort((a, b) => b.draft.editedAt - a.draft.editedAt);
    const lastTime = chat => lastMessageTimes.get(chat.id) ?? 0;
    conversations.sort((a, b) => lastTime(b) - lastTime(a));

    function updateDraft(id, update) {
        setDrafts(previous => {
            const next = new Map(previous);
            const draft = update(previous.get(id) ?? {});
            if (draft) next.set(id, draft);
            else next.delete(id);
            return next;
        });
    }

    function editDraft(id, text) {
        const editedAt = Date.now();
        updateDraft(id, draft => ({ ...draft, text, editedAt, error: "" }));
    }

    function editAttachment(id, changes) {
        const editedAt = Date.now();
        updateDraft(id, draft => ({ ...draft, error: "", ...changes, editedAt }));
    }

    async function startChat(recipient) {
        const id = await chatIdFor(user.email, recipient);
        updateDraft(id, draft => ({ ...draft, recipient }));
        return id;
    }

    async function send(chat) {
        const { id, draft } = chat;
        const text = draft?.text;
        if (!hasDraft(draft) || draft.sending || uploads.current.has(id)) return;

        if (draft.file) {
            const controller = new AbortController();
            uploads.current.set(id, controller);
            const update = changes => updateDraft(id, current => ({ ...current, ...changes }));
            update({ sending: true, progress: draft.uploadedId ? 100 : 0, error: "" });
            try {
                await sendAttachment(user, chat, controller.signal, update);
                // The API can finish before the new chat reaches our Firestore listener.
                updateDraft(id, () => {
                    if (chat.saved && !text) return null;
                    return { recipient: draft.recipient, text, editedAt: draft.editedAt };
                });
            } catch (error) {
                update({ sending: false, error: controller.signal.aborted ? "Upload cancelled." : attachmentErrorMessage(error) });
            } finally {
                uploads.current.delete(id);
            }
            return;
        }

        updateDraft(id, current => ({ ...current, sending: true, error: "" }));
        try {
            await sendChatMessage(db, chat, user.email, text.trim());
            // Keep any new text typed while the previous message was sending.
            updateDraft(id, current => current.text === text ? null : { ...current, sending: false });
        } catch {
            updateDraft(id, current => ({
                ...current,
                sending: false,
                error: "Couldn’t send your message. Please try again.",
            }));
        }
    }

    const session = {
        chatsById, loading, error, startChat, editDraft, editAttachment, send, composer,
        cancelUpload: id => uploads.current.get(id)?.abort(),
        chats: [...draftChats, ...conversations],
        draftCount: draftChats.length,
        recentCount: conversations.slice(0, 10).filter(chat => lastTime(chat) > 0).length,
    };
    return <ChatContext.Provider value={session}>{children}</ChatContext.Provider>;
}
