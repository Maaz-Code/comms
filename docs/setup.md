# Running and deploying Comms

[Comms](../README.md) · [Architecture](architecture.md) · [API reference](api.md)

## Run a local chat

Use Node.js 24 (see [`.nvmrc`](../.nvmrc)), npm 11.19.1, the Firebase CLI and Java 25. The emulator workflow was tested with Firebase CLI 16.0.1. Run these commands from the repository root.

```sh
npm ci
firebase emulators:start --project demo-comms --only auth,firestore
```

In a second terminal, start Next.js with the demo project.

```sh
NEXT_PUBLIC_USE_FIREBASE_EMULATORS=true NEXT_PUBLIC_ATTACHMENTS_ENABLED=false npm run dev -- --webpack
```

Open [localhost:3000](http://localhost:3000) in two browser profiles. Choose a different demo identity in each sign-in popup. From one profile, start a conversation with the other address. Send a message and check that it appears in both windows. The paperclip opens a local preview in this mode. Voice notes can be recorded and previewed locally, but cannot be uploaded while file sharing is disabled.

> **Check your project before sending.** Running `npm run dev` without the emulator flag connects to the Firebase project in [firebaseconfig.js](../firebaseconfig.js). The checked-in configuration points to the live Comms project. The emulator flag only applies in development.

## Test and build

| Command | Purpose |
| --- | --- |
| `npm run lint` | Check the code with ESLint |
| `npm run lint:fix` | Apply automatic ESLint fixes |
| `node --test tests/*.test.mjs` | Run unit tests. Firestore tests skip without an emulator |
| `npm run build` | Create a production build |
| `npm run test:smoke` | Check the attachment API in a production build with file sharing enabled |
| `npm start` | Serve the production build locally using the configured Firebase project |

Stop any running Firestore emulator before running the full suite. This command starts its own demo database and shuts it down after the tests.

```sh
firebase emulators:exec --project demo-comms --only firestore "node --test tests/*.test.mjs"
```

The suite covers recipient search, chat identity, permissions, concurrent sends, attachment expiry and storage reservations. It simulates Blob operations. Test a real upload and download separately before release.

To check the production bundle, run these commands outside the emulators.

```sh
NEXT_PUBLIC_ATTACHMENTS_ENABLED=true npm run build
npm run test:smoke
```

The [smoke test](../tests/attachments.smoke.mjs) starts a local production server with a temporary key. It disables Node's support for loading ES modules through `require()` to catch the Firebase Admin startup failure seen on Vercel. It expects JSON responses with status 405 for GET and 401 for an unsigned POST. It needs no live credentials and reads no chat or file data.

## Configure a deployment

### Firebase and sign-in

1. Register a web app in your own Firebase project, create a Firestore database and replace the web configuration in [firebaseconfig.js](../firebaseconfig.js). Keep Admin credentials on the server.
2. In Firebase Authentication, enable Google and select **Link accounts that use the same email**. Add `localhost` and your deployment hostname to the authorized domains.
3. [Register a GitHub OAuth app](https://github.com/settings/applications/new) with your site as its homepage. Copy the exact callback URL shown by the GitHub provider in Firebase. For the hosted Comms app, the homepage is `https://comms-chat.vercel.app` and the callback is `https://comms-chatapp.firebaseapp.com/__/auth/handler`. Leave wildcard matching and device flow off and keep token expiration on.
4. Enter the GitHub client ID and secret in Firebase Authentication and enable GitHub. Comms requests `user:email` to read private email addresses. Keep the OAuth secret out of browser code and Git.
5. Deploy [firestore.rules](../firestore.rules) before opening the app to users. Replace the project ID below with your own. This changes the selected project's live rules.

```sh
firebase deploy --only firestore:rules --project YOUR_PROJECT_ID
```

### Vercel hosting

Import the repository into [Vercel](https://vercel.com/dashboard) as a Next.js project with Node.js 24. Deploy the production branch. Text chat needs no Blob credentials. Sign in with each provider, test linking with the same email, and verify that history survives sign-out.

### Install Comms

Comms includes a web app manifest, app icons and a service worker. On a supported browser, open the deployed HTTPS site and use the browser's install option (on iOS, use **Share → Add to Home Screen**). The app opens in a standalone window after installation.

The service worker keeps the offline page and install assets available. When a page navigation cannot reach the network, it shows the offline page with a retry link. Conversations, sign-in and file sharing still require a network connection. Local development on `localhost` can also register the service worker; clear the site's stored data in browser settings if you need to reset it during development.

## Enable file sharing

Firebase authenticates users and stores message details. Vercel Blob stores the files. Firebase Storage can stay disabled.

### 1. Connect the private store to Comms

1. In the [Vercel dashboard](https://vercel.com/dashboard), open **Storage** and select your Blob store. Confirm its access is **Private**. If you only have a public store, create a separate private store for chat files.
2. Open **Projects** in the store. If Comms is listed, select **⋯ → Update Project Connection**. Otherwise, select **Connect to Project** and choose Comms.
3. Select **Production** only, deselect **Preview** and save. Keep the default [OIDC connection](https://vercel.com/docs/vercel-blob#oidc-access-by-default) and leave the read-write token box unchecked. Vercel supplies `BLOB_STORE_ID` and rotates `VERCEL_OIDC_TOKEN` automatically.

### 2. Give the server access to Firestore

1. Open [Google Cloud Service Accounts](https://console.cloud.google.com/iam-admin/serviceaccounts). Choose the Firebase project in `firebaseconfig.js` (`comms-chatapp` for this deployment).
2. Choose **Create service account**, name it `comms-attachments`, and grant **Cloud Datastore User** (`roles/datastore.user`). This gives the server [read and write access to Firestore](https://firebase.google.com/docs/firestore/security/iam).
3. Open the account, then choose **Keys → Add key → Create new key → JSON → Create**. Keep the [downloaded key](https://docs.cloud.google.com/iam/docs/keys-create-delete) outside the repository. Never share it in chat or commit it to Git.

### 3. Add four production variables

Open **Comms → Settings → Environment Variables** in Vercel. Set the scope to **Production** for each entry.

| Name | Value |
| --- | --- |
| `NEXT_PUBLIC_ATTACHMENTS_ENABLED` | `true` |
| `FIREBASE_PROJECT_ID` | The JSON field `project_id`, matching `firebaseconfig.js` |
| `FIREBASE_CLIENT_EMAIL` | The JSON field `client_email` |
| `FIREBASE_PRIVATE_KEY` | The complete `private_key` value including the BEGIN and END lines |

Paste just the values, without the JSON quotation marks. The private key can contain literal `\n` sequences or actual line breaks. Only the feature flag belongs in browser code.

### 4. Deploy and verify

Deploy the revision containing the attachment code after saving the variables. If that revision is already live, [redeploy it to apply the new variables](https://vercel.com/docs/environment-variables/managing-environment-variables). Open a conversation, select the paperclip beside **Send**, and send a small file with **Never expire** unchecked. Confirm the other participant can download it. Also record and send a short voice note, then confirm it plays for both participants.

To check whether the API starts, open `/api/attachments` in a browser on the deployed site. A healthy route responds with HTTP 405 and `{"error":"Use POST."}`. This check reads no files. If you get an HTML 500 page, check the Vercel runtime logs for that route. For `ERR_REQUIRE_ESM` involving `jwks-rsa` and `jose`, confirm the deployment uses the default `npm run build` and includes `firebase-admin` in [`transpilePackages`](../next.config.js). This lets Turbopack bundle Firebase Admin's authentication dependencies.

If the dialog only offers a local preview, check that `NEXT_PUBLIC_ATTACHMENTS_ENABLED` was `true` when Vercel built the deployment. If sending reports that file sharing is unavailable, check the Production store connection, the three Firebase variables and that emulator flags are unset.

### Local development

Local uploads require **Development** access to Blob. In the store's **Projects** tab, choose **⋯ → Update Project Connection** beside Comms. Enable **Development** and save. Keep **Production** checked if both environments use the same Firestore database and store. This gives local code access to live files and consumes the same quota. For isolated testing, use a separate development Firebase project and store.

Run `vercel env pull .env.local` in the linked project and restart `npm run dev`. Back up any local overrides before replacing `.env.local`. A Production-only connection rejects local OIDC requests even when `BLOB_STORE_ID` is set.

The API refuses emulator identities so a local demo user cannot access a live store. The emulator test command above runs the attachment tests with a simulated Blob store and real Firestore transactions. No Blob credentials are needed for tests.

## Operating the shared store

### Why a file may show “Unknown” in Vercel

New uploads use a [recognized content type](api.md#1-prepare-the-upload) when available. Storage names use an extension that maps back to the selected type, which can differ from the original suffix. Older extensionless uploads may appear as **Unknown** even when the stored MIME type is correct. Unrecognized formats and active content such as HTML and SVG use `application/octet-stream`. Deploying an update leaves existing files untouched. Comms keeps the original filename in Firestore for downloads.

### Quotas and cleanup

- The [attachment limits](../utils/attachments.mjs) allow 5 upload reservations per user and 20 across the app per UTC day. Cancelled uploads count toward the daily limit. Each reservation holds space for up to 10 minutes before it becomes eligible for cleanup on the next upload request.
- New download links are limited to 200 or 250 MB across the app per UTC day, whichever comes first. A link grants access to anyone holding it for up to one minute. Previewing a file also uses a link. Downloading an open preview reuses the local bytes.
- Access ends 30 days after upload unless the sender chose **Never expire**. [Blob expiration](https://vercel.com/docs/vercel-blob/using-blob-sdk) handles physical deletion on its own schedule. The file card remains in the conversation.
- The app blocks uploads above 900 MB and asks the user to contact the administrator. To free space, locate the message's `attachment.pathname` in Firestore and delete that object from the Vercel Blob dashboard. This permanently removes the file for both participants. Leave the quota documents intact. Upload requests refresh the inventory every six hours, or hourly when less than one maximum-size file fits.
- For zero overage charges, keep Firebase on Spark and use [Vercel Hobby](https://vercel.com/docs/vercel-blob/usage-and-pricing) for eligible personal or non-commercial deployments. Monitor storage, operations and transfer in Vercel. App limits cannot guarantee availability. Repeated use of a signed URL and other usage consume provider quotas. Exceeding Hobby's Blob limits can suspend file access for 30 days.
