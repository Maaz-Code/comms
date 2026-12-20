import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import * as vercel from "@vercel/blob";
import mime from "mime";
import { chatIdFor, isValidEmail, participants } from "./chat.mjs";
import { attachmentsEnabled, fileError, limits } from "./attachments.mjs";

const minute = 60_000;
const day = 24 * 60 * minute;
const full = "Storage full. Please contact the administrator.";
const denied = "You don’t have access to this attachment.";
const expired = "Upload expired. Remove the file and attach it again.";


export class AttachmentError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function requireThat(condition, status = 400, message = "Invalid attachment request.") {
    if (!condition) throw new AttachmentError(status, message);
}

export async function authenticate(authorization) {
    const { FIREBASE_PROJECT_ID: projectId, FIREBASE_CLIENT_EMAIL: clientEmail, FIREBASE_PRIVATE_KEY: key } = process.env;
    // The Blob SDK obtains the rotating OIDC token for a connected store.
    const blobConfigured = process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN;
    // Never let local emulator identities access the deployed Blob store.
    requireThat(attachmentsEnabled && projectId && clientEmail && key && blobConfigured &&
        !process.env.FIREBASE_AUTH_EMULATOR_HOST && !process.env.FIRESTORE_EMULATOR_HOST &&
        process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS !== "true", 503, "File sharing is unavailable.");
    const app = getApps().find(a => a.name === "attachments") ?? initializeApp({
        credential: cert({ projectId, clientEmail, privateKey: key.replace(/\\n/g, "\n") }), projectId,
    }, "attachments");
    const bearer = /^Bearer (\S+)$/.exec(authorization ?? "");
    const user = bearer && await getAuth(app).verifyIdToken(bearer[1]).catch(() => null);
    requireThat(user?.email && user.email_verified === true, 401, "Sign in with a verified email.");
    return { user, db: getFirestore(app) };
}

const binary = "application/octet-stream";

// Some suffixes map to multiple types. Keep the path consistent with the signed type.
function storageExtension(contentType) {
    const extensions = mime.getAllExtensions(contentType) ?? [];
    return [...extensions].find(ext => mime.getType(ext) === contentType);
}

export function storageType(name, type) {
    // A path prevents mime from treating an extensionless name like "pdf" as a suffix.
    let contentType = mime.getType("/" + name);
    if (!contentType) {
        const browserType = type.split(";")[0].trim().toLowerCase();
        if (storageExtension(browserType)) contentType = browserType;
    }
    if (contentType === "video/webm" && type === "audio/webm") return type;
    // Keep active documents and scripts opaque even when their type is recognized.
    if (!contentType || /(?:html|xml|javascript|ecmascript|x-msdownload|x-sh|wasm)$/.test(contentType)) return binary;
    return contentType;
}

function pathFor(id, contentType) {
    const base = "attachments/" + id;
    if (!contentType || contentType === binary) return base;
    const extension = storageExtension(contentType);
    return extension ? base + "." + extension : base;
}

function matchesPath(id, file) {
    // A stored suffix may predate the current MIME database (e.g. .ogg vs .oga).
    const match = /^attachments\/([a-f0-9-]+)(?:\.[a-z0-9_+-]+)?$/.exec(file?.pathname);
    return match?.[1] === id;
}

async function signedUrl(store, operation, pathname, validUntil, size, contentType) {
    const constraints = operation === "put"
        ? { maximumSizeInBytes: size, allowedContentTypes: [contentType] } : {};
    const token = await store.issueSignedToken({ operations: [operation], pathname, validUntil, ...constraints });
    const options = operation === "put"
        ? { ...constraints, ttlDays: limits.days, allowOverwrite: false, addRandomSuffix: false } : {};
    const { presignedUrl } = await store.presignUrl(token, {
        access: "private", pathname, operation, validUntil, ...options,
    });
    return { url: presignedUrl };
}

function checkMember(chat, email) {
    const users = chat.get("users");
    requireThat(users?.includes(email) || users?.includes(email.toLowerCase()), 403, denied);
}

async function checkChat(chat, email, recipient) {
    if (chat.exists) return checkMember(chat, email);
    requireThat(typeof recipient === "string" && isValidEmail(recipient.toLowerCase()) &&
        recipient.toLowerCase() !== email.toLowerCase() &&
        await chatIdFor(email, recipient) === chat.id, 403, denied);
}

// The counter includes reservations. Keep cancelled slots until the signed PUT
// expires, otherwise the same URL could still consume the released space.
async function reconcile(db, usage, store, now) {
    let snapshot = await usage.get();
    const pending = snapshot.get("pending") ?? {};
    const stale = Object.keys(pending).filter(id => pending[id].until <= now);
    const nearlyFull = snapshot.get("bytes") + limits.fileBytes >= limits.storageBytes;
    const refreshHours = nearlyFull ? 1 : 6;
    const refresh = !snapshot.exists || now - snapshot.get("checkedAt") >= refreshHours * 60 * minute;
    if (!stale.length && !refresh) return;

    if (stale.length) {
        // Claim abandoned uploads before deleting anything. A simultaneous
        // successful completion changes updateTime and invalidates this claim.
        for (const id of stale) pending[id].cancelled = true;
        await usage.update({ pending }, { lastUpdateTime: snapshot.updateTime });
        await store.del(stale.map(id => pending[id].pathname ?? pathFor(id)));
        snapshot = await usage.get();
    }
    const state = snapshot.data() ?? { bytes: 0, pending: {} };
    for (const id of stale) {
        if (!state.pending[id]) continue;
        state.bytes -= state.pending[id].size;
        delete state.pending[id];
    }
    if (refresh) {
        // Count the entire dedicated private store, including manual changes.
        // Exclude in-flight objects whose reserved size is already counted.
        const reserved = new Set(Object.entries(state.pending).map(([id, item]) => item.pathname ?? pathFor(id)));
        state.bytes = Object.values(state.pending).reduce((sum, item) => sum + item.size, 0);
        let cursor;
        do {
            const page = await store.list({ cursor, limit: 1000 });
            for (const blob of page.blobs) if (!reserved.has(blob.pathname)) state.bytes += blob.size;
            cursor = page.hasMore ? page.cursor : undefined;
        } while (cursor);
        state.checkedAt = now;
    }
    // Never apply a stale inventory over a concurrent reservation or send.
    await db.runTransaction(async tx => {
        const current = await tx.get(usage);
        if (current.exists === snapshot.exists && (!current.exists || current.updateTime.isEqual(snapshot.updateTime))) {
            tx.set(usage, state);
        }
    });
}

async function prepare({ db, user, chat, usage, store, now }, data) {
    const { recipient, name, size, type, permanent = false } = data;
    const { uid, email } = user;
    const today = Math.floor(now / day);
    const error = fileError({ name, size });
    requireThat(!error, 400, error);
    requireThat(typeof type === "string" && typeof permanent === "boolean");
    const parent = await chat.get();
    await checkChat(parent, email, recipient);
    await reconcile(db, usage, store, now);
    const contentType = storageType(name, type);
    const uploadId = crypto.randomUUID();
    const pathname = pathFor(uploadId, contentType);
    const until = now + 10 * minute;
    await db.runTransaction(async tx => {
        const state = (await tx.get(usage)).data();
        const attempts = state.day === today ? state.attempts : [];
        requireThat(state.bytes + size <= limits.storageBytes, 507, full);
        requireThat(attempts.length < limits.uploadsPerDay &&
            attempts.filter(owner => owner === uid).length < limits.uploadsPerUser,
            429, "Daily upload limit reached. Please try again tomorrow.");
        state.pending[uploadId] = {
            uid, email, chatId: chat.id, recipient: parent.exists ? null : recipient.toLowerCase(),
            size, name, permanent, contentType, pathname, until,
        };
        tx.set(usage, { ...state, bytes: state.bytes + size, day: today, attempts: [...attempts, uid] });
    });
    const { url } = await signedUrl(store, "put", pathname, until, size, contentType);
    return { id: uploadId, url, contentType };
}

async function download({ db, user, chat, message, store, now }) {
    const today = Math.floor(now / day);
    checkMember(await chat.get(), user.email);
    const file = (await message.get()).get("attachment");
    requireThat(matchesPath(message.id, file), 404, "File unavailable.");
    const expiry = file.expiresAt?.toMillis() ?? Infinity;
    requireThat(now < expiry, 410, "File expired.");
    // Bound newly issued links. Reusing a signed link can still consume transfer.
    const downloads = db.doc("attachmentUsage/downloads");
    await db.runTransaction(async tx => {
        const current = (await tx.get(downloads)).data();
        const { bytes, count } = current?.day === today ? current : { bytes: 0, count: 0 };
        requireThat(count < limits.downloadsPerDay && bytes + file.size <= limits.downloadBytesPerDay, 429,
            "Daily download limit reached. Please try again tomorrow.");
        tx.set(downloads, { day: today, bytes: bytes + file.size, count: count + 1 });
    });
    return signedUrl(store, "get", file.pathname, Math.min(expiry, now + minute));
}

function reservation(snapshot, { user, message, chat, now }) {
    const item = snapshot.get("pending")?.[message.id];
    requireThat(item && !item.cancelled && item.until > now, 410, expired);
    requireThat(item.uid === user.uid && item.email === user.email && item.chatId === chat.id, 403, denied);
    return item;
}

async function cancel(context) {
    const { db, usage, message } = context;
    await db.runTransaction(async tx => {
        reservation(await tx.get(usage), context);
        tx.update(usage, { ["pending." + message.id + ".cancelled"]: true });
    });
    return {};
}

async function complete(context) {
    const { db, user, chat, usage, message, store } = context;
    const { email } = user;
    const { id } = message;
    const delivered = snapshot => matchesPath(id, snapshot.get("attachment")) && snapshot.get("sender") === email;
    const [state, sent] = await db.getAll(usage, message);
    if (delivered(sent)) return { id };
    const item = reservation(state, context);
    const pathname = item.pathname ?? pathFor(id);
    await checkChat(await chat.get(), email, item.recipient);
    const blob = await store.head(pathname);
    requireThat(blob.pathname === pathname && blob.size === item.size &&
        blob.contentType === (item.contentType ?? binary) && (item.permanent || blob.expiresAt),
        400, "The uploaded file could not be verified.");
    if (item.permanent && blob.expiresAt) await store.setTtl(pathname, { ttlDays: null });
    const attachment = {
        pathname, name: item.name, size: item.size, contentType: item.contentType ?? item.type,
        expiresAt: item.permanent ? null : Timestamp.fromMillis(blob.uploadedAt.getTime() + limits.days * day),
    };

    await db.runTransaction(async tx => {
        const [current, parent, existing] = await tx.getAll(usage, chat, message);
        if (delivered(existing)) return;
        reservation(current, context);
        await checkChat(parent, email, item.recipient);
        if (!parent.exists) tx.create(chat, { users: participants(email, item.recipient) });
        tx.create(message, { sender: email, text: "", attachment, timestamp: FieldValue.serverTimestamp() });
        tx.update(usage, { ["pending." + id]: FieldValue.delete() });
    });
    return { id };
}

export async function attachmentAction({ db, user, store = vercel, now = Date.now() }, data) {
    const { action, chatId, id } = data;
    requireThat(typeof chatId === "string" && /^[^/]{1,500}$/.test(chatId) && ![".", ".."].includes(chatId));
    const chat = db.collection("chats").doc(chatId);
    const usage = db.doc("attachmentUsage/storage");
    const context = { db, user, store, now, chat, usage };
    if (action === "prepare") return prepare(context, data);

    requireThat(typeof id === "string" && /^[a-f0-9-]{36}$/.test(id));
    context.message = chat.collection("messages").doc(id);
    switch (action) {
        case "download": return download(context);
        case "complete": return complete(context);
        case "cancel": return cancel(context);
        default: throw new AttachmentError(400, "Unknown attachment action.");
    }
}
