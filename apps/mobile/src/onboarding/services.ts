import { isHosted, production, scheme } from '../auth/deployment.ts';
// Only fixed deployment targets. The browser never receives a device token,
// email, user ID or workspace ID from the app. The one exception is the address
// typed to reset a password. It goes to our own page in the fragment, which is in
// no request, log or referrer, and the page takes it out before anything reads it.
import { assistantLinks, origin } from './assistantLinks.ts';
export { stagingServer } from './assistantLinks.ts';
const endpoint = origin + '/api/mobile/handoff';
const publicTargets = {
  privacy: origin + '/privacy?view=reader',
  // The bare /customize/connectors opens Safari. Only use that path with the prefilled add modal.
  claudeConnectors: 'https://claude.ai/customize/connectors',
  ...assistantLinks,
};
const targets = ['attention', 'security', 'mailbox', 'keys', 'members', 'automations', 'deleteAccount', 'gmail', 'outlook', 'icloud', 'imap', 'microsoft', 'inbox', 'assistant'] as const;
export type SetupDestination = keyof typeof publicTargets | typeof targets[number];
type Account = {
  automatic?: boolean; environment: string; status: string; userId: string | null;
  request?: <T>(path: string, options: { method: 'POST'; body: unknown; signal: AbortSignal }) => Promise<T>;
} | null;
type Present = (url: string, kind: 'pair' | 'paired' | 'browser' | 'external') => Promise<string | void>;
export type SettingsSafari = {
  openSettingsAsync(ticket: string): Promise<string>;
  waitSettingsAsync(ticket: string): Promise<boolean>;
  cancelSettingsAsync(ticket: string): Promise<void>;
  forgetWebsitesAsync?(): Promise<void>;
};
type Options = {
  appConsent?: boolean;
  onDismiss?: () => void;
  onRetry?: () => void;
  externalAssistant?: boolean;
  mailboxId?: string;
  assistantClient?: string;
  verifyInbox?: (signal: AbortSignal, until: number, attempt: string, once?: boolean) => Promise<boolean>;
  onAssistantAttempt?: (attempt: string) => void;
  verifyAssistant?: (attempt: string, signal: AbortSignal, until: number) => Promise<boolean>;
  onVerified?: () => void;
  browserOnly?: boolean;
  signal?: AbortSignal;
  safari?: SettingsSafari | null;
  workspaceId?: string;
  external?: boolean;
  nonce?: () => Promise<string>;
  current?: () => boolean;
};
type Context = { launch?: string; attempt?: string; context: string; user: { id: string }; workspaceId: string; paired: boolean };
const present: Present = (url, kind) => (require('./browser') as typeof import('./browser')).present(url, kind);

function isLive(auth: Account) {
  return !!auth && process.env.EXPO_PUBLIC_AUTH_ENV === auth.environment && isHosted(auth.environment) && !auth.automatic;
}

let opening = false;
let generation = 0;

export function retryMatches(context: string, url: string) {
  const state = context.split('.')[2];
  return /^[\w-]{22}$/.test(state) && url === scheme + '://browser/complete?retry=' + state;
}

export async function openSetupPage(auth: Account, target: SetupDestination, open = present, options: Options = {}) {
  if (opening || !isLive(auth) || auth?.status !== 'signedIn' || !auth.userId || typeof target !== 'string') return false;
  opening = true;
  const id = ++generation;
  try {
    const current = () => id === generation && !options.signal?.aborted && options.current?.() !== false;
    function watch(context: string, close?: () => void) {
      if (open !== present || !options.onRetry || !options.signal) return;
      return (require('./browser') as typeof import('./browser')).watchRecovery(
        url => retryMatches(context, url), options.signal, current, options.onRetry, close);
    }
    const { workspaceId } = options;
    if (!current()) return false;
    if (Object.hasOwn(publicTargets, target)) {
      if (options.appConsent && workspaceId && auth.request &&
          (target === 'Claude' || target === 'claudeConnectors' || target === 'ChatGPT')) {
        // A one-time, vendor-bound marker starts in Safari. A vendor opening a
        // different tab gets normal web signup, with no app-specific state.
        const client = target === 'ChatGPT' ? 'chatgpt' : 'claude';
        const controller = new AbortController();
        const abort = () => controller.abort();
        options.signal?.addEventListener('abort', abort);
        const timer = setTimeout(abort, 5000);
        try {
          const result = await auth.request<{ launch: string; user: { id: string }; workspaceId: string }>('/consent', {
            method: 'POST', body: { action: 'launch', client, workspaceId }, signal: controller.signal,
          });
          if (!current() || result?.user?.id !== auth.userId || result.workspaceId !== workspaceId) return false;
          if (!controller.signal.aborted && typeof result.launch === 'string' && /^[\w-]{43}$/.test(result.launch)) {
            await open(origin + '/api/mobile/consent/launch#' + target + '.' + result.launch, 'external');
            return true;
          }
        } catch {
          // Older staging deployments and unavailable browsers use the fixed vendor link.
          if (!current()) return false;
        } finally {
          clearTimeout(timer);
          options.signal?.removeEventListener('abort', abort);
        }
      }
      const url = publicTargets[target as keyof typeof publicTargets];
      if ((target === 'Claude' || target === 'claudeConnectors') && !options.browserOnly) {
        // HTTPS lets the OS dispatch verified universal links. If opening an
        // app fails, the very same page opens in Safari.
        try { await open(url, 'external'); }
        catch {
          if (options.signal?.aborted) return false;
          await open(url, 'browser');
        }
      } else await open(url, options.external ? 'external' : 'browser');
      return true;
    }
    if (!targets.some(t => t === target) || !auth.request) return false;
    const details: Record<string, string> = {};
    if (options.mailboxId !== undefined) {
      if (target !== 'mailbox' || !workspaceId || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(options.mailboxId)) return false;
      details.mailboxId = options.mailboxId;
    }
    if (options.assistantClient !== undefined) {
      if (target !== 'assistant' || !['claude', 'chatgpt', 'chatgpt_existing', 'muse'].includes(options.assistantClient)) return false;
      details.assistantClient = options.assistantClient;
    }
    const provider = target === 'microsoft';
    const setup = target === 'inbox' || target === 'assistant';
    if ((provider || setup) && (options.external || !workspaceId)) return false;
    // Dashboard pages expose the full web navigation, including purchases.
    // Keep these outside the release app, with normal browser sign-in and
    // the same account/workspace verification as an explicit external launch.
    const external = options.external || (production && !provider && !setup && target !== 'deleteAccount');
    const request = async (body: Record<string, string | boolean>, controller = new AbortController()) => {
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const result = await auth.request!<Context>('/handoff', {
          method: 'POST', body: { target, workspaceId: workspaceId ?? null, ...details, ...body }, signal: controller.signal,
        });
        if (controller.signal.aborted || !current() || result.user.id !== auth.userId ||
            (workspaceId && result.workspaceId !== workspaceId) || !result.context.startsWith(target + '.') ||
            !/^[A-Za-z]+\.\d{13}\.[\w-]{22}\.[\w-]{43}$/.test(result.context) ||
            (result.paired && !body.proof)) throw Error('Invalid browser context');
        return result;
      } finally { clearTimeout(timer); }
    };
    let proof: string | undefined;
    // Assistant setup uses the same ticket-bound sheet as Settings. A retry
    // in the default browser needs a fresh pairing in that browser's jar.
    const externalAssistant = target === 'assistant' && options.externalAssistant;
    const safari = provider || externalAssistant ? undefined :
      open === present ? (require('./browser') as typeof import('./browser')).safari : options.safari;
    if (!current() || (setup && safari === null)) return false;
    if (!external && workspaceId && safari) {
      const until = Date.now() + 300_000;
      const { launch, context } = await request({ safari: true });
      if (!launch?.startsWith(context + '.') || !/^[\w-]{43}$/.test(launch.slice(context.length + 1))) return false;
      const controller = new AbortController();
      const cancel = () => {
        controller.abort();
        void safari.cancelSettingsAsync(launch).catch(() => {});
      };
      const recovery = watch(context, cancel);
      options.signal?.addEventListener('abort', cancel);
      try {
        const challenge = await safari.openSettingsAsync(launch);
        if (!challenge) { options.onDismiss?.(); return false; }
        if (!current() || !/^[\w-]{43}$/.test(challenge)) return false;
        let authorized = false;
        let verified = false;
        const closed = safari.waitSettingsAsync(launch).then(finished => {
          if (!verified && (!finished || !authorized)) options.onDismiss?.();
          controller.abort();
          return finished;
        });
        const approved = await Promise.race([
          request({ launch, proof: challenge }, controller),
          closed.then(() => null),
        ]);
        if (!approved?.paired || approved.context !== context) return false;
        authorized = true;
        if (!current() || controller.signal.aborted ||
            typeof approved.attempt !== 'string' || !/^[\w-]{43}$/.test(approved.attempt)) return await closed;
        let verification: Promise<boolean>;
        if (target === 'assistant' && options.verifyAssistant) {
          options.onAssistantAttempt?.(approved.attempt);
          verification = options.verifyAssistant(approved.attempt, controller.signal, until);
        } else if (target === 'inbox' && options.verifyInbox) {
          verification = options.verifyInbox(controller.signal, until, approved.attempt);
        } else return await closed;
        const completion = verification.catch(() => false).then(ok => {
          if (!ok || !current() || controller.signal.aborted || Date.now() >= until) return closed;
          verified = true;
          options.onVerified?.();
          return true;
        });
        // The finally block cancels exactly this launch and aborts outstanding
        // reads. A late response cannot dismiss a subsequent presentation.
        return await Promise.race([closed, completion]);
      } finally {
        recovery?.dispose();
        options.signal?.removeEventListener('abort', cancel);
        controller.abort();
        await safari.cancelSettingsAsync(launch);
      }
    }
    if (!external && workspaceId && safari === undefined) {
      const state = await (options.nonce ?? (require('./browser') as typeof import('./browser')).nonce)();
      if (!current() || !/^[\w-]{43}$/.test(state)) return false;
      const callback = await open(endpoint + '?pair=' + state, 'pair');
      if (!callback) { options.onDismiss?.(); return false; }
      const prefix = scheme + '://browser/paired?state=' + state + '&proof=';
      if (!callback.startsWith(prefix) || !/^[\w-]{43}$/.test(callback.slice(prefix.length))) return false;
      proof = callback.slice(prefix.length);
    }
    if (!current()) return false;
    const result = await request(proof ? { proof } : {});
    if ((provider || setup) && (!proof || result.paired !== true)) return false;
    if (target === 'assistant' && typeof result.attempt === 'string' && /^[\w-]{43}$/.test(result.attempt))
      options.onAssistantAttempt?.(result.attempt);
    const recovery = watch(result.context);
    const outside = externalAssistant || external;
    try {
      const callback = await open(endpoint + '?context=' + result.context, outside ? 'external' : proof ? 'paired' : 'browser');
      if (callback) recovery?.receive(callback);
      // On Android, Expo races the app foreground event against Linking.
      // Either can win even for the same legitimate return. A plain browser
      // dismissal may trigger a read but cannot fabricate a receipt.
      if (target === 'inbox' && proof && (!callback || callback === scheme + '://browser/complete') && current() &&
          options.verifyInbox && typeof result.attempt === 'string' && /^[\w-]{43}$/.test(result.attempt)) {
        const controller = new AbortController();
        const abort = () => controller.abort();
        const until = Date.now() + 9000;
        const timer = setTimeout(abort, 9000);
        options.signal?.addEventListener('abort', abort);
        try {
          const verified = await options.verifyInbox(controller.signal, until, result.attempt, true).catch(() => false);
          if (verified && current() && !controller.signal.aborted && Date.now() < until) options.onVerified?.();
        } finally {
          clearTimeout(timer);
          options.signal?.removeEventListener('abort', abort);
          controller.abort();
        }
      }
      return !provider || (current() && callback === scheme + '://browser/complete');
    } catch (error) {
      recovery?.dispose();
      throw error;
    } finally {
      if (!outside) recovery?.dispose();
    }
  } catch {
    return false;
  } finally {
    opening = false;
  }
}

export function openSignupPage(auth: Account, open = present) {
  return openSignedOutPage(auth, 'signup', open);
}

export function openPasswordRecovery(auth: Account, email: string, open = present) {
  return openSignedOutPage(auth, 'recovery', open, email);
}

async function openSignedOutPage(auth: Account, task: 'signup' | 'recovery', open: Present, email = '') {
  if (opening || !isLive(auth) || auth?.status !== 'signedOut' || auth.userId !== null) return false;
  opening = true;
  try {
    if (task === 'recovery') {
      // The reset email must open in the browser that started recovery (PKCE).
      // Keep the browser's sign-in and dashboard navigation outside the app.
      await open(origin + '/forgot-password?from=mobile' + (email && '#email=' + encodeURIComponent(email)), 'external');
    } else {
      // An existing browser login would otherwise redirect straight to the dashboard.
      await open(origin + '/signup?redirect=%2Fonboarding%2Fmobile%2Freturn', 'browser');
    }
    return true;
  } catch { return false; } finally { opening = false; }
}
