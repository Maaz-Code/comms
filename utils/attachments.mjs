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

const expiryFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

export function fileAvailability(expiry, now) {
    if (expiry == null) return { label: "Never expires" };
    if (expiry <= now) return { label: "File expired", expired: true };

    // Use local calendar boundaries, including days when the clocks change.
    const date = new Date(expiry);
    const expiryDay = date.setHours(0, 0, 0, 0);
    const dayBefore = date.setDate(date.getDate() - 1);
    if (now >= expiryDay) return { label: "Expires today", soon: true, nextChange: expiry };
    if (now >= dayBefore) return { label: "Expires tomorrow", soon: true, nextChange: expiryDay };
    return { label: "Expires " + expiryFormat.format(expiry), nextChange: dayBefore };
}

// Everything else (including SVG and HTML) stays an opaque download.
export function mediaType(type) {
    const normalized = typeof type === "string" ? type.split(";")[0].trim().toLowerCase() : "";
    return /^(image\/(jpeg|png|webp|gif|avif)|video\/(mp4|webm|quicktime)|audio\/(mpeg|wav|ogg|mp4|webm))$/.test(normalized)
        ? normalized : "application/octet-stream";
}

const unexpected = "Something went wrong. Please try again.";
const connectionFailed = "Connection failed. Please try again.";

// Only display messages supplied by the attachment API or the app.
class FileRequestError extends Error {}

export function attachmentErrorMessage(error) {
    if (error instanceof FileRequestError) return error.message;
    if (error?.code === "auth/network-request-failed") return connectionFailed;
    return unexpected;
}

async function fetchFile(url, options) {
    try {
        return await fetch(url, options);
    } catch (error) {
        if (options.signal?.aborted) throw error;
        throw new FileRequestError(connectionFailed);
    }
}

export async function downloadAttachment(user, chatId, id) {
    const { url } = await attachmentRequest(user, "download", { chatId, id });
    const response = await fetchFile(url, { credentials: "omit", referrerPolicy: "no-referrer" });
    if (!response.ok) throw new FileRequestError("File unavailable.");
    return response.blob();
}

export async function attachmentRequest(user, action, data, signal) {
    const token = await user.getIdToken();
    const response = await fetchFile("/api/attachments", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, action }),
        signal,
    });
    // A failed deployment can return an HTML error page before the API runs.
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) {
        const message = typeof result?.error === "string" && result.error.trim();
        throw new FileRequestError(message || unexpected);
    }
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
        const failed = () => reject(new FileRequestError("Upload failed. Please try again."));
        request.onerror = () => reject(new FileRequestError(connectionFailed));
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
