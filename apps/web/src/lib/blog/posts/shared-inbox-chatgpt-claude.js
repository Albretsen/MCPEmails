const post = {
  slug: 'shared-inbox-chatgpt-claude',
  title: 'How to Use a Shared Inbox in ChatGPT or Claude',
  description:
    'Connect a support mailbox over IMAP, let teammates draft replies in ChatGPT or Claude and choose who can send. Check aliases and permissions first.',
  cover: '/blog/cover-ai-agent-triage-summarize-inbox.svg',
  coverAlt: 'An AI assistant sorting incoming email for review',
  authorId: 'asgeir',
  publishedAt: '2026-12-13T00:00:00.000Z',
  updatedAt: '2026-12-26T00:00:00.000Z',
  tags: ['Teams', 'IMAP', 'ChatGPT', 'Claude'],
  featured: false,
  content: `Two people answer support@. The morning shift sorts refund requests and prepares replies. The afternoon lead checks the orders and sends the answers. With MCPEmails Business, each person can use ChatGPT or Claude with their own login. Only the lead needs permission to send from support@.

If one person handles several addresses, start with [multiple accounts in Claude and ChatGPT](/blog/multiple-email-accounts-in-claude-and-chatgpt). The reason to add a team here is that two people need different rights to the same mail.

## Does support@ have its own inbox?

Ask your mail administrator where a message to support@ lands.

- **A mailbox with its own login.** Check the [IMAP and SMTP settings](/connect/imap) with the host. Connect that mailbox once in MCPEmails. Keep the password out of chat.
- **An alias or forwarding address.** If support@ delivers to the founder’s inbox, sharing that inbox could expose everything else in it. Ask the host for a dedicated mailbox before giving the team access.
- **A delegated Microsoft 365 shared mailbox.** In **Connect inbox**, pick **Outlook**, tick **Shared or delegated mailbox**, enter the mailbox address and sign in with your own Microsoft 365 work account. You need Full Access to read it, and Send As or Send on Behalf to send. Check the [Microsoft 365 connection requirements](/connect/office365) with your administrator first.

## Set up two levels of access

1. [Test one mailbox free](/signup). Connect a dedicated test inbox and follow the setup for [ChatGPT](/blog/connect-chatgpt-to-email) or [Claude](/blog/connect-claude-to-email). Check that the assistant finds a harmless test message.
2. [Check Business pricing](/pricing) before inviting anyone. If you manage several clients, create a [separate workspace for each client](/blog/ai-email-for-agencies-and-client-work) before connecting their mail.
3. In Inboxes, open support@. Under **Who can use it**, choose **Company-wide**. Everyone in the workspace can initially send from it. Start in an empty workspace if existing members should never have that access.
4. In Members, open **Company mailboxes**, select support@ and set **Shared with** to **Chosen people only**. Save the restriction before inviting colleagues. Give the morning shift **Can read** for searches and drafts, and the lead **Can send**. Save and have each person connect their own account.
5. If an owner or admin needs to check outgoing replies, set the **Sending rule** of support@ to **Review before sending** ([send review](/blog/approve-ai-agent-email-sends)).

For [customer support teams](/for/customer-support), decide who handles a refund that arrives just before a shift change. An [ecommerce team](/for/ecommerce) can use the order number to find the original request and check whether anyone has already promised a refund.

## Try a shift handover

Put a test message titled “Refund 482” in support@ and a different one in a private mailbox. From the morning account, try this in a fresh conversation.

> List the mailboxes I can access. In support@, find Refund 482. Save a draft reply asking for the order date. Show me the proposed sender and leave the message unsent.

Check that the other person’s private mailbox is absent. Have the lead open the draft in the mailbox and verify the From address. Agree who owns the reply before sending. If a teammate already answered in the last 24 hours, the assistant is told before it sends, and the reply can still go out. An owner or admin can give every company mailbox the same guidance and sign-off under **Settings**, **Company mailboxes**: **Instructions for every AI** and **Company signature**.

For a rollout across sales@ and billing@, [compare single-user and team setups](/for/business) and repeat the access check for each mailbox.`,
};

export default post;
