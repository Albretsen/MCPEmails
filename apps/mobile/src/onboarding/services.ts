// Browser handoff only. Never include a session, address or workspace in a URL.
// The public directory listing targets production. Staging uses custom connectors.
const dashboard = 'https://staging.mcpemails.com/dashboard';
export const stagingServer = 'https://staging.mcpemails.com/api/mcp';
const inboxes = dashboard + '/inboxes';
const destinations = {
  deleteAccount: 'https://staging.mcpemails.com/delete-account',
  privacy: 'https://staging.mcpemails.com/privacy',
  attention: dashboard,
  security: dashboard + '/security',
  keys: dashboard + '/keys',
  members: dashboard + '/members',
  mailbox: inboxes,
  gmail: inboxes + '?provider=gmail',
  outlook: inboxes + '?provider=outlook',
  icloud: inboxes + '?provider=icloud',
  imap: inboxes + '?provider=imap',
  Claude: 'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=' + encodeURIComponent(stagingServer),
  ChatGPT: 'https://chatgpt.com/plugins',
} as const;
export type SetupDestination = keyof typeof destinations;
type Account = { automatic?: boolean; environment: string; status: string; userId: string | null } | null;

async function openExternal(url: string) {
  // Connector forms are configured on the web. Avoid an installed app claiming
  // a universal link and opening a chat instead of the setup page.
  if (url === destinations.ChatGPT || url === destinations.Claude) {
    const { openBrowserAsync } = await import('expo-web-browser');
    await openBrowserAsync(url);
    return;
  }
  const { Linking } = await import('react-native');
  await Linking.openURL(url);
}

function isStaging(auth: Account) {
  return process.env.EXPO_PUBLIC_AUTH_ENV === 'staging' && auth?.environment === 'staging' && !auth.automatic;
}

// A true result means the OS accepted the URL. It cannot certify a connection.
async function handoff(url: string, open: typeof openExternal) {
  try {
    await open(url);
    return true;
  } catch {
    return false;
  }
}

export async function openSetupPage(auth: Account, destination: SetupDestination, open = openExternal) {
  if (!isStaging(auth) || auth?.status !== 'signedIn' || !auth.userId || typeof destination !== 'string'
      || !Object.hasOwn(destinations, destination)) return false;
  return handoff(destinations[destination], open);
}

export async function openSignupPage(auth: Account, open = openExternal) {
  if (!isStaging(auth) || auth?.status !== 'signedOut' || auth.userId !== null) return false;
  return handoff('https://staging.mcpemails.com/signup', open);
}
