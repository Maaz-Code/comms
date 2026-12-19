import { collection, FieldPath, query, updateDoc, where } from "firebase/firestore";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useCollection } from "react-firebase-hooks/firestore";
import { db } from "../firebaseconfig";
import { chatIdFor, sendChatMessage } from "../utils/chat.mjs";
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
    const [recentIds, setRecentIds] = useState([]);
    const composer = useRef(null);

    const chatsById = mergeDrafts(saved, drafts);
    // Empty drafts can be open in the composer without appearing in the sidebar.
    const isVisible = chat => chat && (saved.has(chat.id) || chat.draft?.text?.trim());
    const recent = recentIds.map(id => chatsById.get(id)).filter(isVisible);
    const others = [...chatsById.values()].filter(chat => isVisible(chat) && !recentIds.includes(chat.id));
    others.sort((a, b) => a.username.localeCompare(b.username));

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
        updateDraft(id, draft => ({ ...draft, text, error: "" }));
    }

    function rememberChat(id) {
        setRecentIds(ids => [id, ...ids.filter(other => other !== id)].slice(0, 10));
    }

    async function startChat(recipient) {
        const id = await chatIdFor(user.email, recipient);
        updateDraft(id, draft => ({ ...draft, recipient }));
        return id;
    }

    async function send(chat) {
        const { id, draft } = chat;
        const text = draft?.text;
        if (!text?.trim() || draft.sending) return;

        updateDraft(id, current => ({ ...current, sending: true, error: "" }));
        try {
            await sendChatMessage(db, chat, user.email, text.trim());
            // Keep any new text typed while the previous message was sending.
            updateDraft(id, current => current.text === text ? null : { ...current, sending: false });
            rememberChat(id);
        } catch {
            updateDraft(id, current => ({
                ...current,
                sending: false,
                error: "Couldn’t send your message. Please try again.",
            }));
        }
    }

    const session = {
        chats: [...recent, ...others],
        recentCount: recent.length,
        chatsById, loading, error, rememberChat, startChat, editDraft, send, composer,
    };
    return <ChatContext.Provider value={session}>{children}</ChatContext.Provider>;
}
