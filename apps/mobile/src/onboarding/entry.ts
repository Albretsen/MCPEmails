import { isHosted } from '../auth/deployment.ts';
import { previewScenario, type HeldSample, type Scenario } from '../attention/model.ts';
import type { Guide } from './progress.ts';

export const draftScenarios = ['drafts', 'clear', 'loading', 'error'] as const;
export type DraftScenario = typeof draftScenarios[number];
/** `drafts` alone is the filled list. The others are `drafts/clear` and so on. */
export type DraftPreview = `drafts/${DraftScenario}`;
export type PreviewTarget = Scenario | HeldSample | 'workspaces' | 'locked' | 'welcome' | DraftPreview;
export type Intent = 'existing' | 'new';
export type Entry = 'Welcome' | 'SignIn';

// This hint chooses the signed-out screen only. It never determines whether
// an authenticated account receives setup.
export function firstScreen(saved: Entry, realEntry?: Intent) {
  return realEntry === 'new' ? 'Register' : realEntry === 'existing' ? 'SignIn' : saved;
}

// The welcome tour works offline. For returning users reveal either the
// actual provider choices or the retry action, never the intermediate state.
export function entryReady(mounted: boolean, saved: Entry | null, intent: Intent | undefined,
  auth: { environment: string; automatic: boolean; methods?: object | null } | null) {
  if (!mounted || !saved) return false;
  return firstScreen(saved, intent) === 'Welcome' || !auth || !isHosted(auth.environment) ||
    auth.automatic || auth.methods !== undefined;
}

// The example picker starts a new journey. Back from either provider page
// must return to the example or result, even if the same provider page was
// used to reach the picker. Within this journey, switching back can reuse it.
export function accountTransition(history: readonly string[], target: 'SignIn' | 'Register') {
  if (history.lastIndexOf(target) > history.lastIndexOf('Demo')) return 'pop';
  // Cancelling email signup must leave no password form behind Sign in.
  if (target === 'SignIn' && history.at(-1) === 'Credentials') return 'replace';
  return 'push';
}

// Preserve every page up to the example picker, including its scroll position and the real entry point.
// Back skips the decided request. Undo alone restores that request and its sample conversation.
export function exampleStack<T extends { name: string }>(history: readonly T[], answer: 'approved' | 'rejected' | 'undo') {
  const picker = history.map(page => page.name).lastIndexOf('Demo');
  if (picker < 0) return;
  const throughPicker = history.slice(0, picker + 1);
  const routes = answer === 'undo'
    ? [...throughPicker, { name: 'Example', params: { id: 'reply' } } as const, { name: 'Review' } as const]
    : [...throughPicker, { name: 'Result', params: { decision: answer } } as const];
  return { routes, index: routes.length - 1 };
}

// Whether nothing lies under a page. canGoBack() also turns true when another
// page is pushed on top, and nothing draws the covered page again once that is
// gone: what it left out in the meantime stayed away.
export function bottomPage(routes: readonly { key: string }[], key: string) {
  return routes[0]?.key === key;
}

export function previewTarget(url: string | null, development: boolean): PreviewTarget | null {
  if (process.env.EXPO_PUBLIC_MOBILE_PROFILE !== 'production-release' && development && url && /^(com\.mcpemails\.(staging|mobile\.dev)|mcpemails-dev):\/\/preview\/welcome$/.test(url)) {
    return 'welcome';
  }
  const drafts = /^(?:com\.mcpemails\.(?:staging|mobile\.dev)|mcpemails-dev):\/\/preview\/drafts(?:\/([a-z]+))?$/.exec(url ?? '');
  if (process.env.EXPO_PUBLIC_MOBILE_PROFILE !== 'production-release' && development && drafts) {
    const scenario = draftScenarios.find(value => value === (drafts[1] ?? 'drafts'));
    return scenario ? `drafts/${scenario}` : null;
  }
  return previewScenario(url, development);
}

// Signed-out routing is device-wide but isolated by environment. It stores
// no account identifier and never represents successful authentication.
export function createEntryStore(storage: {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string) => Promise<void>;
}) {
  const key = (environment: string) => 'mcpemails.' + environment + '.first-run.v1';
  let writing = Promise.resolve();
  return {
    async read(environment: string): Promise<Entry> {
      try {
        await writing;
        const value = await storage.get(key(environment));
        // A browser launch is not a signup. Discard legacy pending markers.
        return value === null ? 'Welcome' : 'SignIn';
      } catch {
        return 'SignIn';
      }
    },
    remember(environment: string) {
      writing = writing.then(() => storage.set(key(environment), 'returning'))
        .catch(() => {});
      return writing;
    },
  };
}

// Existing accounts, including first mobile sign-ins, always land on Attention.
// Their optional setup progress remains available under Settings.
export function afterAuthentication(guide: Guide, newAccount: boolean): Guide {
  if (!guide.firstVisit || newAccount) return guide;
  return { ...guide, firstVisit: false };
}

// Both managed and direct staging use Dashboard. Its transport performs
// the anonymous deployment probe before attaching a bearer on either host.
// Only standalone development accounts use the local navigation stack.
export function localAttention(development: boolean, environment: string) {
  return development && environment === 'fixture';
}

export function liveSetup(
  auth: { environment: string; automatic: boolean; userId: string | null },
  snapshot: { noDelivery?: boolean; user: { id: string } },
) {
  return isHosted(auth.environment) && !auth.automatic && snapshot.noDelivery === false &&
    !!auth.userId && snapshot.user.id === auth.userId;
}
