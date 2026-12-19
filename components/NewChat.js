import { Avatar, Box, Flex, Heading, IconButton, Input, InputGroup, Text } from "@chakra-ui/react";
import { MessageSquarePlus, Search } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { recipientOptions } from "../utils/chat.mjs";
import { useChats } from "./ChatSession";

function SectionTitle({ index }) {
    const { draftCount, recentCount } = useChats();
    let title;
    if (index === 0 && draftCount) title = "Drafts";
    else if (index === draftCount) title = recentCount ? "Recent conversations" : "Your conversations";
    else if (index === draftCount + recentCount) title = "Other conversations";
    else return null;

    return <Text role="presentation" px={4} pt={2} fontSize="sm" fontWeight="medium" color="fg.muted">{title}</Text>;
}

function RecipientDetails({ option, term }) {
    const { id, recipient, username, saved } = option;
    return (
        <>
            <Avatar.Root>
                {id ? <Avatar.Fallback name={username} /> : (
                    <Avatar.Fallback><MessageSquarePlus size={20} aria-hidden="true" /></Avatar.Fallback>
                )}
            </Avatar.Root>
            <Box minW={0}>
                <Text fontWeight="medium" truncate>{username || "Start a new chat"}</Text>
                <Text fontSize="sm" color="fg.muted" overflowWrap="anywhere">{recipient}</Text>
                {id && term === recipient.toLowerCase() && (
                    <Text color="blue.fg" fontSize="xs">{saved ? "Open existing chat" : "Resume draft"}</Text>
                )}
            </Box>
        </>
    );
}

export default function NewChat({ email, inputRef, onClose, onSelect }) {
    const { chats } = useChats();
    const [input, setInput] = useState("");
    const [index, setIndex] = useState(-1);
    const [error, setError] = useState("");
    const [opening, setOpening] = useState(false);
    const highlighted = useRef(null);
    const { term, options, error: validation } = recipientOptions(chats, input, email);
    const problem = validation || error;
    const active = index < options.length ? index : -1;

    useEffect(() => {
        highlighted.current?.scrollIntoView({ block: "nearest" });
    }, [active]);

    async function select(option) {
        if (opening || validation) return;
        if (!option) {
            setError("Enter a complete email address or choose a conversation.");
            return;
        }
        setOpening(true);
        setError("");
        try {
            await onSelect(option);
        } catch {
            setError("Couldn’t open the conversation. Please try again.");
            setOpening(false);
        }
    }

    function selectedOption() {
        if (active >= 0) return options[active];
        if (!term) return;
        // A partial email must never open the wrong person on Enter.
        if (term.includes("@") && options[0]?.recipient.toLowerCase() !== term) return;
        return options[0];
    }

    function handleKey(event) {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") {
            event.preventDefault();
            void select(selectedOption());
        } else if (options.length && event.key === "ArrowDown") {
            event.preventDefault();
            setIndex((active + 1) % options.length);
        } else if (options.length && event.key === "ArrowUp") {
            event.preventDefault();
            setIndex(active <= 0 ? options.length - 1 : active - 1);
        }
    }

    function hint() {
        if (problem) return problem;
        if (opening) return "Opening chat…";
        if (!term) return "Search your chats or enter a new email address.";
        if (!options.length) return "No matches. Enter a full email to start a chat.";
        return options[0].id ? "Your conversations" : "Check the address before sending.";
    }

    return (
        <Flex className="new-chat" direction="column" flex={1} minH={0} aria-busy={opening}
            onKeyDown={event => {
                if (event.key === "Escape" && !opening && !event.nativeEvent.isComposing) onClose();
            }}>
            <Flex align="center" gap={2} p={3} minH="81px">
                <IconButton aria-label="Back to chats" variant="ghost" onClick={onClose} disabled={opening}>
                    <svg className="chat-back" viewBox="0 0 24 24" width="20" height="20" fill="none"
                        stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                        <path d="M4 12h16" />
                        <path d="M4 12l8-8" />
                        <path d="M4 12l8 8" />
                    </svg>
                </IconButton>
                <Heading size="md">New chat</Heading>
            </Flex>
            <Box px={4} pb={3}>
                <InputGroup startElement={<Search size={17} aria-hidden="true" />}>
                    <Input autoFocus ref={inputRef} role="combobox" aria-label="Name or email address"
                        placeholder="Name or email address" value={input} inputMode="email"
                        autoComplete="off" autoCapitalize="none" spellCheck={false} readOnly={opening}
                        aria-controls="chat-options" aria-expanded="true" aria-autocomplete="list"
                        aria-activedescendant={active < 0 ? undefined : `chat-option-${active}`}
                        aria-invalid={!!problem} aria-describedby="chat-hint"
                        onKeyDown={handleKey} onChange={event => {
                            setInput(event.target.value);
                            setIndex(-1);
                            setError("");
                        }} />
                </InputGroup>
                <Text id="chat-hint" fontSize="sm" mt={2} color={problem ? "fg.error" : "fg.muted"}
                    role={problem ? "alert" : "status"}>
                    {hint()}
                </Text>
            </Box>
            <Box id="chat-options" role="listbox" aria-label="Recipients" overflowY="auto" flex={1}>
                {options.map((option, i) => (
                    <Fragment key={option.id || option.recipient}>
                        {!term && <SectionTitle index={i} />}
                        <Flex role="option" id={`chat-option-${i}`} aria-selected={active === i}
                            ref={active === i ? highlighted : null}
                            align="center" gap={3} px={4} py={3} cursor="pointer"
                            bg={active === i ? "blue.subtle" : undefined} _hover={{ bg: "bg.muted" }}
                            onMouseDown={event => event.preventDefault()} onClick={() => select(option)}>
                            <RecipientDetails option={option} term={term} />
                        </Flex>
                    </Fragment>
                ))}
            </Box>
        </Flex>
    );
}
