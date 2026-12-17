# MCPEmails for iPhone and Android

**Your AI assistant prepares the email. You decide what gets sent, from your phone.**

MCPEmails is a companion for people who use Claude, ChatGPT or another assistant to handle email. You can approve a familiar reply in seconds or open it for a closer look, even after you’ve left the original chat.

## What needs me?

The home screen lists only pending approvals and problems you can fix, such as a disconnected mailbox or a failed send. Each item leads directly to a decision or a fix. By default, only approval requests and problems that block work trigger push notifications.

When the list is empty, show **“You’re all caught up”** and a link to recent activity.

## Two ways to review an email

**From a notification.** Press and hold on iPhone or expand on Android. Show the sending account, recipients, subject, a message preview, attachment count and any scheduled time. Respect the device’s preview settings. If you recognize the email, choose **Approve & send** or **Reject** right there. Choose **Review** for more context or changes. Label scheduled sends **Approve schedule**.

**In the app.** See the full email, including Cc, Bcc and attachments. Expand the relevant conversation if needed. Approve, reject or edit any part of the email, including the sending account, recipients, subject, body, attachments and schedule. Review the final version before confirming.

Both paths require an authorized reviewer. Require device authentication before acting from a locked phone. Check permissions again if the sender changes. If the draft has changed, expired or already been handled, a stale notification cannot send it. Show the current status instead.

## Getting started

Existing users sign in with their MCPEmails account. Offer phone approvals during setup and preserve current mailbox settings unless the user opts in.

Someone discovering the app in a store can sign up, connect a mailbox and follow a short guide to connect their preferred assistant. Offer starter prompts such as “Summarize today’s unread mail” or, with approvals enabled, “Send me a test email so I can approve it on my phone.”

Settings cover mailboxes, approvals and notifications.

## Design and scope

Use the MCPEmails **Air** design system. Aim for a modern iOS feel with native controls, sheets and gestures wherever possible. Follow Android conventions for equivalent interactions.

Leave everyday inbox browsing and composition to the user’s email app. AI work stays in their chosen assistant. The app has no built-in AI chat or separate model usage fees.

**Recommended build** — React Native with Expo and native code where needed for notification actions. Design the mobile experience from scratch. Reuse MCPEmails services and permissions without wrapping the web client or porting its UI.
