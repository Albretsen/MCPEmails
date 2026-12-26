import { GMAIL_SCOPES, grantedGmailScope } from './gmail-grant.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertGmailOAuthCapClosed,
  decideGmailOAuthAccess,
  decideGmailOAuthCap,
  resolveGmailOAuthAccess,
  GMAIL_OAUTH_CAP_EVENT,
  GMAIL_OAUTH_RESERVE,
  GMAIL_OAUTH_USER_CAP,
  loadGmailOAuthCapState,
} from './gmail-oauth-gate.ts';

test('the cap closes once fewer than the reserve remain', () => {
  assert.equal(GMAIL_OAUTH_USER_CAP, 100);
  assert.equal(GMAIL_OAUTH_RESERVE, 5);
  assert.equal(decideGmailOAuthCap(94).closed, false);
  assert.equal(decideGmailOAuthCap(95).closed, false);
  assert.equal(decideGmailOAuthCap(95).remaining, 5);
  assert.equal(decideGmailOAuthCap(96).closed, true);
  assert.equal(decideGmailOAuthCap(100).closed, true);
  assert.equal(decideGmailOAuthCap(130).remaining, 0);
});

test('an unknown count closes the cap', () => {
  assert.equal(decideGmailOAuthCap(null).closed, true);
  assert.equal(decideGmailOAuthCap(Number.NaN).closed, true);
});

test('only Pro (solo) and Business (pro) may start a new Gmail sign-in', () => {
  for (const plan of ['free', 'personal', null, 'enterprise', '']) {
    const access = decideGmailOAuthAccess({ plan, capClosed: false });
    assert.equal(access.allowed, false, String(plan));
    assert.equal(access.refusal, 'plan');
  }
  for (const plan of ['solo', 'pro']) {
    assert.equal(decideGmailOAuthAccess({ plan, capClosed: false }).allowed, true, plan);
    const closed = decideGmailOAuthAccess({ plan, capClosed: true });
    assert.equal(closed.allowed, false);
    assert.equal(closed.refusal, 'cap');
  }
});

function fakeClient(opts: { summary?: unknown; summaryError?: boolean; recentAlerts?: number }) {
  const emitted: unknown[] = [];
  const client = {
    rpc: async (name: string, args?: unknown) => {
      if (name === 'gmail_oauth_cap_summary') {
        return opts.summaryError ? { data: null, error: { message: 'boom' } } : { data: opts.summary, error: null };
      }
      if (name === 'emit_system_event') {
        emitted.push(args);
        return { data: null, error: null };
      }
      throw new Error(`unexpected rpc ${name}`);
    },
    from: (table: string) => {
      assert.equal(table, 'system_events');
      const chain = {
        select: () => chain,
        eq: (col: string, value: string) => {
          assert.equal(col, 'event_type');
          assert.equal(value, GMAIL_OAUTH_CAP_EVENT);
          return chain;
        },
        gte: async () => ({ count: opts.recentAlerts ?? 0, error: null }),
      };
      return chain;
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { client: client as any, emitted };
}

test('the load uses the larger of our floor and the Console figure', async () => {
  const floorOnly = fakeClient({ summary: [{ distinct_ever: 95, google_reported_users: null }] });
  assert.deepEqual(await loadGmailOAuthCapState(floorOnly.client), { used: 95, remaining: 5, closed: false });
  const console = fakeClient({ summary: [{ distinct_ever: 95, google_reported_users: 98 }] });
  assert.deepEqual(await loadGmailOAuthCapState(console.client), { used: 98, remaining: 2, closed: true });
});

test('a failed load fails closed', async () => {
  const { client } = fakeClient({ summaryError: true });
  assert.equal((await loadGmailOAuthCapState(client)).closed, true);
  const empty = fakeClient({ summary: [] });
  assert.equal((await loadGmailOAuthCapState(empty.client)).closed, true);
});

test('the alert is sent once per window and never for an open or unknown cap', async () => {
  const first = fakeClient({ recentAlerts: 0 });
  assert.equal(await alertGmailOAuthCapClosed(first.client, decideGmailOAuthCap(97)), 'sent');
  assert.equal(first.emitted.length, 1);
  assert.deepEqual(first.emitted[0], {
    p_event_type: GMAIL_OAUTH_CAP_EVENT,
    p_payload: { used: 97, remaining: 3, cap: 100, reserve: 5 },
  });

  const repeat = fakeClient({ recentAlerts: 1 });
  assert.equal(await alertGmailOAuthCapClosed(repeat.client, decideGmailOAuthCap(97)), 'deduped');
  assert.equal(repeat.emitted.length, 0);

  const open = fakeClient({});
  assert.equal(await alertGmailOAuthCapClosed(open.client, decideGmailOAuthCap(90)), 'skipped');
  assert.equal(await alertGmailOAuthCapClosed(open.client, decideGmailOAuthCap(null)), 'skipped');
  assert.equal(open.emitted.length, 0);
});


test('reserve invitation is bound to the verified account, workspace, plan, time and available capacity', async () => {
  const email = 'owner@example.com';
  const invite = { email, workspace_id: 'w', expires_at: new Date(Date.now() + 60000).toISOString() };
  const user = { email, email_confirmed_at: '2026-01-01', app_metadata: { gmail_oauth_invite: invite } };
  const input = { plan: 'solo', cap: decideGmailOAuthCap(97), workspaceId: 'w', user };
  const chain = { select: () => chain, eq: () => chain, in: async () => ({ data: [] as object[], error: null }) };
  const db = { from: () => chain } as unknown as Parameters<typeof resolveGmailOAuthAccess>[0];
  assert.equal((await resolveGmailOAuthAccess(db, input)).loginHint, email);
  assert.equal((await resolveGmailOAuthAccess(db, { ...input, returnedEmail: email })).allowed, true);
  for (const change of [
    { returnedEmail: 'other@example.com' }, { workspaceId: 'other' }, { plan: 'free' },
    { cap: decideGmailOAuthCap(null) }, { cap: decideGmailOAuthCap(100) },
    { user: { ...user, email_confirmed_at: undefined } }, { user: { ...user, app_metadata: {} } },
    { user: { ...user, app_metadata: { gmail_oauth_invite: { ...invite, expires_at: '2020-01-01' } } } },
  ]) assert.equal((await resolveGmailOAuthAccess(db, { ...input, ...change })).allowed, false);
  chain.in = async () => ({ data: [{ email_address: email, provider: 'gmail' }], error: null });
  assert.equal((await resolveGmailOAuthAccess(db, input)).allowed, false);
});

test('two approved addresses can connect independently, including a former IMAP mailbox', async () => {
  const email = 'owner@example.com';
  const secondary = 'personal@gmail.com';
  const invite = { email, secondary_email: secondary, workspace_id: 'w', expires_at: new Date(Date.now() + 60000).toISOString() };
  const user = { email, email_confirmed_at: '2026-01-01', app_metadata: { gmail_oauth_invite: invite } };
  const input = { plan: 'solo', cap: decideGmailOAuthCap(97), workspaceId: 'w', user };
  const rows = [{ email_address: secondary, provider: 'imap', deleted_at: '2026-01-01' }];
  const chain = { select: () => chain, eq: () => chain, in: async () => ({ data: rows, error: null }) };
  const db = { from: () => chain } as unknown as Parameters<typeof resolveGmailOAuthAccess>[0];
  const check = (returnedEmail?: string) => resolveGmailOAuthAccess(db, { ...input, returnedEmail });
  assert.equal((await check()).selectAccount, true);
  assert.equal((await check(secondary)).allowed, true);
  assert.equal((await check(email)).allowed, true);
  assert.equal((await check('other@gmail.com')).allowed, false);
  rows[0].provider = 'gmail';
  assert.equal((await check(secondary)).allowed, false);
  assert.equal((await check()).loginHint, email);
  rows.push({ email_address: email, provider: 'gmail', deleted_at: '2026-01-02' });
  assert.equal((await check()).allowed, false);
});

test('an app-review invite accepts a few unknown addresses, and only while they last', async () => {
  const email = 'owner@example.com';
  const invite = { email, extra_addresses: 2, workspace_id: 'w', expires_at: new Date(Date.now() + 60000).toISOString() };
  const user = { email, email_confirmed_at: '2026-01-01', app_metadata: { gmail_oauth_invite: invite as object } };
  const input = { plan: 'pro', cap: decideGmailOAuthCap(97), workspaceId: 'w', user };
  const rows = [{ email_address: email, provider: 'gmail', deleted_at: null as string | null }];
  const chain = { select: () => chain, eq: () => chain, in: async () => ({ data: rows, error: null }) };
  const db = { from: () => chain } as unknown as Parameters<typeof resolveGmailOAuthAccess>[0];
  const check = (returnedEmail?: string, change = {}) => resolveGmailOAuthAccess(db, { ...input, returnedEmail, ...change });
  assert.equal((await check()).selectAccount, true);
  assert.equal((await check('reviewer@gmail.com')).allowed, true);
  for (const change of [
    { cap: decideGmailOAuthCap(100) }, { plan: 'free' }, { workspaceId: 'other' },
    { user: { ...user, app_metadata: { gmail_oauth_invite: { ...invite, expires_at: '2020-01-01' } } } },
    { user: { ...user, app_metadata: { gmail_oauth_invite: { ...invite, extra_addresses: 'many' } } } },
    { user: { ...user, app_metadata: { gmail_oauth_invite: { ...invite, extra_addresses: undefined } } } },
  ]) assert.equal((await check('reviewer@gmail.com', change)).allowed, false);
  rows.push({ email_address: 'one@gmail.com', provider: 'gmail', deleted_at: '2026-01-02' });
  assert.equal((await check('reviewer@gmail.com')).allowed, true);
  rows.push({ email_address: 'two@gmail.com', provider: 'gmail', deleted_at: null });
  assert.equal((await check('reviewer@gmail.com')).allowed, false);
  assert.equal((await check()).selectAccount, true);
  assert.equal((await check('one@gmail.com')).allowed, true);
  rows[1].deleted_at = null;
  assert.equal((await check()).allowed, false);
});

test('mailbox access asks for one Gmail permission and records the returned grant', () => {
  const modify = 'https://www.googleapis.com/auth/gmail.modify';
  assert.deepEqual(GMAIL_SCOPES, ['openid', 'email', modify]);
  const returned = modify + ' https://www.googleapis.com/auth/userinfo.email openid';
  assert.equal(grantedGmailScope(returned), returned);
  for (const partial of [undefined, '', 'openid email', modify + '.other', 'https://www.googleapis.com/auth/gmail.readonly']) {
    assert.throws(() => grantedGmailScope(partial), /missing mailbox/);
  }
});
