const post = {
  slug: 'multiple-microsoft-365-accounts-in-claude',
  title: 'How to Connect Multiple Microsoft 365 Accounts to Claude',
  description:
    'Use two Microsoft 365 inboxes in Claude. Sign in to each work account, check admin consent and test which mailbox Claude searches before drafting replies.',
  cover: '/blog/cover-connect-outlook-microsoft-365-ai-agent-mcp.svg',
  coverAlt: 'Microsoft 365 mailboxes connected through MCPEmails',
  authorId: 'asgeir',
  publishedAt: '2026-12-15T00:00:00.000Z',
  updatedAt: '2026-12-26T00:00:00.000Z',
  tags: ['Outlook', 'Claude', 'Tutorial'],
  featured: false,
  content: `You can use two Microsoft 365 work accounts in Claude by connecting each mailbox to MCPEmails with its own Microsoft sign-in. Add MCPEmails to Claude once, then name the address you want Claude to search. This works well when you handle sales at one address and renewals at another.

## Check what you have in Outlook

Open Outlook and check how you switch addresses. The distinction matters before you choose a plan.

- **Two accounts with separate sign-ins.** Follow the steps below. Check that your [MCPEmails plan](/pricing) has room for both inboxes and your organization allows access through Claude.
- **Two aliases on one account.** Connect the receiving mailbox once. Ask Claude to inspect the To line on a sample message. If a forwarding rule rewrites that header, filtering by the original address can miss mail.
- **A shared mailbox you open through your own account.** A delegated mailbox has no separate sign-in. In **Connect Inbox**, select Outlook, tick **Shared or delegated mailbox**, enter its address and sign in with your own work account. Reading needs Full Access to that mailbox, and sending needs Send As or Send on Behalf. If IT approved MCPEmails before, they approve once more for shared mailboxes.
- **Accounts for unrelated clients.** Keep each client in a [separate workspace](/blog/ai-email-for-agencies-and-client-work) and use a separate conversation for each engagement.

## Connect the two work accounts

1. In MCPEmails, open **Inboxes**, choose **Connect Inbox** and select [Microsoft 365](/connect/office365) through Outlook.
2. Sign in to Microsoft with the first work account. Confirm the address in the dashboard when you return.
3. Start a second connection. At the Microsoft account picker, choose the other address or sign in with another account. Verify that the dashboard now lists two distinct addresses.
4. If either account shows an admin approval screen, send the [Microsoft 365 consent instructions](/docs/microsoft-365-admin-consent) to that organization’s IT administrator. Consent for one organization does not cover a second one. Resume the connection after IT approves it.
5. Follow the [Claude setup](/docs/claude) to add MCPEmails as a custom connector. Select the workspace containing the two accounts and grant only the access needed for the test. If your organization manages connectors, check with the Claude workspace owner first.

## Verify the mailbox before you draft a reply

Send yourself two harmless test messages through Outlook. Use “Sales check 421” for sales@example.com and “Renewal check 872” for renewals@example.com. Substitute your actual addresses in these prompts.

> List the addresses available through MCPEmails. Then search only sales@example.com for “Sales check 421”. Show the mailbox, subject and date. Leave the message unchanged.

Repeat for the renewals address and its test subject. If a mailbox is missing from the list, check which workspace and mailboxes the connector can access. If the address appears but the search misses the message, confirm the destination folder in Outlook and check whether a rule routed it elsewhere.

## Use both inboxes for a morning review

> Check sales@example.com and renewals@example.com separately for messages received since Monday. For each inbox, list customer questions with a deadline this week. Include the source address, sender, subject and exact deadline text. Flag uncertain dates. Make no changes.

Pick one result and ask Claude to write a suggested reply in the conversation. Check the source thread and sending address in Outlook before using the text. If you later grant send access, set up [human approval](/blog/approve-ai-agent-email-sends) separately on each mailbox.

For a mix of Gmail, Outlook and hosted mail, see [multiple accounts in Claude and ChatGPT](/blog/multiple-email-accounts-in-claude-and-chatgpt). If several colleagues answer the same address, compare [team mailbox access](/for/teams).`,
};

export default post;
