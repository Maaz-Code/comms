import { Box, Button, Dialog, Flex, IconButton, Image, Portal, Spinner, Text } from "@chakra-ui/react";
import { Clock, Download, Eye, EyeOff, FileText, Film, ImageIcon, Infinity as Forever, Mic, Music, Paperclip, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { auth } from "../firebaseconfig";
import { AudioPlayer, VoiceRecorder } from "./Audio";
import {
    attachmentErrorMessage, attachmentsEnabled, downloadAttachment, fileAvailability,
    fileError, fileSize, limits, mediaType,
} from "../utils/attachments.mjs";
import { useChats } from "./ChatSession";

function FileName({ name }) {
    const [expanded, setExpanded] = useState(false);
    // Let CSS shorten the beginning while keeping the end and extension visible.
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const prefix = Array.from(stem).slice(0, -4).join("");
    return (
        <Flex as="button" type="button" minW={0} textAlign="start" fontSize="sm" fontWeight="semibold" cursor="pointer"
            title={name} aria-label={name} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? <Text as="span" overflowWrap="anywhere" whiteSpace="pre-wrap" dir="auto">{name}</Text> : <>
                <Text as="span" truncate whiteSpace="pre" dir="auto">{prefix}</Text>
                <Text as="span" truncate whiteSpace="pre" flexShrink={0} maxW="100%">{name.slice(prefix.length)}</Text>
            </>}
        </Flex>
    );
}

function FileInfo({ file, type, time, previewButton, expired }) {
    const voiceNote = type.startsWith("audio/") && file.name.startsWith("voice-note-");
    const Icon = voiceNote ? Mic : { image: ImageIcon, video: Film, audio: Music }[type.split("/")[0]] ?? FileText;
    return (
        <Flex gap={3} align="center" minW={0} opacity={expired ? 0.65 : 1}>
            <Icon size={22} style={{ flexShrink: 0 }} />
            <Box minW={0} flex={1}>
                <Flex align="center" justify="space-between" gap={1}>
                    <FileName name={file.name} />
                    {previewButton}
                </Flex>
                <Flex justify="space-between" gap={1} wrap="wrap">
                    <Text fontSize="xs" opacity={0.85}>{fileSize(file.size)}</Text>
                    {time}
                </Flex>
            </Box>
        </Flex>
    );
}

function Preview({ file, type, name, height = "45dvh" }) {
    const show = useCallback(element => {
        const url = URL.createObjectURL(file);
        element.src = url;
        return () => URL.revokeObjectURL(url);
    }, [file]);
    if (type.startsWith("image/")) return <Image ref={show} alt={name} fit="contain" maxH={height} rounded="lg" />;
    if (type.startsWith("video/")) return <video ref={show} aria-label={name} controls playsInline style={{ maxHeight: height }} />;
    if (type.startsWith("audio/")) return <AudioPlayer file={file} name={name} />;
    return null;
}

export function AttachmentPicker({ chat }) {
    const input = useRef(null);
    const { editAttachment, send } = useChats();
    const { permanent, sending, uploadedId } = chat.draft ?? {};
    const [localPreview, setLocalPreview] = useState(null);
    const [recording, setRecording] = useState(false);
    const file = chat.draft?.file ?? localPreview;
    const [open, setOpen] = useState(false);
    const change = changes => editAttachment(chat.id, changes);

    function close() {
        setOpen(false);
        setLocalPreview(null);
    }

    function choose(event) {
        const selected = event.target.files?.[0];
        event.target.value = "";
        if (!selected) return;
        const error = fileError(selected);
        if (error) return change({ error });
        if (attachmentsEnabled) change({ file: selected, permanent: false, uploadedId: null });
        else setLocalPreview(selected);
        setOpen(true);
    }

    return (
        <>
            <input type="file" hidden ref={input} onChange={choose} />
            <IconButton aria-label={file ? "Review attachment" : "Attach file"} variant="ghost" type="button"
                title={attachmentsEnabled ? "Attach file" : "Attach file (local preview only)"}
                disabled={!!sending || recording} onClick={() => file ? setOpen(true) : input.current.click()}>
                <Paperclip size={19} />
            </IconButton>
            <VoiceRecorder
                disabled={!!file || !!sending}
                onRecordingChange={setRecording}
                onError={message => change({ error: message })}
                onRecorded={recorded => {
                    const error = fileError(recorded);
                    if (error) return change({ error });
                    if (attachmentsEnabled) change({ file: recorded, permanent: false, uploadedId: null });
                    else setLocalPreview(recorded);
                    setOpen(true);
                }}
            />
            {file && <Dialog.Root open={open} onOpenChange={event => { if (!event.open) close(); }} placement="center" scrollBehavior="inside">
                <Portal>
                    <Dialog.Backdrop />
                    <Dialog.Positioner p={3}>
                        <Dialog.Content rounded="2xl">
                            <Dialog.Header justifyContent="space-between" alignItems="center">
                                <Dialog.Title>{localPreview ? "Attachment preview" : "Send attachment"}</Dialog.Title>
                                <IconButton size="sm" aria-label="Close" variant="ghost" onClick={close}><X /></IconButton>
                            </Dialog.Header>
                            <Dialog.Body>
                                <Flex direction="column" gap={4}>
                                    <FileInfo file={file} type={mediaType(file.type)} />
                                    <Preview file={file} name={file.name} type={mediaType(file.type)} height="22dvh" />
                                    {localPreview && <Text role="status" fontSize="sm">
                                        This file is only on your device. Ask the administrator to enable file sharing to send it.
                                    </Text>}
                                    {!localPreview && <Flex align="center" justify="space-between" gap={3} wrap="wrap">
                                        <Text fontSize="sm" color="fg.muted">
                                            {permanent ? "No expiration date" : "Expires in " + limits.days + " days"}
                                        </Text>
                                        <Flex as="label" align="center" gap={2} fontSize="sm" cursor="pointer">
                                            <input type="checkbox" checked={!!permanent} disabled={!!uploadedId}
                                                onChange={event => change({ permanent: event.target.checked })} />
                                            Never expire
                                        </Flex>
                                    </Flex>}
                                </Flex>
                            </Dialog.Body>
                            <Dialog.Footer>
                                {!localPreview && <Button variant="ghost" onClick={() => {
                                    change({ file: null, uploadedId: null });
                                    close();
                                }}>Remove</Button>}
                                <Button className="send-button" onClick={() => {
                                    close();
                                    if (!localPreview) void send(chat);
                                }}>
                                    {localPreview ? "Done" : "Send file"}
                                </Button>
                            </Dialog.Footer>
                        </Dialog.Content>
                    </Dialog.Positioner>
                </Portal>
            </Dialog.Root>}
        </>
    );
}

export function AttachmentDraft({ chat }) {
    const { cancelUpload, editAttachment, send } = useChats();
    const { file, permanent, progress, sending, uploadedId, error } = chat.draft;
    let status = permanent ? "Never expires" : "Expires after " + limits.days + " days";
    if (sending) status = uploadedId ? "Sending…" : "Uploading " + progress + "%";
    return (
        <Flex align="center" gap={3} bg="bg.muted" rounded="lg" p={3}>
            <Box flex={1} minW={0}>
                <FileInfo file={file} type={mediaType(file.type)} />
                <Text fontSize="xs" mt={1} role="status">{status}</Text>
                {sending && <progress aria-label="Upload progress" value={progress} max={100} style={{ width: "100%" }} />}
            </Box>
            {error && <Button type="button" size="sm" onClick={() => send(chat)}>Retry</Button>}
            <IconButton type="button" variant="ghost" aria-label={sending ? "Cancel upload" : "Remove attachment"}
                disabled={sending && !!uploadedId} onClick={() => sending ? cancelUpload(chat.id)
                    : editAttachment(chat.id, { file: null, uploadedId: null })}><X /></IconButton>
        </Flex>
    );
}

export function AttachmentMessage({ file, chatId, id, time, fromMe }) {
    const [preview, setPreview] = useState(null);
    const [busy, setBusy] = useState(null);
    const [error, setError] = useState("");
    const expiry = file.expiresAt?.toMillis();
    const [now, setNow] = useState(Date.now);
    const { label, expired, soon, nextChange } = fileAvailability(expiry, now);
    const type = mediaType(file.contentType);
    useEffect(() => {
        if (!nextChange) return;
        // A 30-day delay exceeds the browser's maximum timeout.
        const delay = Math.min(nextChange - Date.now(), 2_147_483_647);
        const timer = setTimeout(() => setNow(Date.now()), delay);
        return () => clearTimeout(timer);
    }, [nextChange, now]);

    async function open(action) {
        setBusy(action);
        setError("");
        try {
            const data = preview ?? await downloadAttachment(auth.currentUser, chatId, id);
            if (action === "preview") return setPreview(data.slice(0, data.size, type));
            const link = document.createElement("a");
            link.href = URL.createObjectURL(data.slice(0, data.size, "application/octet-stream"));
            link.download = file.name;
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        } catch (error) {
            setError(attachmentErrorMessage(error));
        } finally {
            setBusy(null);
        }
    }

    const previewLabel = preview ? "Close preview" : "Preview";
    const previewButton = !expired && type !== "application/octet-stream" && (
        <IconButton size="2xs" variant="plain" color="inherit" minW="24px" h="24px"
            aria-label={previewLabel} title={previewLabel} aria-expanded={!!preview}
            disabled={!!busy} aria-busy={busy === "preview"} onClick={() => preview ? setPreview(null) : open("preview")}>
            {busy === "preview" ? <Spinner boxSize="16px" /> : preview ? <EyeOff size={16} /> : <Eye size={16} />}
        </IconButton>
    );

    return (
        <Flex direction="column" gap={1} w="min(15rem, 67vw)" maxW="100%">
            <FileInfo file={file} type={type} time={time} previewButton={previewButton} expired={expired} />
            {!expired && preview && <Preview file={preview} type={type} name={file.name} />}
            <Flex align="center" justify="space-between" gap={1} fontSize="xs">
                <Flex align="center" gap={1} opacity={soon ? 1 : 0.8}
                    color={soon ? (fromMe ? "#FCD34D" : "#92400E") : "inherit"}>
                    {expiry == null ? <Forever size={15} /> : <Clock size={13} />} {label}
                </Flex>
                {!expired && <Button size="xs" variant="plain" color="inherit" px={0} h="26px" gap={1}
                    _hover={{ textDecoration: "underline" }} disabled={!!busy} aria-busy={busy === "download"}
                    onClick={() => open("download")}>
                    {busy === "download" ? <Spinner boxSize="14px" /> : <Download size={14} />} Download
                </Button>}
            </Flex>
            {!expired && error && <Text role="alert" fontSize="xs">{error}</Text>}
        </Flex>
    );
}
