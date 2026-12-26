import { Avatar, Button, Flex, Spinner, Text, useDisclosure } from "@chakra-ui/react";
import { signOut } from "firebase/auth";
import { Mic, Paperclip, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useRef, useState } from "react";
import { auth } from "../firebaseconfig";
import { toaster } from "../utils/toasters";
import { hasDraft } from "../utils/chat.mjs";
import { useChats } from "./ChatSession";
import NewChat from "./NewChat";

function ProfileHeader({ user }) {
    const router = useRouter();
    const [signingOut, setSigningOut] = useState(false);
    const [signOutError, setSignOutError] = useState("");

    async function handleSignOut() {
        setSigningOut(true);
        setSignOutError("");
        try {
            await signOut(auth);
            toaster.success({ title: "Signed out" });
            await router.replace("/");
        } catch {
            setSignOutError("Couldn’t sign out. Please try again.");
        } finally {
            setSigningOut(false);
        }
    }

    return (
        <>
            <Flex justifyContent="space-between" align="center" gap={3} p={3} minH="81px">
                <Flex align="center" gap={3} minW={0}>
                    <Avatar.Root>
                        <Avatar.Fallback name={user.displayName || user.email} />
                        {user.photoURL && <Avatar.Image src={user.photoURL} />}
                    </Avatar.Root>
                    <Text fontSize="lg" truncate>{user.displayName || user.email}</Text>
                </Flex>
                <Button variant="ghost" colorPalette="red" size="sm" loading={signingOut} onClick={handleSignOut}>
                    Sign out
                </Button>
            </Flex>
            {signOutError && <Text role="alert" color="red.600" px={4}>{signOutError}</Text>}
        </>
    );
}

function ChatList({ activeChatId }) {
    const { chats, loading, error } = useChats();
    if (error) return <Text role="alert" color="red.600" p={4}>Couldn’t load your chats. Refresh to try again.</Text>;
    if (loading) return <Spinner alignSelf="center" m={4} role="status" aria-label="Loading chats" />;
    if (!chats.length) return <Text p={4} color="fg.muted">Start a chat using someone’s email address.</Text>;

    return chats.map(({ id, username, draft }) => (
        <Flex
            key={id}
            asChild
            align="center"
            gap={3}
            p={3}
            bg={id === activeChatId ? "blue.subtle" : undefined}
            _hover={{ bg: "bg.muted" }}
            _focusVisible={{ outlineOffset: "-2px" }}
        >
            <Link href={`/chat/${encodeURIComponent(id)}`} aria-current={id === activeChatId ? "page" : undefined}>
                <Avatar.Root><Avatar.Fallback name={username} /></Avatar.Root>
                <Text truncate>{username}</Text>
                {hasDraft(draft) && (
                    <Flex align="center" gap={1} fontSize="xs" color="fg.muted" ml="auto" flexShrink={0}>
                        {draft.file && !draft.sending && (draft.file.name.startsWith("voice-note-")
                            ? <Mic size={13} aria-label="Voice note" />
                            : <Paperclip size={13} aria-label="Attachment" />)}
                        {draft.sending ? "Sending…" : "Draft"}
                    </Flex>
                )}
            </Link>
        </Flex>
    ));
}

export default function Sidebar({ user, activeChatId }) {
    const router = useRouter();
    const { open, onClose, onOpen } = useDisclosure();
    const { loading, error, startChat, composer } = useChats();
    const search = useRef(null);
    const trigger = useRef(null);

    function closeSearch() {
        onClose();
        requestAnimationFrame(() => (composer.current || trigger.current)?.focus());
    }

    useEffect(() => {
        function handleShortcut(event) {
            if (event.isComposing) return;
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && !loading && !error) {
                event.preventDefault();
                if (open) search.current?.focus();
                else onOpen();
            }
        }
        window.addEventListener("keydown", handleShortcut);
        return () => window.removeEventListener("keydown", handleShortcut);
    }, [open, loading, error, onOpen]);

    async function selectChat({ id, recipient }) {
        const chatId = id || await startChat(recipient);
        if (chatId !== activeChatId) {
            const opened = await router.push(`/chat/${encodeURIComponent(chatId)}`);
            if (!opened) throw new Error("Navigation cancelled");
        }
        closeSearch();
    }

    return (
        <Flex
            as="aside"
            aria-label="Chats"
            className={open ? "choosing-chat" : undefined}
            display={activeChatId && !open ? { base: "none", md: "flex" } : "flex"}
            w={{ base: "100%", md: "330px" }}
            h="100dvh"
            flexShrink={0}
            borderEnd="1px solid"
            borderColor="gray.200"
            direction="column"
        >
            {open ? (
                <NewChat email={user.email} inputRef={search}
                    onClose={closeSearch} onSelect={selectChat} />
            ) : (
                <>
                    <ProfileHeader user={user} />
                    <Button ref={trigger} colorPalette="blue" variant="subtle" mx={5} my={3} onClick={onOpen}
                        aria-keyshortcuts="Control+k Meta+k" disabled={loading || !!error}>
                        <Plus size={18} aria-hidden="true" /> New Chat
                    </Button>

                    <Flex as="nav" aria-label="Conversations" overflowY="auto" direction="column" flex={1}>
                        <ChatList activeChatId={activeChatId} />
                    </Flex>
                </>
            )}
        </Flex>
    );
}
