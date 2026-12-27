import { Avatar, Button, Center, Flex, Heading, IconButton, Input, Spinner, Text } from "@chakra-ui/react";
import { collection, orderBy, query, Timestamp } from "firebase/firestore";
import { ArrowLeft, Check, Copy, MessageSquare, Send } from "lucide-react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { memo, useEffect, useRef, useState } from "react";
import { useCollection } from "react-firebase-hooks/firestore";
import Sidebar from "../../components/Sidebar";
import { auth, db } from "../../firebaseconfig";
import { useChats } from "../../components/ChatSession";
import { AttachmentDraft, AttachmentMessage, AttachmentPicker } from "../../components/Attachment";
import { attachmentsEnabled } from "../../utils/attachments.mjs";
import { hasDraft } from "../../utils/chat.mjs";

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dateTimeFormat = new Intl.DateTimeFormat(undefined, {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
});
const fullDateTimeFormat = new Intl.DateTimeFormat(undefined, {
    year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
});

function MessageTime({ timestamp, today }) {
    if (!(timestamp instanceof Timestamp)) return null;
    const sentAt = timestamp.toDate();
    if (Number.isNaN(sentAt.getTime())) return null;

    let formatter = fullDateTimeFormat;
    if (sentAt.toDateString() === today.toDateString()) {
        formatter = timeFormat;
    } else if (sentAt.getFullYear() === today.getFullYear()) {
        formatter = dateTimeFormat;
    }

    return (
        <Text as="time" dateTime={sentAt.toISOString()} alignSelf="flex-end" fontSize="xs" opacity={0.85}
            whiteSpace="nowrap" flexShrink={0}>
            {formatter.format(sentAt)}
        </Text>
    );
}

function EmptyChat({ chat }) {
    return (
        <Center flex={1} flexDirection="column" gap={2} textAlign="center" px={3}>
            <Center bg="#B9D0EC" color="black" rounded="2xl" boxSize="76px" mb={3} position="relative"
                boxShadow="inset 0 2px 1px #ffffff80, 0 3px #829dbd" aria-hidden="true">
                <MessageSquare size={52} />
                {chat.draft?.text?.trim() && <span className="typing-dots draft-dots"><i /><i /><i /></span>}
            </Center>
            <Heading size="lg" overflowWrap="anywhere">{chat.username}</Heading>
            <Text color="fg.muted" overflowWrap="anywhere">{chat.recipient}</Text>
            <Text mt={2} fontSize="sm" color="fg.muted">
                {chat.saved ? "Send the first message." : "This chat starts when you send a message."}
            </Text>
        </Center>
    );
}

function Composer({ chat }) {
    const { editDraft, send, composer } = useChats();
    const { text = "", sending, error, file } = chat.draft ?? {};

    // Focus the composer on desktop without opening the mobile keyboard.
    useEffect(() => {
        const input = composer.current;
        const desktop = window.matchMedia("(min-width: 48em)").matches;
        if (desktop && !file && input && document.activeElement === document.body) {
            input.focus({ preventScroll: true });
            input.setSelectionRange(input.value.length, input.value.length);
        }
    }, [file, composer]);

    return (
        <Flex as="form" direction="column" gap={2} p={3} borderTopWidth="1px"
            mb={auth.emulatorConfig ? "4rem" : 0} onSubmit={event => {
            event.preventDefault();
            void send(chat);
        }}>
            {error && <Text role="alert" color="fg.error">{error}</Text>}
            {file && <AttachmentDraft chat={chat} />}
            <Flex align="center" gap={2}>
                <Input
                    ref={composer}
                    aria-label="Message"
                    placeholder={file ? "Send or remove the file first" : "Type a message…"}
                    disabled={!!file}
                    minW={0}
                    autoComplete="off"
                    value={text}
                    onChange={event => editDraft(chat.id, event.target.value)}
                />
                <AttachmentPicker chat={chat} />
                <IconButton
                    aria-label={file ? "Send file" : "Send message"}
                    type="submit"
                    className="send-button"
                    loading={!!sending}
                    disabled={!hasDraft(chat.draft) || sending}
                >
                    <Send size={18} />
                </IconButton>
            </Flex>
        </Flex>
    );
}

function MessageBubble({ message, email, today, animatedMessageId }) {
    const [copied, setCopied] = useState(false);
    const [copyFailed, setCopyFailed] = useState(false);
    const resetCopyState = useRef(null);
    const { sender, text, timestamp, attachment } = message.data({ serverTimestamps: "estimate" });
    useEffect(() => () => clearTimeout(resetCopyState.current), []);
    if (typeof text !== "string") return null;

    const time = <MessageTime timestamp={timestamp} today={today} />;
    const fromMe = typeof sender === "string" && sender.toLowerCase() === email.toLowerCase();
    const compactText = !attachment && !text.includes("\n") && Array.from(text).length <= 24;
    const sentAt = timestamp instanceof Timestamp ? timestamp.toDate() : null;
    const isToday = sentAt && !Number.isNaN(sentAt.getTime()) && sentAt.toDateString() === today.toDateString();
    const copy = !attachment && text && (
        <IconButton
            type="button"
            size="2xs"
            minW="24px"
            h="24px"
            variant="ghost"
            color="fg.muted"
            aria-label={copied ? "Message copied" : copyFailed ? "Could not copy message" : "Copy message"}
            title={copied ? "Copied" : copyFailed ? "Copy failed" : "Copy message"}
            onClick={async () => {
                clearTimeout(resetCopyState.current);
                setCopied(false);
                setCopyFailed(false);
                try {
                    await navigator.clipboard.writeText(text);
                    setCopied(true);
                    resetCopyState.current = setTimeout(() => setCopied(false), 900);
                } catch {
                    setCopyFailed(true);
                    resetCopyState.current = setTimeout(() => setCopyFailed(false), 1600);
                }
            }}
        >
            {copied ? <Check size={15} /> : <Copy size={14} />}
        </IconButton>
    );

    const bubble = (
        <Flex
            direction={{ base: compactText && isToday ? "row" : "column", md: compactText ? "row" : "column" }}
            alignItems={{ base: compactText && isToday ? "flex-end" : undefined, md: compactText ? "flex-end" : undefined }}
            gap={1}
            bg={fromMe ? "#1E293B" : "bg.muted"}
            color={fromMe ? "white" : "fg"}
            borderRadius="lg"
            minW={0}
            maxW="85%"
            px={3}
            py={2}
        >
            {attachment && (attachmentsEnabled
                ? <AttachmentMessage time={time} file={attachment} chatId={message.ref.parent.parent.id} id={message.id} fromMe={fromMe} />
                : <Text fontSize="sm">File sharing is unavailable.</Text>)}
            {text && <Text minW={0} overflowWrap="anywhere" whiteSpace="pre-wrap">{text}</Text>}
            {(!attachment || !attachmentsEnabled) && time}
        </Flex>
    );

    return (
        <Flex
            className={message.id === animatedMessageId ? "message-rise" : undefined}
            w="100%"
            align="center"
            justify={fromMe ? "flex-end" : "flex-start"}
            gap={1}
        >
            {fromMe && copy}
            {bubble}
            {!fromMe && copy}
        </Flex>
    );
}

const History = memo(function History({ snapshot, email, animatedMessageId }) {
    const today = new Date();
    return snapshot?.docs.map(message => (
        <MessageBubble key={message.id} message={message} email={email} today={today} animatedMessageId={animatedMessageId} />
    ));
});

function Messages({ chat, email }) {
    const list = useRef(null);
    const nearBottom = useRef(true);
    const hasInitialSnapshot = useRef(false);
    const startedAsDraft = useRef(!chat.saved);
    const [animatedMessageId, setAnimatedMessageId] = useState(null);
    const messages = chat.saved ? collection(db, "chats", chat.id, "messages") : null;
    const [snapshot, loading, error] = useCollection(messages && query(messages, orderBy("timestamp")));
    const lastMessage = snapshot?.docs.at(-1);
    const lastMessageKey = lastMessage && `${lastMessage.id}:${lastMessage.metadata.hasPendingWrites}`;

    useEffect(() => {
        if (!snapshot) return;
        let frame;
        if (!hasInitialSnapshot.current) {
            hasInitialSnapshot.current = true;
            if (startedAsDraft.current && snapshot.docs.length) {
                frame = requestAnimationFrame(() => {
                    setAnimatedMessageId(snapshot.docs[snapshot.docs.length - 1].id);
                });
            }
        } else {
            const added = snapshot.docChanges().filter(change => change.type === "added");
            if (added.length) {
                frame = requestAnimationFrame(() => {
                    setAnimatedMessageId(added[added.length - 1].doc.id);
                });
            }
        }
        return () => cancelAnimationFrame(frame);
    }, [snapshot]);

    useEffect(() => {
        if (nearBottom.current && list.current) {
            list.current.scrollTop = list.current.scrollHeight;
        }
    }, [lastMessageKey]);

    let content;
    if (!chat.saved || snapshot?.empty) {
        content = <EmptyChat chat={chat} />;
    } else if (loading) {
        content = <Spinner alignSelf="center" role="status" aria-label="Loading messages" />;
    } else if (error) {
        content = <Text role="alert" color="red.600">Couldn’t load messages. Refresh to try again.</Text>;
    } else {
        content = <History snapshot={snapshot} email={email} animatedMessageId={animatedMessageId} />;
    }

    return (
        <>
            <Flex
                ref={list}
                flex={1}
                minH={0}
                direction="column"
                p={4}
                gap={2}
                overflowY="auto"
                onScroll={event => {
                    const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
                    nearBottom.current = scrollHeight - scrollTop - clientHeight < 60;
                }}
            >
                {content}
            </Flex>
            {!error && <Composer chat={chat} />}
            <style jsx global>{`
                @keyframes message-rise {
                    from { opacity: 0.65; transform: translateY(12px); }
                    to { opacity: 1; transform: translateY(0); }
                }
                .message-rise { animation: message-rise 180ms ease-out both; }
                @media (prefers-reduced-motion: reduce) {
                    .message-rise { animation: none; }
                }
            `}</style>
        </>
    );
}

function Conversation({ chatId, user }) {
    const { chatsById, loading, error } = useChats();
    const chat = chatsById.get(chatId);
    const name = chat?.username;

    return (
        <Flex as="main" flex={1} minW={0} direction="column" bg="bg.subtle">
            <Flex as="header" align="center" gap={3} p={3} minH="81px" borderBottomWidth="1px">
                <Button asChild variant="ghost" display={{ base: "inline-flex", md: "none" }}>
                    <Link href="/"><ArrowLeft size={18} /> Chats</Link>
                </Button>
                {name && <Avatar.Root><Avatar.Fallback name={name} /></Avatar.Root>}
                <Heading as="h1" size="md" truncate>{name || "Conversation"}</Heading>
            </Flex>
            {loading ? (
                <Center flex={1}><Spinner role="status" aria-label="Loading conversation" /></Center>
            ) : error || !chat ? (
                <Center flex={1} p={4}>
                    <Text role="alert" color="red.600">
                        {error && error.code !== "permission-denied"
                            ? "Couldn’t load this chat. Refresh to try again."
                            : "This chat is unavailable."}
                    </Text>
                </Center>
            ) : (
                <Messages chat={chat} email={user.email} />
            )}
        </Flex>
    );
}

export default function Chat({ user }) {
    const router = useRouter();
    const { id } = router.query;

    if (!router.isReady) {
        return <Center minH="100dvh"><Spinner role="status" aria-label="Opening chat" /></Center>;
    }
    if (typeof id !== "string" || !id || id.includes("/")) {
        return (
            <Center minH="100dvh" flexDirection="column" gap={3}>
                <Text role="alert">This chat is unavailable.</Text>
                <Button asChild><Link href="/">Back to chats</Link></Button>
            </Center>
        );
    }

    return (
        <Flex h="100dvh">
            <Head><title>Comms</title></Head>
            <Sidebar user={user} activeChatId={id} />
            <Conversation key={id} chatId={id} user={user} />
        </Flex>
    );
}
