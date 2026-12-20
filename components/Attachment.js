import { Box, Button, Dialog, Flex, IconButton, Image, Portal, Text } from "@chakra-ui/react";
import { Clock, Download, Eye, EyeOff, FileText, Film, ImageIcon, Infinity as Forever, Music, Paperclip, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { auth } from "../firebaseconfig";
import { attachmentRequest, attachmentsEnabled, fileError, fileSize, limits, mediaType } from "../utils/attachments.mjs";
import { useChats } from "./ChatSession";

function FileInfo({ file, type, time, previewButton }) {
    const Icon = { image: ImageIcon, video: Film, audio: Music }[type.split("/")[0]] ?? FileText;
    return (
        <Flex gap={3} align="center" minW={0}>
            <Icon size={22} style={{ flexShrink: 0 }} />
            <Box minW={0} flex={1}>
                <Flex align="center" justify="space-between" gap={1}>
                    <Text fontSize="sm" fontWeight="semibold" overflowWrap="anywhere" dir="auto">{file.name}</Text>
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
    if (type.startsWith("audio/")) return <audio ref={show} aria-label={name} controls style={{ width: "100%" }} />;
    return null;
}

export function AttachmentPicker({ chat }) {
    const input = useRef(null);
    const { editAttachment, send } = useChats();
    const { permanent, sending, uploadedId } = chat.draft ?? {};
    const [localPreview, setLocalPreview] = useState(null);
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
                disabled={!!sending} onClick={() => file ? setOpen(true) : input.current.click()}>
                <Paperclip size={19} />
            </IconButton>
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
                                <Button bg="#1E293B" color="white" onClick={() => {
                                    close();
                                    if (localPreview) return;
                                    void send(chat);
                                }}>{localPreview ? "Done" : "Send file"}</Button>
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

export function AttachmentMessage({ file, chatId, id, time }) {
    const [preview, setPreview] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const expiry = file.expiresAt?.toMillis();
    const [expired, setExpired] = useState(() => expiry <= Date.now());
    const type = mediaType(file.contentType);
    useEffect(() => {
        if (!expiry || expired) return;
        let timer;
        function check() {
            const remaining = expiry - Date.now();
            if (remaining > 0) timer = setTimeout(check, Math.min(remaining, 2_147_483_647));
            else setExpired(true);
        }
        check();
        return () => clearTimeout(timer);
    }, [expiry, expired]);

    async function open(download) {
        setBusy(true);
        setError("");
        try {
            let data = preview;
            if (!data) {
                const { url } = await attachmentRequest(auth.currentUser, "download", { chatId, id });
                const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" });
                if (!response.ok) throw new Error("File unavailable.");
                data = await response.blob();
            }
            if (!download) return setPreview(data.slice(0, data.size, type));
            const link = document.createElement("a");
            link.href = URL.createObjectURL(data.slice(0, data.size, "application/octet-stream"));
            link.download = file.name;
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        } catch (error) {
            setError(error.message);
        } finally {
            setBusy(false);
        }
    }

    const previewLabel = preview ? "Close preview" : "Preview";
    const previewButton = !expired && type !== "application/octet-stream" && (
        <IconButton size="2xs" variant="plain" color="inherit" minW="24px" h="24px"
            aria-label={previewLabel} title={previewLabel} aria-expanded={!!preview}
            disabled={busy} onClick={() => preview ? setPreview(null) : open(false)}>
            {preview ? <EyeOff size={16} /> : <Eye size={16} />}
        </IconButton>
    );

    return (
        <Flex direction="column" gap={1} w="min(15rem, 67vw)" maxW="100%">
            <FileInfo file={file} type={type} time={time} previewButton={previewButton} />
            {expired ? <Text fontSize="xs">File expired</Text> : <>
                {preview && <Preview file={preview} type={type} name={file.name} />}
                <Flex align="center" justify="space-between" gap={2} fontSize="xs">
                    <Flex align="center" gap={1} opacity={0.8}>
                        {expiry ? <><Clock size={13} /> Expires {new Date(expiry).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</>
                            : <><Forever size={15} /> Never expires</>}
                    </Flex>
                    <Button size="xs" variant="plain" color="inherit" px={0} h="26px" gap={1}
                        _hover={{ textDecoration: "underline" }} disabled={busy} onClick={() => open(true)}>
                        <Download size={14} /> Download
                    </Button>
                </Flex>
                {busy && <Text role="status" fontSize="xs">Loading file…</Text>}
                {error && <Text role="alert" fontSize="xs">{error}</Text>}
            </>}
        </Flex>
    );
}
