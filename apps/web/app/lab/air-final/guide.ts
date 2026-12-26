import { APP_STORE_URL, GOOGLE_PLAY_URL, storeLabels } from '@/lib/store-links.mjs';
export const steps = [
  ['Connect your mailbox', 'Keep your address and your email app. Sign in with Microsoft, Fastmail or Zoho, or connect your provider with an app password.', '/connect', 'Find your provider'],
  ['Choose what AI can do', 'Start with read-only access. When you’re ready to send, you can require approval for each message.', '/docs/read-only-access', 'Explore permissions'],
  ['Ask in your own words', 'Link your AI app and ask which emails need an answer today. Save replies as drafts in the original threads.', '/docs/clients', 'Choose a setup guide'],
];

export const guides = [
  ['/blog/connect-claude-to-email', 'Claude'],
  ['/blog/connect-chatgpt-to-email', 'ChatGPT'],
  ['/blog/claude-imap-connector', 'Claude with IMAP'],
];

export const plans = [
  ['free', 'Free', 'One inbox', '150 email actions a month. Your first three days don’t count.'],
  ['personal', 'Personal', 'Up to 3 inboxes', 'For daily email across work and home.'],
  ['solo', 'Pro', 'Up to 10 inboxes', 'Search across inboxes and get reminders to follow up.'],
  ['pro', 'Business', 'Shared and private inboxes', 'Give teammates access to the addresses they manage.'],
] as const;

export const resources = {
  Product: [
    ['/#how','How it works'], ['/#features','Features'], ['/pricing','Pricing'],
    ['/for/founders','For founders'], ['/for/business','For small businesses'], ['/for/teams','For teams'], ['/invoice-collection','Invoice collection'],
    ['/self-hosting','Self-hosting'], ['/native-connectors-vs-mcp','Native connectors vs. MCP'],
    ['/best-email-mcp-servers','Compare email MCP servers'],
    [APP_STORE_URL,storeLabels.en[0]], [GOOGLE_PLAY_URL,storeLabels.en[1]],
  ],
  Providers: [
    ['/connect/gmail','Gmail'], ['/connect/google-workspace','Google Workspace'], ['/connect/outlook','Outlook & Microsoft 365'],
    ['/connect/icloud','iCloud'], ['/connect/fastmail','Fastmail'], ['/connect/yahoo','Yahoo'],
    ['/connect/zoho','Zoho'], ['/connect/yandex','Yandex'], ['/connect/imap','IMAP'],
  ],
  Guides: [
    ['/docs','Documentation'], ['/docs#quickstart','Quick start'], ['/docs/providers','Mailbox setup'],
    ['/tools/email-settings-lookup','Find email settings'], ['/blog/what-is-an-mcp-email-server','Email MCP explained'],
    ['/blog/connect-any-email-to-claude-and-chatgpt','Claude and ChatGPT setup'], ['/developers','Developers'],
    ['/docs#tools','MCP tools'], ['/docs#oauth','OAuth'], ['/docs/api','API reference'],
  ],
  Company: [
    ['/about','About'], ['/blog','Blog'], ['/changelog','What’s new'], ['/help','Help center'],
    ['/status','Service status'], ['/trust','Trust center'], ['/security','Security'], ['/privacy','Privacy'], ['/dpa','Data processing'],
  ],
};
