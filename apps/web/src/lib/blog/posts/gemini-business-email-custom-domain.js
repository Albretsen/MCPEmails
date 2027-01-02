const post = {
  slug: 'gemini-business-email-custom-domain',
  title: 'How to Connect Business Email to Gemini on Your Own Domain',
  description:
    'Use Gemini with an address like sales@yourcompany.com. Identify your email host, check admin approval and connect Microsoft 365, Zoho, Fastmail or IMAP.',
  cover: '/blog/cover-agent-inbox.svg',
  coverAlt: 'Messages arriving at a business inbox',
  authorId: 'asgeir',
  publishedAt: '2027-01-02T08:50:00.000Z',
  updatedAt: '2027-01-02T08:50:00.000Z',
  tags: ['Gemini', 'Business email', 'IMAP'],
  featured: false,
  content: `**To connect an address like sales@example.com to Gemini, first find out who hosts the mailbox.** The same address could use Microsoft 365, Google Workspace or a web host's mail server. Each has a different sign-in. You can keep your current domain, DNS records and email app.

## Check which Google account you can use

Your Gemini login and the mailbox you want to search can belong to different providers. For a company inbox, confirm that your organization allows the Gemini account and the mail service you plan to use before granting access.

- **Company Google account with Gmail.** Ask your administrator about the [Google Workspace connection](https://support.google.com/gemini/answer/15229592) first. You may already have email search in Gemini.
- **Personal Google account.** For an inbox you own or have permission to connect this way, check whether [custom apps are available](/blog/gemini-custom-apps-missing). Google currently documents them for adults in the US using English with History enabled.
- **Managed Gemini environment.** The personal custom app instructions do not apply to work and school Google Accounts. On Gemini Team, an administrator can [evaluate a custom MCP connection](https://docs.cloud.google.com/gemini-enterprise/client/team/admin/custom-mcp-server). That flow has separate authentication requirements. Ask IT which connections are approved.

## Find your mail provider and choose a connection

Check where you normally sign in to webmail. If you bought a domain and email together, the seller may resell another company's email service. The [mail settings lookup](/tools/email-settings-lookup) can help identify the host. If inbound mail goes through a filtering service, confirm the result with your administrator.

| Where you read mail | How to connect |
| --- | --- |
| Outlook on the web or Microsoft 365 | Select [Outlook](/connect/outlook/gemini) and sign in with Microsoft. Your administrator may need to approve MCPEmails. |
| Zoho Mail | Follow the [Zoho setup](/connect/zoho/gemini). Check whether your plan and organization allow the chosen sign-in method. |
| Fastmail | Follow the [Fastmail setup](/connect/fastmail/gemini) for your account. |
| cPanel, Plesk or a hosting company's webmail | Find the secure incoming and outgoing server names in the hosting panel. Follow the [IMAP guide](/connect/imap/gemini). |

For a self-managed mailbox, use its own login. A domain registrar or hosting dashboard password can open the control panel without ever opening the inbox. The [custom domain guide](/connect/custom-domain) lists where to find the settings by host.

## Is sales@ a separate mailbox?

Suppose sales@example.com and orders@example.com both deliver to your personal address. Look for separate logins or check the aliases in the admin panel. If both addresses are aliases, connect the mailbox that receives the messages. Granting access to that mailbox can expose other mail in it too. Filtering a prompt by the To address does not limit what the connector can access.

If each address has its own mailbox, choose the [specific inboxes to share](/blog/connect-multiple-email-accounts-to-gemini). To send from an alias, verify the actual From address in a draft. Receiving forwarded mail does not grant permission to send from the original destination.

## Test the connection without contacting customers

1. [Connect the mailbox](/signup?client=gemini) in MCPEmails. In Gemini on the web, open **Customize → Connectors → + Custom** or **Settings → Connected Apps → Custom apps**.
2. Follow the [Gemini setup](/docs/gemini) using **Specific inboxes** and **Read-only**. Select only the approved address.
3. Use an internal test message with a distinct subject, then ask Gemini to find it.

> Use MCPEmails to search only sales@example.com for "Internal test 427". Show the mailbox, subject and time received. Leave it unread.

Check the result in your mail app. If reading works and you also need outgoing email, verify the sending account separately. [Save a reply draft](/blog/can-gemini-send-emails) and check the From address, signature and recipient before you approve a live send.`,
};

export default post;
