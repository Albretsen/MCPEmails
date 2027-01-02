const post = {
  slug: 'connect-multiple-email-accounts-to-gemini',
  title: 'How to Connect Multiple Email Accounts to Gemini',
  description:
    'Search Outlook, Yahoo, iCloud and IMAP mail in one Gemini chat. Choose which accounts to share, test each inbox and reply from the right address.',
  cover: '/blog/cover-agent-inbox.svg',
  coverAlt: 'Email from several inboxes organized in one place',
  authorId: 'asgeir',
  publishedAt: '2027-01-02T09:00:00.000Z',
  updatedAt: '2027-01-02T09:00:00.000Z',
  tags: ['Gemini', 'Multiple inboxes', 'Outlook', 'IMAP'],
  featured: false,
  content: `**Connect each mailbox to MCPEmails, then share the addresses you want with Gemini through one custom app.** You can keep the same Gemini chat open while you look up a receipt in Yahoo and the matching booking confirmation in Outlook. You can leave a third mailbox out entirely.

If all you need is the Gmail inbox on your current Google Account, start with [Google Workspace in Gemini](https://support.google.com/gemini/answer/15229592). Switching Google Accounts changes which Gmail you can ask about. For a search that needs messages from both accounts, use the steps below.

## Check the two limits before you start

- **Your Gemini account.** Open [Gemini on the web](https://gemini.google.com). Look for **Customize → Connectors → + Custom**, or **Settings → Connected Apps → Custom apps**. Google's [requirements](https://support.google.com/gemini/answer/17209137) specify a personal Google Account, age 18 or older, History on, the US and English. If neither menu appears, [check custom app availability](/blog/gemini-custom-apps-missing) before buying a plan.
- **Your mailbox count.** MCPEmails lets you try one inbox free. Personal supports up to three inboxes. Pro supports up to ten and adds a search across inboxes in a single request. [Compare plans](/pricing) if you need more than one. An alias that delivers to the same inbox generally needs no second connection for reading.

## Add two inboxes to one Gemini chat

1. [Start with one inbox](/signup?client=gemini). Under **Inboxes**, choose **Connect Inbox**. Follow the guide for [Outlook or Microsoft 365](/connect/outlook/gemini), [Yahoo](/connect/yahoo/gemini), [iCloud](/connect/icloud/gemini), [Gmail](/connect/gmail) or [another IMAP mailbox](/connect/imap/gemini).
2. Connect the second mailbox in the same MCPEmails workspace. With two Microsoft accounts, check the address in Microsoft's account picker before you grant access. Choose the second account if the browser remembers the first.
3. In Gemini, open the custom app menu above. Paste \`https://mcpemails.com/api/mcp\`, click **Next**, review the permissions and follow the sign-in prompts. The [Gemini setup guide](/docs/gemini) walks through each screen.
4. Choose **Specific inboxes** and tick both addresses. Select **Read-only** for a first search. Finish connecting in Gemini.
5. Start a chat, type **@**, select MCPEmails and ask which inboxes it can access. Verify the two addresses before searching.

**All inboxes** also includes inboxes you add later. If you chose **Specific inboxes** and add another mailbox next week, check the access you granted to Gemini before expecting to find it there.

## How to tell whether Gemini checked both accounts

Pick one message you know exists in each mailbox. Ask for a separate result per address. For example, replace these sample addresses and subjects with yours.

> In trips@example.com, find the subject "Hotel invoice". In home@example.net, find "Train confirmation". For each mailbox, show the sender, subject and date. Say if a mailbox could not be searched. Leave the messages unread.

Two results with different mailbox names tell you more than one combined summary. If one result is missing, check the folder and date in your mail app. A failed search and an empty search need different fixes.

For a recurring task like finding invoices, ask for the receiving mailbox beside each match. One forwarded invoice can appear twice. Compare the vendor and invoice number before adding amounts together.

## Reply from the address that received the message

When you need to save a draft, grant **Standard** access to the intended mailbox. Ask Gemini to use the original message, so the draft stays in the right conversation.

> Find the booking in trips@example.com. Save a reply draft there asking for a revised invoice. Show me the sender address and the intended recipient. Do not send.

For messages with a different reply address or several recipients, [check how replies and approvals work](/blog/can-gemini-send-emails). If the second inbox is a company address, [check your organization's rules](/blog/gemini-business-email-custom-domain) before sharing it with a personal Google Account.`,
};

export default post;
