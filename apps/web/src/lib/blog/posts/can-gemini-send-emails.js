const post = {
  slug: 'can-gemini-send-emails',
  title: 'Can Gemini Send and Reply to Emails?',
  description:
    'See when Gemini can send from Gmail, Outlook, Yahoo or iCloud, how to save a reply draft and where to check the sender and recipients before approval.',
  cover: '/blog/cover-agent-inbox.svg',
  coverAlt: 'An email waiting for review in an inbox',
  authorId: 'asgeir',
  publishedAt: '2027-01-02T08:55:00.000Z',
  updatedAt: '2027-01-02T08:55:00.000Z',
  tags: ['Gemini', 'Gmail', 'Outlook', 'Email'],
  featured: false,
  content: `**Yes. Gemini agent can send through Gmail with your permission. For Outlook, Yahoo, iCloud and other mailboxes, a custom app such as MCPEmails can send or reply when you grant sending access.** A response written in a chat, a draft saved in your mailbox and an email sent to someone are three different outcomes.

## What can Gemini do in Gmail?

If you want help with the wording, [Gemini in Gmail](https://support.google.com/mail/answer/14355636) can help you draft a reply. Open the conversation in Gmail and review the draft there. In the Gemini app, the [Google Workspace connection](https://support.google.com/gemini/answer/15229592) can find and summarize a message. Finding a message alone tells you little about sending access.

For eligible accounts, [Google's Gemini agent](https://support.google.com/gemini/answer/19051148) asks for permission to send. Choose **Allow once** to decide on a single action. Google says **Always allow** also applies to regular task threads, so check your permission settings if you expected a prompt.

## How to reply from Outlook, Yahoo or iCloud

1. Check that your Gemini account can [add custom apps](/blog/gemini-custom-apps-missing). In a browser, look under **Customize → Connectors → + Custom** or **Settings → Connected Apps → Custom apps**.
2. Connect the mailbox that received the message. Use the instructions for [Outlook and Microsoft 365](/connect/outlook/gemini), [Yahoo Mail](/connect/yahoo/gemini), [iCloud Mail](/connect/icloud/gemini) or [IMAP and SMTP](/connect/imap/gemini). For a manually configured IMAP inbox, select **Send and receive** and check the outgoing SMTP settings.
3. [Add MCPEmails to Gemini](/docs/gemini). Select the mailbox and **Standard** access, which includes drafts and sending. Read-only access lets Gemini suggest wording in chat but prevents it from saving or sending a draft through MCPEmails.
4. In a chat, type **@**, pick MCPEmails and ask for a draft first.

> Find the latest message about order 418 in orders@example.com. Save a reply draft in that mailbox asking whether it can ship on Friday. Show me who it will go to. Do not send.

Open Drafts in your mail app. Check the sender, the recipient and any quoted text. An email can specify a **Reply-To** address different from the person shown in the From field. A reply to a mailing list might reach the whole group. Ask for **Reply all** only if everyone should receive it.

## How to keep control of the final send

If you want to send the draft yourself, finish in your mail app. If you ask Gemini to send it, specify the exact draft and sender account. With [several inboxes in one chat](/blog/connect-multiple-email-accounts-to-gemini), that avoids confusing two conversations with the same subject.

Google documents [manual confirmation for custom app writes](https://support.google.com/gemini/answer/17209137). MCPEmails can also require a separate [human review](/blog/approve-ai-agent-email-sends). With **Review before sending** enabled, the message waits in MCPEmails until the authorized reviewer approves it. A confirmation in Gemini alone does not release that message.

## Gemini says it sent an email. Where is it?

- **A draft exists.** Check whether you asked for a draft or explicitly asked to send an existing one.
- **A review is pending.** Open the MCPEmails dashboard or mobile app. Review the held message once. Repeating the request risks creating another send.
- **Reading works but sending fails.** Check your connection permissions and outgoing mail settings. IMAP retrieves messages. SMTP handles outgoing mail on a manually configured account.
- **The send timed out.** Check the original account's Sent folder, pending reviews and any receipt before trying again. A provider can accept a message even when a client loses the response. See [how to avoid duplicate sends](/blog/prevent-duplicate-ai-agent-email-sends).

A provider accepting a message is different from the recipient receiving it in their inbox. Check for a bounce if the recipient cannot find it.`,
};

export default post;
