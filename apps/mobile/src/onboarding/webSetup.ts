import { clientIds, initialSetup, type Assistant } from './model.ts';
import { liveSetup } from './entry.ts';

// A web link can only ask to show an existing page. Neither the nonce nor
// the account comparison authorizes a login, browser handoff or connection.
type Target = { step: 'inbox' } | { step: 'assistant'; client?: Assistant };
export type WebSetup = { target: Target; nonce: string; account: string; expires: number; take(): boolean };

export function parseWebSetup(url: string | null, platform: string) {
  if (!url || url.length > 200) return;
  if (platform !== 'ios' && platform !== 'android') return;
  // A verified HTTPS link keeps its comparison data in the fragment.
  // Older staging builds use the explicit app-scheme fallback instead.
  const https = url.startsWith('https://');
  const prefix = process.env.EXPO_PUBLIC_MOBILE_PROFILE === 'production-release' ? undefined :
    https ? 'https://mcp-emails-web-staging.vercel.app/continue-setup/' :
    platform === 'ios' ? 'com.mcpemails.staging://setup/' : 'mcpemails-dev://setup/';
  if (!prefix || !url.startsWith(prefix)) return;
  const rest = url.slice(prefix.length);
  const match = /^(inbox|assistant(?:\/([a-z_]+))?)([?#])nonce=([0-9a-f]{32})&account=([0-9a-f]{64})$/.exec(rest);
  if (!match || match[0] !== rest) return;
  const [, path, id, separator, nonce, account] = match;
  if (separator !== (https ? '#' : '?')) return;
  const client = (['Claude', 'ChatGPT', 'Muse'] as const).find(name => clientIds[name] === id);
  if (id && !client) return;
  const target: Target = path === 'inbox' ? { step: 'inbox' } : { step: 'assistant', client };
  return { target, nonce, account };
}

// One in-memory request across restoring, unlock and ordinary sign-in. A
// newer tap supersedes both a slow initial URL and any pending comparison.
export function webSetupLinks(platform: string, now = Date.now) {
  let pending: WebSetup | undefined;
  let initial = true;
  const listeners = new Set<() => void>();
  function update(next?: WebSetup) {
    pending = next;
    listeners.forEach(notify => notify());
  }
  function receive(url: string | null, cold = false) {
    if (cold && !initial) return;
    initial = false;
    const parsed = parseWebSetup(url, platform);
    if (!parsed) return;
    const link: WebSetup = {
      ...parsed,
      expires: now() + 10 * 60_000,
      take() {
        if (pending !== link) return false;
        update();
        return now() < link.expires;
      },
    };
    update(link);
  }
  return {
    receive,
    clear() { initial = false; update(); },
    current: () => pending,
    subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; },
  };
}

type Session = { status: string; environment: string; automatic: boolean; userId: string | null };
type Workspace = { user: { id: string }; workspaceId: string; noDelivery?: boolean };

export function acceptsWebSetup(auth: Omit<Session, 'userId'>, preview: boolean) {
  return process.env.EXPO_PUBLIC_MOBILE_PROFILE !== 'production-release' && auth.environment === 'staging' &&
    !auth.automatic && !preview && auth.status !== 'signingOut';
}

export async function webSetupPage(link: WebSetup, auth: Session, data: Workspace, digest: (value: string) => Promise<string>) {
  if (!acceptsWebSetup(auth, false) || auth.status !== 'signedIn' || !liveSetup(auth, data) || !data.workspaceId) return;
  const scope = 'mcpemails:setup:v1:' + link.nonce + ':' + data.user.id + ':' + data.workspaceId;
  if (await digest(scope) !== link.account) return 'mismatch';
  const target = link.target;
  // A revisit leaves any existing guide progress alone. The page still
  // checks inbox permissions and requires a tap before opening a browser.
  return target.step === 'inbox'
    ? { name: 'Setup', params: { ...initialSetup(true), revisit: true } } as const
    : { name: 'Assistants', params: target.client ? { client: target.client } : undefined } as const;
}
