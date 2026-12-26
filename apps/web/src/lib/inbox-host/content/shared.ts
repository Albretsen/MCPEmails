/**
 * The one sentence on this site that names a mailbox password. The pages test
 * removes it and then requires that the word appears nowhere else.
 */
export const NEVER_ASKS = 'MCPEmails Mailboxes never asks for a mailbox password.';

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
  { name: 'Zoho', covers: 'Zoho Mail mailboxes in every Zoho region, on a plan that allows mail access from other apps.', page: "Zoho's sign-in page" },
] as const;
