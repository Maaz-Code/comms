import assert from "node:assert/strict";
import test from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import mime from "mime";
import { attachmentAction, storageType } from "../utils/attachments.server.mjs";
import {
    attachmentErrorMessage, attachmentRequest, downloadAttachment, fileAvailability, fileError, limits, mediaType,
} from "../utils/attachments.mjs";
import { chatIdFor } from "../utils/chat.mjs";

const sender = { uid: "alice", email: "Alice@example.com" };
const recipient = { uid: "bob", email: "bob@example.com" };
const stranger = { uid: "eve", email: "eve@example.com" };
const chatId = await chatIdFor(sender.email, recipient.email);
const file = { name: "photo.jpg", type: "image/jpeg", size: 4_000_000 };
const prepare = { action: "prepare", recipient: recipient.email, ...file };
const day = 86_400_000;

test("attachment requests handle HTML server errors and preserve API messages", async t => {
    const user = { getIdToken: async () => "test-token" };
    const request = () => attachmentRequest(user, "download", {});
    const fetch = t.mock.method(globalThis, "fetch", async () =>
        new Response("<!DOCTYPE html>", { status: 500, headers: { "Content-Type": "text/html" } }));
    await assert.rejects(request, { message: "Something went wrong. Please try again." });
    fetch.mock.mockImplementation(async () => Response.json({ error: "File expired." }, { status: 410 }));
    await assert.rejects(request, error => attachmentErrorMessage(error) === "File expired.");
});

test("network failures use a connection message and unexpected errors stay private", async t => {
    const user = { getIdToken: async () => "test-token" };
    const offline = () => { throw new TypeError("Failed to fetch"); };
    const fetch = t.mock.method(globalThis, "fetch", offline);
    const connectionError = error => attachmentErrorMessage(error) === "Connection failed. Please try again.";
    await assert.rejects(attachmentRequest(user, "prepare", {}), connectionError);
    fetch.mock.mockImplementationOnce(() => Response.json({ url: "https://example.com/file" }));
    await assert.rejects(downloadAttachment(user, chatId, "id"), connectionError);
    assert.equal(attachmentErrorMessage(new Error("Internal details")), "Something went wrong. Please try again.");
});

test("availability changes at local midnight and precisely at expiry", () => {
    const expiry = new Date(2026, 2, 9, 15).getTime();
    const dayBefore = new Date(2026, 2, 8).getTime();
    const dayOf = new Date(2026, 2, 9).getTime();
    assert.deepEqual(fileAvailability(undefined, expiry), { label: "Never expires" });
    assert.equal(fileAvailability(expiry, dayBefore - 1).nextChange, dayBefore);
    assert.deepEqual(fileAvailability(expiry, dayBefore), { label: "Expires tomorrow", soon: true, nextChange: dayOf });
    assert.deepEqual(fileAvailability(expiry, dayOf), { label: "Expires today", soon: true, nextChange: expiry });
    assert.deepEqual(fileAvailability(expiry, expiry), { label: "File expired", expired: true });
});

test("validate files and restrict inline previews to supported media", () => {
    assert.equal(fileError({ ...file, size: limits.fileBytes }), "");
    for (const size of [0, -1, 1.5, limits.fileBytes + 1]) assert.ok(fileError({ ...file, size }));
    assert.ok(fileError({ ...file, name: "../file" }));
    assert.equal(mediaType(file.type), file.type);
    assert.equal(mediaType("audio/webm;codecs=opus"), "audio/webm");
    assert.equal(mediaType("video/mp4"), "video/mp4");
    assert.equal(mediaType("image/svg+xml"), "application/octet-stream");
    assert.equal(mediaType("text/html"), "application/octet-stream");
});

test("storage types preserve common formats without enabling document previews", () => {
    for (const [name, expected] of [
        ["report.PDF", "application/pdf"], ["photos.zip", "application/zip"],
        ["clip.mp4", "video/mp4"], ["camera.png", "image/png"], ["photo.jpg", "image/jpeg"],
        ["design.psd", "image/vnd.adobe.photoshop"], ["book.epub", "application/epub+zip"],
        ["notes.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
        ["font.woff2", "font/woff2"], ["audio.ogg", "audio/ogg"],
        ["unknown.xyz123", "application/octet-stream"], ["download", "application/octet-stream"],
        ["pdf", "application/octet-stream"], ["script.js", "application/octet-stream"],
    ]) assert.equal(storageType(name, ""), expected);
    assert.equal(storageType("report", "application/pdf"), "application/pdf");
    assert.equal(storageType("book", "application/x-mobipocket-ebook"), "application/x-mobipocket-ebook");
    assert.equal(storageType("page.html", "text/html"), "application/octet-stream");
    assert.equal(storageType("icon.svg", "image/svg+xml"), "application/octet-stream");
    assert.equal(storageType("clip.webm", "audio/webm"), "audio/webm");
    assert.equal(storageType("unknown", "text/html"), "application/octet-stream");
    assert.equal(storageType("photo.PNG", "text/plain"), "image/png");
    assert.equal(mediaType("image/vnd.adobe.photoshop"), "application/octet-stream");
    assert.equal(mediaType("application/pdf"), "application/octet-stream");
});

// Exercise real Admin transactions with an isolated emulator project and a local Blob double.
const skip = !process.env.FIRESTORE_EMULATOR_HOST && "Requires the Firestore emulator";
function setup(t) {
    const projectId = "demo-files-" + crypto.randomUUID().slice(0, 8);
    const app = initializeApp({ projectId }, projectId);
    t.after(() => deleteApp(app));
    const db = getFirestore(app);
    const objects = new Map();
    const signedTypes = new Map();
    const now = Date.UTC(2026, 11, 20);
    const store = {
        list: () => ({ blobs: [...objects.values()] }),
        del: paths => paths.forEach(path => objects.delete(path)),
        head: path => objects.get(path),
        setTtl(path, options) {
            assert.equal(options.ttlDays, null);
            objects.get(path).expiresAt = null;
        },
        issueSignedToken: options => options,
        presignUrl(token, options) {
            assert.equal(options.access, "private");
            assert.equal(token.pathname, options.pathname);
            assert.deepEqual(token.operations, [options.operation]);
            if (options.operation === "put") {
                assert.deepEqual(token.allowedContentTypes, options.allowedContentTypes);
                signedTypes.set(options.pathname, options.allowedContentTypes);
                assert.equal(options.ttlDays, 30);
                assert.equal(options.allowOverwrite, false);
                assert.equal(token.maximumSizeInBytes, options.maximumSizeInBytes);
            }
            return { presignedUrl: options.pathname };
        },
    };
    const run = (input, user = sender, time = now) =>
        attachmentAction({ db, store, user, now: time }, { chatId, ...input });
    async function upload(options = {}) {
        const { url, id, contentType } = await run({ ...prepare, ...options });
        assert.deepEqual(signedTypes.get(url), [contentType]);
        objects.set(url, {
            pathname: url, size: file.size, contentType,
            uploadedAt: new Date(now), expiresAt: new Date(now + 31 * day),
        });
        return id;
    }
    return { run, upload, objects, now, chat: db.doc("chats/" + chatId), usage: db.doc("attachmentUsage/storage") };
}

test("PDF metadata survives completion and legacy binary files remain downloadable", { skip }, async t => {
    const { run, upload, chat, usage, objects } = setup(t);
    const id = await upload({ name: "report.pdf", type: "" });
    await run({ action: "complete", id });
    const message = await chat.collection("messages").doc(id).get();
    assert.equal(message.get("attachment.contentType"), "application/pdf");
    assert.equal(message.get("attachment.pathname"), "attachments/" + id + ".pdf");
    assert.equal((await run({ action: "download", id }, recipient)).url, message.get("attachment.pathname"));

    // Simulate an upload prepared before storage MIME types were introduced.
    const oldId = await upload();
    const pending = (await usage.get()).get("pending");
    const stored = objects.get(pending[oldId].pathname);
    objects.delete(stored.pathname);
    stored.pathname = "attachments/" + oldId;
    objects.set(stored.pathname, stored);
    delete pending[oldId].pathname;
    delete pending[oldId].contentType;
    pending[oldId].type = file.type;
    await usage.update({ pending });
    stored.contentType = "application/octet-stream";
    await run({ action: "complete", id: oldId });
    assert.ok((await run({ action: "download", id: oldId }, recipient)).url);
});

test("stored paths survive extension changes and stay bound to the message ID", { skip }, async t => {
    const { run, upload, chat } = setup(t);
    const id = await upload({ name: "private-drawing.psd", type: "" });
    await run({ action: "complete", id });
    const message = chat.collection("messages").doc(id);
    const download = { action: "download", id };
    assert.equal((await run(download, recipient)).url, "attachments/" + id + ".psd");

    // The default suffix for Mobipocket is also used by a different format.
    const book = await run({ ...prepare, name: "book.mobi", type: "" });
    assert.equal(book.contentType, "application/x-mobipocket-ebook");
    assert.equal(mime.getType(book.url), book.contentType);

    const original = "attachments/" + id + ".ogg";
    await message.update({ "attachment.pathname": original, "attachment.contentType": "audio/ogg" });
    assert.equal((await run(download, recipient)).url, original);
    await message.update({ "attachment.pathname": "attachments/" + crypto.randomUUID() + ".ogg" });
    await assert.rejects(run(download, recipient), { status: 404 });
});

test("a first file creates the chat once and expires after exactly 30 days", { skip }, async t => {
    const { run, upload, chat, now } = setup(t);
    await assert.rejects(run({ ...prepare, chatId: "wrong" }), { status: 403 });
    await assert.rejects(run({ ...prepare, size: limits.fileBytes + 1 }), { status: 400 });
    const id = await upload();
    assert.equal((await chat.get()).exists, false);
    const complete = { action: "complete", id, text: "Ignored legacy input" };
    await assert.rejects(run(complete, stranger), { status: 403 });
    await run(complete);
    await run(complete);
    const messages = await chat.collection("messages").get();
    assert.equal(messages.size, 1);
    assert.equal(messages.docs[0].get("text"), "");
    assert.equal(messages.docs[0].get("attachment.expiresAt").toMillis(), now + 30 * day);
    const download = { action: "download", id };
    await assert.rejects(run(download, stranger), { status: 403 });
    await assert.rejects(run(prepare, stranger), { status: 403 });
    assert.ok((await run(download, recipient)).url);
    await assert.rejects(run(download, sender, now + 30 * day), { status: 410 });
});

test("permanent files require a verified upload and remain available", { skip }, async t => {
    const { upload, run, chat, objects, now } = setup(t);
    const id = await upload({ permanent: true });
    const stored = objects.get("attachments/" + id + ".jpg");
    assert.equal(stored.contentType, file.type);
    stored.contentType = "application/pdf";
    await assert.rejects(run({ action: "complete", id }), { status: 400 });
    stored.contentType = file.type;
    stored.size++;
    await assert.rejects(run({ action: "complete", id }), { status: 400 });
    assert.ok(stored.expiresAt);
    stored.size--;
    await run({ action: "complete", id });
    assert.equal(stored.expiresAt, null);
    const message = await chat.collection("messages").doc(id).get();
    assert.equal(message.get("attachment.expiresAt"), null);
    assert.ok((await run({ action: "download", id }, recipient, now + 90 * day)).url);
});

test("concurrent reservations cannot exceed capacity and manual cleanup restores space", { skip }, async t => {
    const { run, usage, objects, now } = setup(t);
    objects.set("old", { pathname: "old", size: limits.storageBytes - file.size });
    const results = await Promise.allSettled([run(prepare), run(prepare)]);
    assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
    assert.equal(results.find(r => r.status === "rejected").reason.status, 507);
    assert.equal((await usage.get()).get("bytes"), limits.storageBytes);
    objects.clear();
    await run(prepare, sender, now + day);
    assert.equal((await usage.get()).get("bytes"), file.size);
});

test("cancellation and abandoned uploads are reclaimed after signed links expire", { skip }, async t => {
    const { upload, run, objects, usage, now } = setup(t);
    const id = await upload();
    await upload();
    await assert.rejects(run({ action: "cancel", id }, stranger), { status: 403 });
    await run({ action: "cancel", id });
    await assert.rejects(run({ action: "complete", id }), { status: 410 });
    await run(prepare, sender, now + 11 * 60_000);
    assert.equal(objects.size, 0);
    assert.equal((await usage.get()).get("bytes"), file.size);
});

test("daily limits count signed uploads and reset at UTC midnight", { skip }, async t => {
    const { run, usage, now } = setup(t);
    for (let i = 0; i < limits.uploadsPerUser; i++) await run(prepare);
    await assert.rejects(run(prepare), { status: 429 });
    await usage.update({ attempts: Array(limits.uploadsPerDay).fill("other") });
    await assert.rejects(run(prepare), { status: 429 });
    await run(prepare, sender, now + day);
});
