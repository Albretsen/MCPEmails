const post = {
  slug: 'gemini-custom-apps-missing',
  title: 'Gemini Custom Apps Missing? Where to Find + Custom',
  description:
    'Find Gemini’s custom MCP connector on the web. Check both menus, your Google account, History and availability before troubleshooting the server URL.',
  cover: '/blog/cover-agent-inbox.svg',
  coverAlt: 'Email and app connections',
  authorId: 'asgeir',
  publishedAt: '2027-01-02T08:45:00.000Z',
  updatedAt: '2027-01-02T08:45:00.000Z',
  tags: ['Gemini', 'MCP', 'Connectors'],
  featured: false,
  content: `**If you cannot find + Custom in Gemini, open [gemini.google.com](https://gemini.google.com) in a browser and check which Google Account is active.** Google lets you add a custom app on the web. After setup, you can use it in the mobile app on that account.

## Where is the custom connector button?

Gemini shows different menus depending on your account and interface. Try the path that matches your sidebar.

- **Customize.** Click **More** if the sidebar is collapsed. Open **Customize → Connectors** and look for **+ Custom**. Google describes this layout in its [Connected Apps guide](https://support.google.com/gemini/answer/13695044).
- **Settings.** Open **Settings → Connected Apps**. You may need to open **Personal Intelligence** first. Scroll to **Custom apps** and look for an address field. If you already have an app, look for **Add a custom app**.

The address field itself can be the starting point. If you can already paste an MCP server URL, continue with the [custom server instructions](/blog/add-custom-mcp-server-to-gemini-app).

## Why can I see Gmail but no custom apps?

A built-in connection and a third-party MCP server have different requirements. Google's [custom app help](https://support.google.com/gemini/answer/17209137) lists these checks.

1. **Account type.** Check the avatar inside Gemini. A browser can have several Google Accounts signed in. The personal setup requires a personal Google Account. A company or school account can have Workspace access while lacking the custom app control.
2. **History.** Custom apps require Gemini History. Review the setting and its privacy implications before deciding whether to enable it. If you want to leave History off, this connection will be unavailable.
3. **Age, language and location.** Google specifies age 18 or older, English and the US. The button has appeared on some accounts elsewhere. Its presence on a friend's account does not guarantee availability on yours.

If the option is missing on a managed account, ask your administrator what is supported. [Gemini Team has a separate admin process](https://docs.cloud.google.com/gemini-enterprise/client/team/admin/custom-mcp-server). Upgrading your email plan cannot change which controls Google shows you.

## Which screen did you reach?

| What you see | What to check next |
| --- | --- |
| An install link opens a normal Gemini chat | Try the manual menu above. A link that fills in the URL cannot enable the feature. |
| A URL field appears but the server cannot be reached | Check the server's published HTTPS endpoint. For MCPEmails, use \`https://mcpemails.com/api/mcp\`. |
| Account linking is required | Complete the provider sign-in, return to Gemini and finish saving the connection. |
| The server is already connected | Look in the connector list for an existing entry. Check whether it is enabled. |
| The app is visible but an inbox is missing | Check the mailboxes shared with that connection in MCPEmails. |

## Check the app in a new chat

Type **@**, choose the app and ask for a read-only action. For MCPEmails, ask it to list the available inboxes. If it can name an inbox, the custom app is connected. Troubleshoot any remaining mailbox issue using the [Gemini email guide](/docs/gemini).

If you cannot add custom apps, you may still have a built-in way to read your email. [Compare Gmail, Apple Mail and custom connections](/blog/gemini-email-connectors-compared) to see what fits your setup.`,
};

export default post;
