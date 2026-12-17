// Only fixed staging targets. The browser never receives a device token,
// email, user ID or workspace ID from the app.
const origin = 'https://staging.mcpemails.com';
export const stagingServer = origin + '/api/mcp';
const endpoint = origin + '/api/mobile/handoff';
const publicTargets = {
  privacy: origin + '/privacy',
  Claude: 'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=' + encodeURIComponent(stagingServer),
  ChatGPT: 'https://chatgpt.com/plugins',
};
const targets = ['attention', 'security', 'mailbox', 'keys', 'members', 'deleteAccount', 'gmail', 'outlook', 'icloud', 'imap'] as const;
export type SetupDestination = keyof typeof publicTargets | typeof targets[number];
type Account = {
  automatic?: boolean; environment: string; status: string; userId: string | null;
  request?: <T>(path: string, options: { method: 'POST'; body: unknown; signal: AbortSignal }) => Promise<T>;
} | null;
type Present = (url: string, kind: 'pair' | 'paired' | 'browser' | 'external') => Promise<string | void>;
type Options = { workspaceId?: string; external?: boolean; nonce?: () => Promise<string>; current?: () => boolean };
type Context = { context: string; user: { id: string }; workspaceId: string; paired: boolean };
const present: Present = (url, kind) => (require('./browser') as typeof import('./browser')).present(url, kind);

function isStaging(auth: Account) {
  return process.env.EXPO_PUBLIC_AUTH_ENV === 'staging' && auth?.environment === 'staging' && !auth.automatic;
}

let opening = false;
export async function openSetupPage(auth: Account, target: SetupDestination, open = present, options: Options = {}) {
  if (opening || !isStaging(auth) || auth?.status !== 'signedIn' || !auth.userId || typeof target !== 'string') return false;
  opening = true;
  try {
    if (Object.hasOwn(publicTargets, target)) {
      await open(publicTargets[target as keyof typeof publicTargets], options.external ? 'external' : 'browser');
      return true;
    }
    if (!targets.some(t => t === target) || !auth.request) return false;
    const current = () => options.current?.() !== false;
    const { workspaceId } = options;
    let proof: string | undefined;
    if (!options.external && workspaceId) {
      const state = await (options.nonce ?? (require('./browser') as typeof import('./browser')).nonce)();
      if (!current() || !/^[\w-]{43}$/.test(state)) return false;
      const callback = await open(endpoint + '?pair=' + state, 'pair');
      if (!callback) return false;
      const prefix = 'mcpemails-dev://browser/paired?state=' + state + '&proof=';
      if (!callback.startsWith(prefix) || !/^[\w-]{43}$/.test(callback.slice(prefix.length))) return false;
      proof = callback.slice(prefix.length);
    }
    if (!current()) return false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let result: Context;
    try {
      result = await auth.request<Context>('/handoff', {
        method: 'POST', body: { target, workspaceId: workspaceId ?? null, ...(proof ? { proof } : {}) }, signal: controller.signal,
      });
    } finally { clearTimeout(timer); }
    if (!current() || result.user.id !== auth.userId || (workspaceId && result.workspaceId !== workspaceId)
        || !result.context.startsWith(target + '.') || !/^[A-Za-z]+\.\d{13}\.[\w-]{22}\.[\w-]{43}$/.test(result.context)
        || (result.paired && !proof)) return false;
    await open(endpoint + '?context=' + result.context, options.external ? 'external' : proof ? 'paired' : 'browser');
    return true;
  } catch {
    return false;
  } finally {
    opening = false;
  }
}

export async function openSignupPage(auth: Account, open = present) {
  if (opening || !isStaging(auth) || auth?.status !== 'signedOut' || auth.userId !== null) return false;
  opening = true;
  try {
    await open(origin + '/signup', 'browser');
    return true;
  } catch { return false; } finally { opening = false; }
}
