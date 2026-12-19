# Comms Chat Application
"Comms" is a full-stack chat application made using the framework [NextJS](https://nextjs.org/). The whole interface is made using [Chakra UI](https://chakra-ui.com/). The UI framework handled most of the styling but some bits are done using the styling preprocessor [SCSS](https://sass-lang.com/). [Firebase Authentication](https://firebase.google.com/docs/auth) supports Google and GitHub sign-in. Firestore stores conversations and messages so they remain available after refreshing or signing out. I made this project to practice my existing knowledge of frontend tech stacks and learn some more amazing tools and frameworks available. For hosting I have chosen [Vercel](https://vercel.com/home).

## Guide
- Visit the app by clicking here: [Comms](https://comms-chat.vercel.app/).
- Sign in with Google or GitHub. Comms uses your verified email to find your chats. If prompted, request a verification email, open the link, then return to Comms and click **I’ve verified my email**.
- If your GitHub email already belongs to a Google account in Comms, choose **Link GitHub with Google** and select the matching Google account. You can also cancel and continue using Google. Different email addresses have separate conversations.
- Click **New Chat** or press **Ctrl+K** or **⌘K**. Search existing chats by name or email, or type a new recipient’s full email address. Use the arrow keys and Enter to select a result, or Escape to go back.
- Check the address before sending. Comms can start a conversation with an address that hasn’t registered yet. It doesn’t send an email invitation.
- The first message creates the conversation. Unsent drafts stay in the current tab while you switch chats and disappear on refresh or sign-out.
- The receiver can also log in at the same time and they will see your chat after they log in.
- Both users then can communicate in real time.
- After they are done, they can simply sign out from the app.
#### Be sure to let me know how is the app although more improvements will be made. You can connect with me on social media. Will write a blog about this project too. Do follow and star this repository. Suggestions are always welcomed. Thank you!

## Firebase setup

1. In [Firebase Authentication](https://console.firebase.google.com/project/comms-chatapp/authentication/providers), enable Google and keep **Link accounts that use the same email** selected. Confirm that `localhost` and `comms-chat.vercel.app` are authorized domains.
2. [Register a GitHub OAuth app](https://github.com/settings/applications/new) named **Comms** with homepage `https://comms-chat.vercel.app`. Use the exact redirect URI shown by Firebase. For this project it is `https://comms-chatapp.firebaseapp.com/__/auth/handler`. Leave wildcard matching and device flow off and keep token expiration on.
3. Enter the GitHub client ID and secret in Firebase's GitHub provider settings, enable the provider, and save. Keep the secret out of the repository and browser code. Comms requests `user:email` to access email addresses, including private ones.
4. Run `npm ci` and `npm run dev`. Test each provider with a separate address, then test linking with the same email. Confirm that existing conversations remain accessible after signing out and back in.

### Trying New Chat locally

Use the Firebase CLI and Java to start a demo project with local authentication and chat storage. This setup was tested with Firebase CLI 16.0.1 and Java 25.

```sh
firebase emulators:start --project demo-comms --only auth,firestore
```

In another terminal run `NEXT_PUBLIC_USE_FIREBASE_EMULATORS=true npm run dev -- --webpack`. Choose a demo identity in the sign-in popup. A second browser profile lets you try the recipient’s side. Without this flag the app uses the configured Firebase project.

### Firestore access

Both the app and Firestore rules require a verified email. With the Firebase CLI and Java installed, run the rules test against a local demo database.

```sh
firebase emulators:exec --project demo-comms --only firestore "node --test tests/*.test.mjs"
```

Deploy the updated Firestore rules before releasing New Chat. The first send writes the conversation and message together, so the message rule uses `getAfter()` to check membership in the same batch. Older rules reject this first send. From an authorized Firebase CLI session, deploy the rules with `firebase deploy --only firestore:rules --project comms-chatapp`. Existing users with unverified addresses will need to verify before opening chats.

## Contributions
All kinds of ideas and contributions are welcomed. Make sure to create an issue first before contributing. Add specific labels and descriptions first. Looking forward to your work. [**IMPORTANT**]
