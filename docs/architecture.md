# Architecture and system design

[Comms](../README.md) · [Setup and deployment](setup.md) · [API reference](api.md)

Comms has two paths for sending a message. The browser writes text directly to Firestore. An attachment goes through a server authorization step because every conversation draws on the same storage allowance. Both paths produce a message in the same Firestore collection, so the recipient sees either kind of message through one live query.

Voice notes use the browser's `MediaRecorder` API and then follow the existing attachment path. Audio playback uses an app-styled player backed by the browser audio element. No separate storage service or message type is needed.

## System overview

```mermaid
flowchart LR
    A[Browser] -->|Sign in| B[Firebase Authentication]
    B -->|ID token| A
    A -->|Text and display names| C[(Cloud Firestore)]
    C -->|Live snapshots| A
    A -->|ID token and file details| D[Next.js attachment API]
    D -->|Verify identity| B
    D -->|Check membership and reserve space| C
    D -->|Sign access and verify files| E[(Private Vercel Blob)]
    D -->|Short-lived URL| A
    A <-->|File bytes| E
```

## Technology and tooling

| Layer | Tools | Responsibility |
| --- | --- | --- |
| Application | Next.js Pages Router, React | Home at `/`, conversation at `/chat/[id]`, server endpoints under `/api` |
| Interface | Chakra UI, Lucide React, Sass, Framer Motion | Layout, dialogs, icons, styling and transitions |
| Browser data | Firebase JS SDK, React Firebase Hooks | Sign-in, token changes, Firestore subscriptions and batched writes |
| Server | Firebase Admin SDK, Vercel Blob SDK | Verify identity, run transactions and sign access to private files |
| Development | Node.js, npm, ESLint, Firebase CLI, Java | Reproducible installs, linting, automated tests and local emulators |
| Delivery | GitHub Actions, Vercel | Build checks, releases, hosting and file storage |

[package.json](../package.json) lists the scripts and dependency ranges. [package-lock.json](../package-lock.json) pins the dependency tree for `npm ci`.

## Progressive web app

[The web manifest](../public/manifest.json) supplies the install name, display mode, colors and 192 px and 512 px icons. The circular PWA icons and browser favicon use the message mark from the sign-in screen. [The service worker](../public/sw.js), registered by the app shell, precaches only the offline page and install assets. It tries network navigation first and falls back to the offline page when navigation fails. It does not cache authenticated pages, Firestore data or attachment requests, so messages and files remain available only while online. See [setup](setup.md#install-comms) for install steps.

## Identity and session state

[The application shell](../pages/_app.js) waits for Firebase Authentication and a verified email before mounting [ChatSession](../components/ChatSession.js). The session belongs to a signed-in user and survives navigation between pages. Signing out clears drafts and aborts active uploads.

A verified email determines conversation membership. Google and GitHub identities can share a history when linked to the same address. The sidebar searches the current user's conversations locally. Entering a complete new address creates a draft without looking up a public user directory or sending an invitation.

## Data model

| Firestore document | Contents | Writers |
| --- | --- | --- |
| `chats/{chatId}` | Two email addresses in `users` and optional `displayNames` keyed by email | Participants create a chat and can update their own display name. The server can create a chat with its first attachment |
| `chats/{chatId}/messages/{messageId}` | `sender`, `text`, a server timestamp and optional `attachment` | Participants send text. The server publishes verified attachments |
| `attachmentUsage/storage` | Stored and reserved bytes, pending uploads, daily attempts and last inventory check | Server only |
| `attachmentUsage/downloads` | Daily count and bytes for issued download links | Server only |

The server uses the [mime package](https://github.com/broofa/mime) to look up storage types and extensions. Recognized formats use paths such as `attachments/{id}.png` in a private Blob store. Older files and formats without a mapped extension use `attachments/{id}`. The message records the pathname, original name, size, content type and expiry. Downloads use the recorded path so a change in the library’s preferred extension cannot break older files. A null expiry means the file has no automatic deletion date. Signed links are generated on demand.

## Sending and receiving text

1. [Chat utilities](../utils/chat.mjs) lowercase and sort the two addresses. The chat ID is the SHA-256 digest of the first address's UTF-8 byte length, a colon and the two concatenated addresses. Either participant derives the same ID. Existing chats retain their original IDs.
2. The first text send writes the parent chat and message in one batch. [Firestore rules](../firestore.rules) use `getAfter()` to check membership against the parent in that batch. The conversation displays Firestore's estimated local server timestamp while a message is pending, then replaces it with the confirmed timestamp. If sending fails, the draft stays available for retry.
3. The open conversation listens to messages ordered by timestamp. The sidebar listens to membership changes and the newest message in each saved chat. Drafts appear first, followed by conversations ordered by activity.
4. [The conversation view](../pages/chat/%5Bid%5D.js) scrolls to new messages when the reader is near the bottom. Newly added message bubbles rise into view unless the reader prefers reduced motion. On desktop, short single-line text shows its timestamp inline; longer or multiline text and attachments show it below. On mobile, only short single-line messages from today keep the timestamp inline, while older date/time timestamps, longer text and attachments move below. Text-only messages have a copy control outside the bubble that briefly shows a check after copying. Readers browsing older messages keep their position.

The current implementation loads the full open thread and maintains a latest-message listener per saved chat. Long threads and accounts with many conversations increase Firestore reads. Pagination and a stored last-activity field are possible future improvements.

## Sharing a file

```mermaid
sequenceDiagram
    participant S as Sender
    participant A as Attachment API
    participant F as Firestore
    participant B as Private Blob
    participant R as Recipient
    S->>A: prepare
    A->>F: Check chat and reserve bytes
    A-->>S: Upload ID and signed URL
    S->>B: PUT file
    S->>A: complete
    A->>B: Verify metadata and apply retention choice
    A->>F: Publish message and clear reservation atomically
    F-->>R: New message snapshot
    R->>A: download
    A->>F: Check membership, expiry and quota
    A-->>R: Signed URL
    R->>B: GET file
```

[The browser](../utils/attachments.mjs) uploads directly with progress and cancellation. Voice notes are recorded with `MediaRecorder`, reviewed in the attachment dialog, and sent through the same upload flow. Audio attachments and voice notes use the custom [audio player](../components/Audio.js). [The server](../utils/attachments.server.mjs) checks the intended recipient and chat ID for a new conversation. It creates the chat only when the upload is verified. Repeating completion with the same ID avoids duplicate messages after a lost response.

Every upload starts with automatic expiry. For **Never expire**, the server clears the storage expiry after checking the object. The app checks its own access deadline because physical deletion can happen later. [Attachment cards](../components/Attachment.js) switch to **Expires tomorrow** and **Expires today** at local midnight without reading Firestore again. At the deadline the card stays visible with **File expired** and hides the preview and download controls.

The sidebar and composer use the same draft check. A paperclip marks an unsent attachment. On desktop, sending or removing the attachment returns focus to the active conversation's message field and preserves any text draft. Mobile avoids automatically opening the keyboard. Select a shortened filename to expand it. Downloads always use the original name.

### Trust and failure boundaries

- Client writes are restricted by Firestore rules. The Admin SDK bypasses those rules, so the attachment API checks verified identity and membership independently.
- A transaction reserves space before issuing a signed upload URL. Cancellation prevents publication. Space stays reserved until the URL expires, and a subsequent upload request cleans up abandoned objects.
- Inventory checks reconcile the counter with files still in storage. A concurrent update prevents an older inventory snapshot from replacing a newer counter.
- A signed URL grants temporary access to its holder. Keep it out of logs. Private storage does not provide end-to-end encryption, and Comms does not scan files for malware.
- The attachment API can be unavailable while text chat continues. See [storage limits and maintenance](setup.md#operating-the-shared-store) for recovery steps.

## Delivery

[CI](../.github/workflows/ci.yml) installs dependencies, runs lint, builds with file sharing enabled and checks the production attachment API on pull requests and pushes to `main`. Run the [emulator suite](setup.md#test-and-build) separately.

After validation succeeds, CI calls [Auto Release](../.github/workflows/auto-release.yml) only for pushes to `main` that change `package.json` or `package-lock.json`. If the version tag is absent, the release job tags the exact commit CI validated and publishes the GitHub release. Pull requests, failed checks and cancelled validations skip release.
