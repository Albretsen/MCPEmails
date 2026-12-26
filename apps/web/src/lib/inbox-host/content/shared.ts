/**
 * The one sentence on this site that names a mailbox password. The pages test
 * removes it and then requires that the word appears nowhere else.
 */
export const NEVER_ASKS = 'MCPEmails Mailboxes never asks for a mailbox password.';

/**
 * For someone whose mailbox cannot be connected here. Only the two signed-in
 * pages with the provider buttons carry it; the public pages describe this
 * connector alone, and the pages test holds them to that.
 */
export const OTHER_MAILBOXES = {
  text: 'Mailbox somewhere else? Mailboxes that use IMAP/SMTP, including Gmail, Yahoo and iCloud, need a separate MCPEmails connector, added in Claude on its own. Those mailboxes will not appear here.',
  link: 'Set it up at mcpemails.com',
  // Through /login: it keeps the step for someone who has to sign in first,
  // and passes a signed-in person straight on to the mailbox form.
  href: 'https://mcpemails.com/login?redirect=%2Fonboarding%3Fstep%3Dinbox',
} as const;

export const SUPPORT_EMAIL = 'support@mcpemails.com';
export const PRIVACY_EMAIL = 'privacy@mcpemails.com';
export const SECURITY_EMAIL = 'security@mcpemails.com';

/** Must match src/lib/email/legal.ts and the main site's privacy and terms pages. */
export const COMPANY = {
  name: 'Albretsen AS',
  orgNumber: '938 702 373',
  register: 'Foretaksregisteret',
  address: 'Håsteins gate 9, 5160 Laksevåg, Norway',
};

export const LAST_UPDATED = 'December 26, 2026';

export const PROVIDERS = [
  {
    name: 'Microsoft',
    covers: 'Outlook.com, Hotmail and Live addresses, and Microsoft 365 work or school mailboxes.',
    page: "Microsoft's sign-in page",
  },
  { name: 'Fastmail', covers: 'Fastmail mailboxes, including addresses on your own domain.', page: "Fastmail's sign-in page" },
  { name: 'Zoho', covers: 'Zoho Mail mailboxes on a plan that allows mail access from other apps.', page: "Zoho's sign-in page" },
] as const;
