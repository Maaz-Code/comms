# Attachment API reference

[Comms](../README.md) · [Setup and deployment](setup.md) · [Architecture](architecture.md)

The browser uses **`POST /api/attachments`** for file operations. It uses the Firebase client SDK directly for text messages, conversation history and sign-in. The sample route `/api/hello` returns a static name and has no role in chat.

## Request contract

Send a JSON object with an `action` and `chatId`. Use the signed-in user's current Firebase ID token. The [route](../pages/api/attachments.js) limits request bodies to 32 KB and marks responses private and non-cacheable. File bytes go directly to Blob.

```http
POST /api/attachments HTTP/1.1
Authorization: Bearer <Firebase ID token>
Content-Type: application/json

{
  "action": "prepare",
  "chatId": "<existing chat ID>",
  "name": "proposal.pdf",
  "size": 2400000,
  "type": "application/pdf",
  "permanent": false
}
```

All four actions require a verified email. The [server](../utils/attachments.server.mjs) derives the sender from the token. Clients never submit a sender, storage path or numeric expiration date.

| Action | Additional request fields | Success response (HTTP 200) |
| --- | --- | --- |
| `prepare` | `name`, `size` in bytes, `type`, optional `permanent` and `recipient` for new chats | `{"id":"…","url":"…","contentType":"application/pdf"}` |
| `complete` | `id` returned by prepare | `{"id":"…"}` |
| `cancel` | `id` returned by prepare | `{}` |
| `download` | `id` of the attachment message | `{"url":"…"}` |

## Send a file

### 1. Prepare the upload

For an existing chat, use its saved ID. For a new chat, include the recipient's email and derive the ID with [chatIdFor](../utils/chat.mjs). The author and recipient must be different. The server verifies the pair before reserving space.

Send one nonempty file up to 10,000,000 bytes. The name must be at most 255 characters and cannot contain path separators or control characters. Send the browser's MIME type as a string. The server looks up the filename extension first, then uses the browser type as a fallback. Unknown formats and active content such as HTML, SVG and JavaScript use `application/octet-stream`. These labels describe metadata only. Comms does not inspect file signatures. Use the returned `contentType` for the PUT. Voice notes are recorded in the browser and uploaded as ordinary audio attachments. The chat interface limits inline previews to selected image, video and audio formats; audio uses an app-styled player. Other types remain download-only.

Omit `permanent` or set it to `false` for 30 days. Set it to `true` to keep the file until removed. The response contains a unique ID and a signed upload URL valid for ten minutes.

### 2. Upload the bytes

Send the original file as the body of a PUT to the returned URL. Use only the upload URL for this request. Keep the Firebase token on requests to Comms.

```js
const response = await fetch(upload.url, {
    method: "PUT",
    headers: { "Content-Type": upload.contentType },
    body: file,
});
if (!response.ok) throw new Error("Upload failed");
```

This example assumes `upload` is the parsed prepare response and `file` is a browser File. The app uses [XMLHttpRequest](../utils/attachments.mjs) to report progress. The signed URL limits the upload to the reserved size and disallows overwrites.

### 3. Publish or cancel

After a successful PUT, send the following JSON to the same Comms endpoint with the original authorization header.

```json
{
  "action": "complete",
  "chatId": "<same chat ID>",
  "id": "<ID from prepare>"
}
```

The server verifies ownership, path, size, content type and retention before publishing. The upload ID becomes the message ID. If the response is lost, retry `complete` with the same ID. Only a successful completion creates a message.

To abandon an upload, abort the browser transfer and send `cancel` with the same identifiers. A cancelled reservation cannot be completed. Its daily attempt still counts.

## Preview or download

Send `download` with the chat ID and message ID. Fetch the returned URL with GET. The link expires in one minute or when the attachment expires, whichever comes first. Anyone with the link can use it during that window.

The browser fetches media only when requested. Downloading an open preview reuses the bytes already in memory. Only open files from people you trust.

## Errors

Application errors return a JSON object with an `error` string. For example, a storage limit response has HTTP status 507 and this body.

```json
{ "error": "Storage full. Please contact the administrator." }
```

| HTTP status | Meaning and recovery |
| --- | --- |
| 400 | Invalid action, metadata, ID or uploaded object. Check the request and selected file. |
| 401 | Missing or invalid Firebase token, or unverified email. Verify the address and refresh sign-in. |
| 403 | The requester lacks access to the chat or upload. Check the participants and reservation owner. |
| 404 | The message has no matching attachment. Check the message ID. |
| 405 | The endpoint accepts POST only. |
| 410 | The reservation expired or was cancelled, or the file expired. Start a new upload if you still have the original. |
| 429 | A daily limit was reached. Quotas reset at midnight UTC. |
| 503 | File sharing is disabled, misconfigured or temporarily unavailable. Check the [deployment settings](setup.md#enable-file-sharing) and server logs. |
| 507 | The upload would exceed shared capacity. Contact the administrator. |

Malformed JSON and oversized request bodies can be rejected by Next.js before the handler runs. The chat displays specific API errors when available. Network failures show “Connection failed. Please try again.” Unexpected errors, including HTML or invalid JSON responses, show “Something went wrong. Please try again.” See the [deployment checks](setup.md#4-deploy-and-verify) for troubleshooting.

Direct Blob transfers have their own HTTP responses. See [limits and maintenance](setup.md#operating-the-shared-store) for quota values and cleanup timing.
