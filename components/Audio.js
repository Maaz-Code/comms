import { Box, Flex, IconButton, Text } from "@chakra-ui/react";
import { Mic, Pause, Play, Square, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

function clock(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
    const value = Math.floor(seconds);
    return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

export function AudioPlayer({ file, name = "Audio message" }) {
    const audio = useRef(null);
    const [playing, setPlaying] = useState(false);
    const [current, setCurrent] = useState(0);
    const [duration, setDuration] = useState(0);

    const attachAudio = useCallback(element => {
        if (!element || !file) return;
        const objectUrl = URL.createObjectURL(file);
        element.src = objectUrl;
        element.load();
        return () => {
            element.pause();
            element.removeAttribute("src");
            element.load();
            URL.revokeObjectURL(objectUrl);
        };
    }, [file]);
    const setAudioElement = useCallback(element => {
        audio.current = element;
        return attachAudio(element);
    }, [attachAudio]);

    async function toggle() {
        if (!audio.current) return;
        if (audio.current.paused) {
            try {
                await audio.current.play();
            } catch {
                setPlaying(false);
            }
        } else {
            audio.current.pause();
        }
    }

    function seek(event) {
        const position = Number(event.target.value);
        if (audio.current) audio.current.currentTime = position;
        setCurrent(position);
    }

    function readDuration(element) {
        const seekableEnd = element.seekable.length
            ? element.seekable.end(element.seekable.length - 1) : 0;
        const length = Number.isFinite(element.duration) ? element.duration : seekableEnd;
        if (Number.isFinite(length) && length > 0) setDuration(length);
        else if (element.duration === Infinity && element.currentTime === 0) {
            // Some MediaRecorder WebM files expose their duration only after seeking to the end.
            try { element.currentTime = Number.MAX_SAFE_INTEGER; } catch {}
        }
    }

    function finishDurationRead(element) {
        readDuration(element);
        if (Number.isFinite(element.duration) && element.duration > 0 && element.currentTime > 0) {
            element.currentTime = 0;
        }
    }

    return (
        <Flex align="center" gap={3} w="100%" minW={0} rounded="xl" bg="bg.muted" colorPalette="blue" px={3} py={2}>
            <audio
                ref={setAudioElement}
                preload="metadata"
                onLoadedMetadata={event => readDuration(event.currentTarget)}
                onDurationChange={event => finishDurationRead(event.currentTarget)}
                onSeeked={event => finishDurationRead(event.currentTarget)}
                onTimeUpdate={event => setCurrent(event.currentTarget.currentTime)}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => { setPlaying(false); setCurrent(0); }}
                aria-label={name}
                style={{ display: "none" }}
            />
            <IconButton
                type="button"
                aria-label={playing ? "Pause audio" : "Play audio"}
                onClick={() => void toggle()}
                size="sm"
                rounded="full"
                colorPalette="blue"
                flexShrink={0}
            >
                {playing ? <Pause size={17} /> : <Play size={17} />}
            </IconButton>
            <Box flex="1" minW={0}>
                <input
                    aria-label="Audio position"
                    type="range"
                    min="0"
                    max={duration || 0}
                    step="0.1"
                    value={Math.min(current, duration || 0)}
                    onChange={seek}
                    disabled={!duration}
                    style={{ width: "100%", accentColor: "var(--chakra-colors-color-palette-solid)" }}
                />
                <Flex justify="space-between" fontSize="xs" color="fg.muted" mt="-1">
                    <Text>{clock(current)}</Text>
                    <Text>{clock(duration)}</Text>
                </Flex>
            </Box>
        </Flex>
    );
}

export function VoiceRecorder({ onRecorded, onError, onRecordingChange, disabled }) {
    const recorder = useRef(null);
    const stream = useRef(null);
    const chunks = useRef([]);
    const discard = useRef(false);
    const mounted = useRef(true);
    const [recording, setRecording] = useState(false);
    const [elapsed, setElapsed] = useState(0);

    useEffect(() => {
        if (!recording) return;
        const timer = setInterval(() => setElapsed(value => value + 1), 1000);
        return () => clearInterval(timer);
    }, [recording]);

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            discard.current = true;
            if (recorder.current?.state !== "inactive") recorder.current?.stop();
            stream.current?.getTracks().forEach(track => track.stop());
        };
    }, []);

    async function start() {
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
            onError("Voice recording is not supported in this browser.");
            return;
        }
        try {
            const media = await navigator.mediaDevices.getUserMedia({ audio: true });
            if (!mounted.current) {
                media.getTracks().forEach(track => track.stop());
                return;
            }
            const choices = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
            const mimeType = typeof MediaRecorder.isTypeSupported === "function"
                ? choices.find(type => MediaRecorder.isTypeSupported(type)) : "";
            const activeRecorder = mimeType ? new MediaRecorder(media, { mimeType }) : new MediaRecorder(media);
            stream.current = media;
            recorder.current = activeRecorder;
            chunks.current = [];
            discard.current = false;
            setElapsed(0);
            activeRecorder.ondataavailable = event => {
                if (!event.data.size) return;
                chunks.current.push(event.data);
                if (chunks.current.reduce((size, chunk) => size + chunk.size, 0) > 10_000_000) {
                    discard.current = true;
                    activeRecorder.stop();
                    onError("Voice notes must be 10 MB or smaller.");
                }
            };
            activeRecorder.onerror = () => {
                discard.current = true;
                if (mounted.current) onError("Recording failed. Please try again.");
            };
            activeRecorder.onstop = () => {
                media.getTracks().forEach(track => track.stop());
                stream.current = null;
                if (!mounted.current) return;
                setRecording(false);
                onRecordingChange?.(false);
                if (discard.current) return;
                const type = activeRecorder.mimeType || chunks.current[0]?.type || "audio/webm";
                const extension = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
                const file = new File(chunks.current, `voice-note-${Date.now()}.${extension}`, { type: type.split(";")[0] });
                chunks.current = [];
                if (file.size) onRecorded(file);
                else onError("The recording was empty. Please try again.");
            };
            activeRecorder.start(1000);
            setRecording(true);
            onRecordingChange?.(true);
        } catch (error) {
            if (!mounted.current) return;
            onError(error?.name === "NotAllowedError" || error?.name === "PermissionDeniedError"
                ? "Allow microphone access to record a voice note."
                : "Couldn’t start recording. Check your microphone and try again.");
        }
    }

    function stop(shouldDiscard = false) {
        discard.current = shouldDiscard;
        if (recorder.current?.state !== "inactive") recorder.current.stop();
    }

    return recording ? (
        <Flex align="center" gap={1}>
            <Text aria-live="off" fontSize="xs" color="fg.muted" minW="2.5rem">{clock(elapsed)}</Text>
            <IconButton type="button" size="sm" variant="ghost" aria-label="Discard recording" title="Discard recording" onClick={() => stop(true)}>
                <X size={17} />
            </IconButton>
            <IconButton type="button" size="sm" colorPalette="red" aria-label="Stop recording" title="Stop recording" onClick={() => stop()}>
                <Square size={16} />
            </IconButton>
        </Flex>
    ) : (
        <IconButton type="button" variant="ghost" aria-label="Record voice note" title="Record voice note" disabled={disabled} onClick={() => void start()}>
            <Mic size={19} />
        </IconButton>
    );
}
