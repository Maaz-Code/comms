<h1 align="center">Comms</h1>

<p align="center"><em>One-to-one messaging, addressed by email.</em></p>

<p align="center">
  <a href="https://comms-chat.vercel.app/">Open Comms</a> &nbsp;·&nbsp;
  <a href="docs/setup.md">Run locally</a> &nbsp;·&nbsp;
  <a href="https://github.com/Maaz-Code/comms/issues/new/choose">Share feedback</a>
</p>

Comms is an open-source chat app. All you need to start a conversation is someone’s email address. Write to a friend, share a first draft with a collaborator, or pick up a conversation you left weeks ago. Messages arrive in real time and stay together in a single thread.

I started Comms to learn how to build a chat application from end to end. The details that interested me most were the moments between messages. What happens to a half-written reply when you switch chats? Can you send someone a file before they’ve even joined?

## Start a conversation

Sign in with Google or GitHub and verify your email if prompted. Choose **New Chat** or press <kbd>⌘</kbd> + <kbd>K</kbd> on macOS or <kbd>Ctrl</kbd> + <kbd>K</kbd> on Windows and Linux. Search your conversations by name or email, or enter someone’s full address.

**The first message starts the thread.** You can write to someone before they join. Check the address carefully and let them know separately. Comms sends no invitation, and the conversation will be waiting when they sign in with that verified address.

## Between messages

- **Room for an unfinished thought.** Switch conversations and your draft stays in the current tab. Refreshing or signing out clears unsent drafts.
- **A choice about what stays.** Where file sharing is enabled, use the paperclip for documents, photos and video, or the microphone to record a voice note up to 10 MB. Files expire after 30 days unless you choose **Never expire**. The conversation keeps a record of what was shared.
- **One inbox across sign-ins.** If your GitHub email already belongs to a Google account in Comms, choose **Link GitHub with Google** and select the matching account. Different email addresses keep separate histories.

## Inside the project

| Guide | What you’ll find |
| --- | --- |
| [Setup and deployment](docs/setup.md) | A local demo, testing tools, hosting and file storage |
| [Architecture and system design](docs/architecture.md) | The technology choices, data model and real-time message flow |
| [API reference](docs/api.md) | Attachment requests, responses, limits and error handling |

## Contributing

If you have an idea or spot a bug, [open an issue](https://github.com/Maaz-Code/comms/issues/new/choose) before submitting a pull request. Choose the closest template, add relevant labels and describe the experience you’d like to improve.

Created by [Maaz Ahmed](https://github.com/Maaz-Code) · [MIT License](LICENSE)
