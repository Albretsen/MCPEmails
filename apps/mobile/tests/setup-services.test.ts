/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyAssistantAttempt } from '../src/onboarding/assistantAttempt.ts';
import { retryMatches, openPasswordRecovery, openSetupPage, openSignupPage, type SetupDestination } from '../src/onboarding/services.ts';

// This separate test process never imports React Native or opens a browser.
const runtime = globalThis as typeof globalThis & { __DEV__: boolean };
runtime.__DEV__ = true;
process.env.EXPO_PUBLIC_AUTH_ENV = 'staging';
const state = 'N'.repeat(43);
const proof = 'P'.repeat(43);
const endpoint = 'https://staging.mcpemails.com/api/mobile/handoff';
const context = (target: string) => target + '.1900000000000.' + 'r'.repeat(22) + '.' + 'h'.repeat(43);
const signedIn = {
  environment: 'staging', status: 'signedIn', userId: 'account-secret',
  async request<T>(path: string, opts: { body: unknown }) {
    assert.equal(path, '/handoff');
    const payload = opts.body as { target: string; workspaceId: string | null; proof?: string };
    if (payload.proof) assert.equal(payload.proof, proof);
    return { context: context(payload.target), user: { id: 'account-secret' }, workspaceId: 'workspace', paired: !!payload.proof } as T;
  },
};
const signedOut = { environment: 'staging', status: 'signedOut', userId: null };

test('handoff has fixed targets without any user information, production servers or credentials', async () => {
  const urls: string[] = [];
  const open = async (url: string) => { urls.push(url); };
  for (const key of ['mailbox', 'attention', 'gmail', 'outlook', 'icloud', 'imap', 'Claude', 'ChatGPT'] as const) {
    assert.equal(await openSetupPage(signedIn, key, open), true);
  }
  assert.equal(await openSignupPage(signedOut, open), true);
  assert.deepEqual(urls, [
    ...['mailbox', 'attention', 'gmail', 'outlook', 'icloud', 'imap'].map(target => endpoint + '?context=' + context(target)),
    'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fstaging.mcpemails.com%2Fapi%2Fmcp',
    'https://chatgpt.com/plugins',
    'https://staging.mcpemails.com/signup?redirect=%2Fonboarding%2Fmobile%2Freturn',
  ]);
});

test('password recovery opens only our own page outside the app, for a signed-out hosted account', async () => {
  const launches: string[][] = [];
  const open = async (url: string, kind: string) => { launches.push([url, kind]); };
  const typed = 'a+b&from=x#y@example.com';
  for (const auth of [null, signedIn, { ...signedOut, status: 'locked' }, { ...signedOut, automatic: true },
    { ...signedOut, userId: 'stale' }, { ...signedOut, environment: 'fixture' }, { ...signedOut, environment: 'production' }]) {
    assert.equal(await openPasswordRecovery(auth, typed, open), false);
  }
  assert.equal(await openPasswordRecovery(signedOut, typed, async () => { throw Error('private'); }), false);
  const first = openPasswordRecovery(signedOut, typed, open);
  assert.equal(await openPasswordRecovery(signedOut, typed, open), false);
  assert.equal(await first, true);
  assert.equal(await openPasswordRecovery(signedOut, '', open), true);
  const page = 'https://staging.mcpemails.com/forgot-password?from=mobile';
  // The address stays in the fragment, which a browser never sends anywhere.
  assert.deepEqual(launches, [[page + '#email=a%2Bb%26from%3Dx%23y%40example.com', 'external'], [page, 'external']]);
  const url = new URL(launches[0][0]);
  assert.equal(url.origin + url.pathname + url.search, page);
  assert.deepEqual([...new URLSearchParams(url.hash.slice(1))], [['email', typed]]);
});

test('guest, fixture, wrong auth state and untrusted destination cannot initiate handoff', async () => {
  let calls = 0;
  const open = async () => { calls++; };
  for (const account of [null, { ...signedIn, environment: 'fixture' }, { ...signedOut, environment: 'fixture' },
    { ...signedIn, status: 'locked' }, { ...signedOut, status: 'submitting' }, { ...signedIn, userId: null }]) {
    assert.equal(await openSetupPage(account, 'mailbox', open), false);
    assert.equal(await openSignupPage(account, open), false);
  }
  assert.equal(await openSignupPage(signedIn, open), false);
  assert.equal(await openSetupPage(signedOut, 'mailbox', open), false);
  for (const key of ['usage', 'settings', '__proto__', 'constructor', 'https://example.invalid', 'mailbox?x=1']) {
    assert.equal(await openSetupPage(signedIn, key as SetupDestination, open), false);
  }
  try {
    runtime.__DEV__ = false;
    assert.equal(await openSetupPage(signedIn, 'Claude', async () => {}), true);
    assert.equal(await openSignupPage(signedOut, async () => {}), true);
    process.env.EXPO_PUBLIC_AUTH_ENV = 'production';
    assert.equal(await openSetupPage(signedIn, 'Claude', open), false);
    assert.equal(await openSignupPage(signedOut, open), false);
    runtime.__DEV__ = true;
    process.env.EXPO_PUBLIC_AUTH_ENV = 'fixture';
    assert.equal(await openSetupPage(signedIn, 'ChatGPT', open), false);
    assert.equal(await openSignupPage(signedOut, open), false);
  } finally {
    runtime.__DEV__ = true;
    process.env.EXPO_PUBLIC_AUTH_ENV = 'staging';
  }
  assert.equal(calls, 0);
});

test('OS handoff failure is recoverable and exposes no native errors', async () => {
  const fail = async () => { throw new Error('private diagnostic'); };
  assert.equal(await openSetupPage(signedIn, 'Claude', fail), false);
  assert.equal(await openSignupPage(signedOut, fail), false);
});

test('account settings use fixed staging pages and never launch from a paired account', async () => {
  const targets: string[] = [];
  const open = async (url: string) => { targets.push(url); };
  for (const page of ['security', 'members', 'keys', 'automations'] as const) {
    assert.equal(await openSetupPage({ ...signedIn, automatic: true }, page, open), false);
    assert.equal(await openSetupPage(signedIn, page, open), true);
    assert.equal(targets.pop(), endpoint + '?context=' + context(page));
    assert.equal(targets.length, 0);
  }
});

test('system browser pairing pins callback, workspace, state, opening mode and signed-in identity', async () => {
  const options = { workspaceId: 'workspace', nonce: async () => state };
  const opened: string[] = [];
  const valid = 'mcpemails-dev://browser/paired?state=' + state + '&proof=' + proof;
  const browser = async (url: string, mode: string) => {
    opened.push(mode + ' ' + url);
    if (mode === 'pair') return valid;
  };
  assert.equal(await openSetupPage(signedIn, 'security', browser, options), true);
  assert.deepEqual(opened.splice(0), ['pair ' + endpoint + '?pair=' + state, 'paired ' + endpoint + '?context=' + context('security')]);
  assert.equal(await openSetupPage(signedIn, 'keys', browser, { ...options, external: true }), true);
  assert.deepEqual(opened.splice(0), ['external ' + endpoint + '?context=' + context('keys')]);
  for (const bad of [undefined, valid + '&next=evil', valid.replace(state, proof), valid.replace('browser/paired', 'auth/callback')]) {
    let calls = 0;
    assert.equal(await openSetupPage(signedIn, 'security', async () => { calls++; return bad; }, options), false);
    assert.equal(calls, 1);
  }
  assert.equal(await openSetupPage(signedIn, 'security', browser, { ...options, workspaceId: 'other' }), false);
  assert.equal(await openSetupPage({ ...signedIn, userId: 'other' }, 'security', browser, options), false);
  assert.equal(await openSetupPage(signedIn, 'security', browser, { ...options, current: () => false }), false);
  assert.deepEqual(opened, Array(2).fill('pair ' + endpoint + '?pair=' + state));
});

test('a second tap cannot present another native auth controller while pairing', async () => {
  let finish!: () => void;
  const waiting = new Promise<void>(resolve => { finish = resolve; });
  const first = openSetupPage(signedIn, 'mailbox', async () => waiting, { workspaceId: 'workspace', nonce: async () => state });
  assert.equal(await openSetupPage(signedIn, 'keys', async () => assert.fail()), false);
  finish();
  assert.equal(await first, false);
});

function safariFlow(target = 'mailbox', attempt?: string) {
  const calls: string[] = [];
  const launch = context(target) + '.' + state;
  const actor = {
    ...signedIn,
    async request<T>(path: string, options: { body: unknown }) {
      const body = options.body as { safari?: boolean };
      calls.push(body.safari ? 'start' : 'authorize');
      assert.deepEqual(body, { target, workspaceId: 'workspace', ...(body.safari ? { safari: true } : { proof, launch }) });
      return { ...await signedIn.request<object>(path, options), launch, attempt } as T;
    },
  };
  let dismiss!: (result: boolean) => void;
  const dismissed = new Promise<boolean>(resolve => { dismiss = resolve; });
  const safari = {
    async openSettingsAsync(value: string) {
      assert.equal(value, launch);
      calls.push('Safari');
      return proof;
    },
    async waitSettingsAsync(value: string) {
      assert.equal(value, launch);
      calls.push('wait');
      return dismissed;
    },
    async cancelSettingsAsync(value: string) {
      assert.equal(value, launch);
      dismiss(false);
    },
  };
  return { calls, actor, safari, dismiss };
}

test('iOS opens one Safari view, approves the native challenge and waits for dismissal', async () => {
  const { calls, actor, safari, dismiss } = safariFlow();
  const opening = openSetupPage(actor, 'mailbox', async () => assert.fail(), { workspaceId: 'workspace', safari });
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['start', 'Safari', 'wait', 'authorize']);
  assert.equal(await openSetupPage(actor, 'keys', async () => assert.fail()), false);
  dismiss(true);
  assert.equal(await opening, true);
  const modes: string[] = [];
  assert.equal(await openSetupPage(signedIn, 'keys', async (_, kind) => { modes.push(kind); },
    { workspaceId: 'workspace', safari, external: true }), true);
  assert.equal(await openSetupPage(signedIn, 'keys', async (_, kind) => { modes.push(kind); },
    { workspaceId: 'workspace', safari: null }), true);
  assert.deepEqual(modes, ['external', 'browser']);
});

test('iOS cancellation, timeout, invalid challenge or invalidated account never open another view', async () => {
  for (const challenge of ['', proof + '&next=other', proof]) {
    const { calls, actor, safari } = safariFlow();
    const controller = new AbortController();
    safari.openSettingsAsync = async () => {
      if (challenge === proof) controller.abort();
      return challenge;
    };
    const result = await openSetupPage(actor, 'mailbox', async () => assert.fail(), {
      workspaceId: 'workspace', safari, signal: controller.signal,
    });
    assert.equal(result, false);
    assert.deepEqual(calls, ['start']);
  }
  const { actor, safari } = safariFlow();
  const controller = new AbortController();
  const opening = openSetupPage(actor, 'mailbox', async () => assert.fail(), {
    workspaceId: 'workspace', safari, signal: controller.signal,
  });
  await new Promise<void>(resolve => setImmediate(resolve));
  controller.abort();
  assert.equal(await opening, false);
});

test('Claude uses verified HTTPS app dispatch with identical browser fallback. ChatGPT uses the web plugin page.', async () => {
  const calls: string[] = [];
  const open = async (url: string, mode: string) => {
    calls.push(mode + ' ' + url);
    if (mode === 'external') throw Error('No handler');
  };
  const claude = 'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fstaging.mcpemails.com%2Fapi%2Fmcp';
  assert.ok(await openSetupPage(signedIn, 'Claude', open));
  assert.deepEqual(calls.splice(0), ['external ' + claude, 'browser ' + claude]);
  assert.ok(await openSetupPage(signedIn, 'Claude', open, { browserOnly: true }));
  assert.deepEqual(calls.splice(0), ['browser ' + claude]);
  const existing = 'https://claude.ai/customize/connectors';
  assert.ok(await openSetupPage(signedIn, 'claudeConnectors', async (url, mode) => {
    calls.push(mode + ' ' + url);
  }));
  assert.deepEqual(calls.splice(0), ['external ' + existing]);
  assert.ok(await openSetupPage(signedIn, 'claudeConnectors', open));
  assert.deepEqual(calls.splice(0), ['external ' + existing, 'browser ' + existing]);
  assert.ok(await openSetupPage(signedIn, 'ChatGPT', open));
  assert.deepEqual(calls.splice(0), ['browser https://chatgpt.com/plugins']);
});

test('Microsoft inbox consent requires a workspace and a paired system auth session', async () => {
  const modes: string[] = [];
  const open = async (_url: string, mode: string) => {
    modes.push(mode);
    if (mode === 'pair') return 'mcpemails-dev://browser/paired?state=' + state + '&proof=' + proof;
    if (mode === 'paired') return 'mcpemails-dev://browser/complete';
  };
  const options = { workspaceId:'workspace', nonce:async () => state, safari:safariFlow().safari };
  assert.equal(await openSetupPage(signedIn, 'microsoft', open), false);
  assert.equal(await openSetupPage(signedIn, 'microsoft', open, {...options, external:true}), false);
  assert.deepEqual(modes, []);
  const unpaired = { ...signedIn, async request<T>() {
    return { paired:false, context:context('microsoft'), workspaceId:'workspace', user:{id:signedIn.userId} } as T;
  } };
  assert.equal(await openSetupPage(unpaired, 'microsoft', open, options), false);
  assert.deepEqual(modes.splice(0), ['pair']);
  assert.ok(await openSetupPage(signedIn, 'microsoft', open, options));
  assert.deepEqual(modes, ['pair','paired']);
  assert.equal(await openSetupPage(signedIn, 'microsoft',
    (url, mode) => mode === 'paired' ? Promise.resolve(undefined) : open(url, mode), options), false);
});

test('web setup requires a paired account and opens only the matching web destination', async () => {
  const calls: string[] = [];
  const open = async (url: string, mode: string) => {
    calls.push(mode + ' ' + url);
    if (mode === 'pair') return 'mcpemails-dev://browser/paired?state=' + state + '&proof=' + proof;
  };
  const options = { workspaceId: 'workspace', nonce: async () => state };
  const pair = 'pair ' + endpoint + '?pair=' + state;
  for (const target of ['inbox','assistant'] as const) {
    const unpaired = { ...signedIn, async request<T>() {
      return { paired:false, context:context(target), workspaceId:'workspace', user:{id:signedIn.userId} } as T;
    } };
    assert.equal(await openSetupPage(signedIn, target, open), false);
    assert.equal(await openSetupPage(signedIn, target, open, { ...options, external:true }), false);
    assert.deepEqual(calls, []);
    assert.equal(await openSetupPage(unpaired, target, open, options), false);
    assert.deepEqual(calls.splice(0), [pair]);
    assert.equal(await openSetupPage(signedIn, target, open, { ...options, workspaceId:'other' }), false);
    assert.deepEqual(calls.splice(0), [pair]);
    assert.ok(await openSetupPage(signedIn, target, open, options));
    const mode = 'paired';
    assert.deepEqual(calls.splice(0), [pair, mode + ' ' + endpoint + '?context=' + context(target)]);
  }
  assert.ok(await openSetupPage(signedIn, 'assistant', open, { ...options, externalAssistant:true, safari:safariFlow().safari }));
  assert.deepEqual(calls, [pair, 'external ' + endpoint + '?context=' + context('assistant')]);
});

test('inbox setup uses a single verified Safari controller on iOS', async () => {
  const { actor, safari, calls, dismiss } = safariFlow('inbox');
  const open = async () => { assert.fail('unexpected unpaired fallback'); };
  const opening = openSetupPage(actor, 'inbox', open, { safari, workspaceId: 'workspace' });
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['start', 'Safari', 'wait', 'authorize']);
  dismiss(true);
  assert.ok(await opening);
  assert.equal(await openSetupPage(actor, 'inbox', open, { safari:null, workspaceId: 'workspace' }), false);
});

test('managed iOS setup launches a one-use marker for the correct client without account details', async () => {
  const workspaceId = 'workspace-secret';
  const launch = 'm'.repeat(43);
  for (const target of ['Claude', 'claudeConnectors', 'ChatGPT'] as const) {
    const calls: string[] = [];
    const actor = { ...signedIn, async request<T>(path: string, options: { body: unknown; signal: AbortSignal }) {
      assert.equal(path, '/consent');
      assert.deepEqual(options.body, { action: 'launch', client: target === 'ChatGPT' ? 'chatgpt' : 'claude', workspaceId });
      assert.equal(options.signal.aborted, false);
      return { user: { id: signedIn.userId }, workspaceId, launch } as T;
    } };
    const open = async (url: string, kind: string) => { calls.push(kind + ' ' + url); };
    assert.ok(await openSetupPage(actor, target, open, { appConsent: true, workspaceId }));
    assert.deepEqual(calls, ['external https://staging.mcpemails.com/api/mobile/consent/launch#' + target + '.' + launch]);
  }
});

test('setup falls back to a fixed vendor link on unavailability, never after cancellation or identity drift', async () => {
  const options = { appConsent: true, workspaceId: 'workspace' };
  const calls: string[] = [];
  const open = async (url: string) => { calls.push(url); };
  const actor = (workspaceId: string, launch: string) => ({
    ...signedIn, async request<T>() { return { user: { id: signedIn.userId }, workspaceId, launch } as T; },
  });
  const failed = { ...signedIn, async request<T>(): Promise<T> { throw Error('unavailable'); } };
  assert.ok(await openSetupPage(failed, 'ChatGPT', open, options));
  assert.ok(await openSetupPage(actor('workspace', 'bad?url=other'), 'ChatGPT', open, options));
  assert.ok(await openSetupPage(actor('workspace', state), 'ChatGPT', open, { ...options, appConsent: false }));
  assert.deepEqual(calls.splice(0), Array(3).fill('https://chatgpt.com/plugins'));
  assert.equal(await openSetupPage(actor('other', state), 'ChatGPT', open, options), false);
  const controller = new AbortController();
  const cancelled = { ...signedIn, async request<T>(): Promise<T> { controller.abort(); throw Error('cancelled'); } };
  assert.equal(await openSetupPage(cancelled, 'Claude', open, { ...options, signal: controller.signal }), false);
  assert.equal(calls.length, 0);
});

test('abandoning setup is a dismissal, never a retry or vendor launch', async () => {
  const options = { workspaceId: 'workspace', nonce: async () => state };
  let dismissed = false;
  const calls: string[] = [];
  const open = async (_url: string, mode: string) => { calls.push(mode); };
  const onDismiss = () => { dismissed = true; };
  assert.equal(await openSetupPage(signedIn, 'assistant', open, { ...options, onDismiss }), false);
  assert.ok(dismissed);
  assert.deepEqual(calls, ['pair']);
  dismissed = false;
  const { actor, safari } = safariFlow('inbox');
  safari.openSettingsAsync = async () => '';
  assert.equal(await openSetupPage(actor, 'inbox', open, { ...options, safari, onDismiss }), false);
  assert.ok(dismissed);
  assert.deepEqual(calls, ['pair']);
});

const attempt = 'a'.repeat(43);
const connection = { id: 'c'.repeat(43), client: 'claude', connectedAt: '2026-12-17T18:00:00.000Z', attempt };
const confirmed = { workspaceId: 'workspace', user: { id: signedIn.userId }, milestone: { completed: true, resetAt: null }, connection };

function assistantSheet(results: unknown[], receipt = attempt) {
  const { actor, safari, calls, dismiss } = safariFlow('assistant', receipt);
  const cancel = safari.cancelSettingsAsync;
  const lifetime = new AbortController();
  const status = { userId: actor.userId, async request<T>(path: string, opts?: { method?: string; signal?: AbortSignal }) {
    calls.push('read');
    assert.equal(path, '/assistant');
    assert.equal(opts?.method, 'GET');
    assert.equal(opts?.signal?.aborted, false);
    return await results.shift() as T;
  } };
  const opening = openSetupPage(actor, 'assistant', async () => assert.fail('unexpected external launch'), {
    workspaceId: 'workspace', signal: lifetime.signal,
    safari: { ...safari, async cancelSettingsAsync(value) { calls.push('close'); await cancel(value); } },
    verifyAssistant: (id, signal, until) => verifyAssistantAttempt(status, 'workspace', id, signal,
      () => true, until, async () => { if (!results.length) throw Error('stop after samples'); },
      result => calls.push(result.status.connectedClient ?? 'unattributed')),
    onVerified: () => calls.push('verified'),
    onDismiss: () => calls.push('dismissed'),
  });
  return { opening, calls, dismiss, lifetime };
}

test('assistant sheet closes exactly its own launch after an attributed verified connection', async () => {
  const { opening, calls } = assistantSheet([
    { ...confirmed, connection: { ...connection, attempt: proof } },
    { ...confirmed, initialized: ['claude'], assistant: { client: 'claude', connectedAt: connection.connectedAt }, connection: undefined },
    confirmed,
  ]);
  assert.ok(await opening);
  assert.deepEqual(calls, ['start','Safari','wait','authorize','read','read','read','claude','verified','close']);
});

test('existing connections, unrelated activity and stale or invalid receipts leave the sheet open', async () => {
  const { connection: previous, ...milestone } = confirmed;
  const { attempt: unused, ...unattributed } = previous;
  for (const event of [
    milestone, { ...milestone, connection: unattributed },
    { ...milestone, initialized: ['claude'], assistant: { client: 'claude', connectedAt: connection.connectedAt } },
    { ...confirmed, connection: { ...connection, attempt: proof } },
    { ...confirmed, user: { id: 'other' } }, { ...confirmed, workspaceId: 'other' },
    { ...confirmed, milestone: { completed: false, resetAt: null } },
    { ...confirmed, milestone: { completed: true, resetAt: '2026-12-17T18:01:00.000Z' } },
  ]) {
    const { opening, calls, dismiss } = assistantSheet([event]);
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.deepEqual(calls, ['start','Safari','wait','authorize','read']);
    dismiss(true);
    assert.ok(await opening);
    assert.equal(calls.includes('verified'), false);
  }
  const invalid = assistantSheet([confirmed], 'invalid');
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.deepEqual(invalid.calls, ['start','Safari','wait','authorize']);
  invalid.dismiss(true);
  await invalid.opening;
});

test('closing the sheet or losing the account prevents late status from verifying', async () => {
  for (const reason of ['close', 'lock']) {
    let reply!: (value: unknown) => void;
    const { opening, calls, dismiss, lifetime } = assistantSheet([new Promise(resolve => { reply = resolve; })]);
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(calls.at(-1), 'read');
    if (reason === 'lock') lifetime.abort();
    else dismiss(true);
    assert.equal(await opening, reason === 'close');
    reply(confirmed);
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(calls.includes('verified'), false);
  }
});

test('assistant verification pauses during sign-in interruptions, rechecks foreground and stops on expiry', async () => {
  const foreground = [false, true, false, true, true];
  const controller = new AbortController();
  let reads = 0;
  const auth = { userId: signedIn.userId, async request<T>() { reads++; return confirmed as T; } };
  const active = async () => foreground.shift() === true;
  const verify = (until: number) => verifyAssistantAttempt(auth, 'workspace', attempt, controller.signal,
    active, until, async () => {});
  assert.equal(await verify(Date.now() - 1000), false);
  assert.equal(reads, 0);
  assert.equal(await verify(Date.now() + 60_000), true);
  assert.equal(reads, 2);
  assert.equal(foreground.length, 0);
  controller.abort();
  assert.equal(await verify(Date.now() + 60_000), false);
  assert.equal(reads, 2);
});

test('a verification response arriving after its deadline does not close Safari', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let reply!: (value: unknown) => void;
  const { opening, calls, dismiss } = assistantSheet([new Promise(resolve => { reply = resolve; })]);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(calls.at(-1), 'read');
  t.mock.timers.tick(10_001);
  reply(confirmed);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(calls.at(-1), 'read');
  dismiss(true);
  assert.ok(await opening);
  assert.equal(calls.includes('verified'), false);
});

test('paired browsers expose a scoped attempt but never certify it on return', async () => {
  for (const externalAssistant of [true, false]) {
    const seen: string[] = [];
    const actor = { ...signedIn, async request<T>(path: string, opts: { body: unknown }) {
      return { ...await signedIn.request<object>(path, opts), attempt } as T;
    } };
    assert.ok(await openSetupPage(actor, 'assistant', async (_url, mode) => {
      if (mode === 'pair') return 'mcpemails-dev://browser/paired?state=' + state + '&proof=' + proof;
      return 'mcpemails-dev://browser/complete';
    }, {
      workspaceId: 'workspace', nonce: async () => state, externalAssistant,
      onAssistantAttempt: value => seen.push(value), onVerified: () => seen.push('verified'),
    }));
    assert.deepEqual(seen, [attempt]);
  }
});

test('a retry hint must match the exact launch, environment and callback route', () => {
  const url = 'mcpemails-dev://browser/complete?retry=' + 'r'.repeat(22);
  assert.ok(retryMatches(context('inbox'), url));
  for (const other of [url + '&more=1', url + '#', url.replace('-dev', ''), url.replace('complete', 'paired'), url.slice(0, -1)])
    assert.equal(retryMatches(context('inbox'), other), false);
  assert.equal(retryMatches(context('inbox').replace('r'.repeat(22), 'a'.repeat(22)), url), false);
  assert.equal(retryMatches('invalid', url), false);
});

test('repair and assistant hints travel in authenticated requests only', async () => {
  const mailboxId = '10000000-0000-4000-b000-000000000000';
  const bodies: unknown[] = [];
  const actor = { ...signedIn, async request<T>(path: string, opts: { body: unknown }) {
    bodies.push(opts.body);
    return signedIn.request<T>(path, opts);
  } };
  const open = async (url: string, kind: string) => {
    assert.ok(!url.includes(mailboxId) && !url.includes('chatgpt'));
    if (kind === 'pair') return 'mcpemails-dev://browser/paired?state=' + state + '&proof=' + proof;
  };
  const opts = { workspaceId: 'workspace', nonce: async () => state };
  assert.equal(await openSetupPage(actor, 'keys', open, { ...opts, mailboxId }), false);
  assert.equal(await openSetupPage(actor, 'mailbox', open, { ...opts, assistantClient:'claude' }), false);
  assert.equal(await openSetupPage(actor, 'assistant', open, { ...opts, assistantClient:'chatgpt&x=1' }), false);
  assert.ok(await openSetupPage(actor, 'mailbox', open, { ...opts, mailboxId, external:true }));
  assert.ok(await openSetupPage(actor, 'assistant', open, { ...opts, assistantClient:'chatgpt_existing' }));
  assert.deepEqual(bodies, [
    { target:'mailbox', workspaceId:'workspace', mailboxId },
    { target:'assistant', workspaceId:'workspace', assistantClient:'chatgpt_existing', proof },
  ]);
});

test('only a receipt for the current inbox flow may end its Safari presentation', async () => {
  const expected = 'i'.repeat(43);
  const { actor, safari } = safariFlow('inbox', expected);
  let verified = false;
  const opened = await openSetupPage(actor, 'inbox', async () => assert.fail(), {
    safari, workspaceId: 'workspace',
    verifyInbox: async (signal, until, attempt) => !signal.aborted && Date.now() < until && attempt === expected,
    onVerified: () => { verified = true; },
  });
  assert.ok(opened && verified);
});

test('a paired inbox callback only highlights the mailbox after a verified read', async () => {
  const actor = { ...signedIn, async request<T>(path: string, opts: { body: unknown }) {
    return { ...await signedIn.request<object>(path, opts), attempt } as T;
  } };
  for (const outcome of ['cancel', 'missing', 'confirmed', 'foreground-first', 'unrelated']) {
    const seen: string[] = [];
    assert.ok(await openSetupPage(actor, 'inbox', async (_url, mode) => {
      if (mode === 'pair') return 'mcpemails-dev://browser/paired?state=' + state + '&proof=' + proof;
      if (outcome === 'unrelated') return 'mcpemails-dev://browser/complete?other';
      if (outcome === 'confirmed' || outcome === 'missing') return 'mcpemails-dev://browser/complete';
    }, {
      workspaceId: 'workspace', nonce: async () => state,
      verifyInbox: async (signal, until, id, once) => {
        if (once) seen.push(id);
        return (outcome === 'confirmed' || outcome === 'foreground-first') && !signal.aborted && Date.now() < until;
      },
      onVerified: () => seen.push('verified'),
    }));
    assert.deepEqual(seen, outcome === 'confirmed' || outcome === 'foreground-first' ? [attempt, 'verified'] : outcome === 'unrelated' ? [] : [attempt]);
  }
});
