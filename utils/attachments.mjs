export const attachmentsEnabled = process.env.NEXT_PUBLIC_ATTACHMENTS_ENABLED === "true";
export const limits = {
    fileBytes: 10_000_000,
    storageBytes: 900_000_000,
    days: 30,
    uploadsPerUser: 5,
    uploadsPerDay: 20,
    downloadsPerDay: 200,
    downloadBytesPerDay: 250_000_000,
};

export function fileError({ name, size }) {
    if (typeof name !== "string" || !name.trim() || name.length > 255 || /[\\/\p{Cc}\p{Cf}]/u.test(name)) {
        return "Choose a file with a valid name.";
    }
    if (!Number.isSafeInteger(size) || size < 1) return "Choose a non-empty file.";
    if (size > limits.fileBytes) return "Files must be 10 MB or smaller.";
    return "";
}

export function fileSize(size) {
    if (size < 1000) return size + " B";
    if (size < 1_000_000) return Math.ceil(size / 1000) + " KB";
    return Math.round(size / 10_000) / 100 + " MB";
}

// Everything else (including SVG and HTML) stays an opaque download.
export function mediaType(type) {
    return /^(image\/(jpeg|png|webp|gif|avif)|video\/(mp4|webm|quicktime)|audio\/(mpeg|wav|ogg|mp4|webm))$/.test(type)
        ? type : "application/octet-stream";
}

export async function attachmentRequest(user, action, data, signal) {
    const token = await user.getIdToken();
    const response = await fetch("/api/attachments", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, action }),
        signal,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "File sharing is unavailable.");
    return result;
}

// Send bytes directly to the signed Blob URL. XHR exposes upload progress in browsers.
function putFile({ url, contentType }, file, signal, progress) {
    return new Promise((resolve, reject) => {
        signal.throwIfAborted();
        const request = new XMLHttpRequest();
        const cancel = () => request.abort();
        request.open("PUT", url);
        request.setRequestHeader("Content-Type", contentType);
        request.upload.onprogress = event => progress(Math.round(100 * event.loaded / file.size));
        const failed = () => reject(new Error("Upload failed. Please try again."));
        request.onerror = failed;
        request.onabort = () => reject(signal.reason);
        request.onload = () => request.status >= 200 && request.status < 300 ? resolve() : failed();
        request.onloadend = () => signal.removeEventListener("abort", cancel);
        signal.addEventListener("abort", cancel, { once: true });
        request.send(file);
    });
}

export async function sendAttachment(user, chat, signal, update) {
    const { file, permanent, uploadedId } = chat.draft;
    const chatId = chat.id;
    let id = uploadedId;
    if (!id) {
        const upload = await attachmentRequest(user, "prepare", {
            chatId, recipient: chat.recipient, name: file.name, size: file.size, type: file.type, permanent,
        }, signal);
        id = upload.id;
        try {
            await putFile(upload, file, signal, progress => update({ progress }));
            signal.throwIfAborted();
        } catch (error) {
            void attachmentRequest(user, "cancel", { chatId, id }).catch(() => {});
            throw error;
        }
        // Retry an uncertain completion with the original ID so it cannot duplicate the message.
        update({ uploadedId: id, progress: 100 });
    }
    await attachmentRequest(user, "complete", { chatId, id }, signal);
}
