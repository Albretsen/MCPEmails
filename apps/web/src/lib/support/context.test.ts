// Run: node --test --experimental-strip-types --import ./scripts/register-ts-alias.mjs src/lib/support/context.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';

const { buildTicketContext, loadTicketContext, serviceDisplayName, toErrorCode } = await import('./context.ts');

// email_address is read on purpose: it is the customer's own, and support
// needs it to tell inboxes apart. Credentials and content never are.
const SECRET_COLUMNS = ['imap_password', 'oauth_access_token', 'oauth_refresh_token', 'imap_username', 'signature_html'];
const MARKER = "The mail server refused this mailbox's password. Reconnect this inbox to restore access. (Checked 2026-10-04T20:04:04.730Z)";

/** Records every select list and filter; answers from fixed tables. */
function fakeClient(tables: Record<string, Array<Record<string, unknown>>>) {
  const selects: Record<string, string> = {};
  return {
    selects,
    from(table: string) {
      const filters: Array<(r: Record<string, unknown>) => boolean> = [];
      const b: Record<string, unknown> = {};
      b.select = (cols: string) => {
        selects[table] = cols;
        return b;
      };
      b.eq = (c: string, v: unknown) => (filters.push((r) => r[c] === v), b);
      b.is = (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), b);
      b.in = (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), b);
      b.order = () => b;
      b.limit = () => b;
      const rows = () => (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
      b.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null });
      b.then = (resolve: (v: unknown) => unknown) => resolve({ data: rows(), error: null });
      return b;
    },
  };
}

const tables = {
  workspace_members: [
    { user_id: 'u1', workspace_id: 'w1', joined_at: '2026-01-01' },
    { user_id: 'u1', workspace_id: 'w2', joined_at: '2026-02-01' },
    { user_id: 'u2', workspace_id: 'w3', joined_at: '2026-01-01' },
  ],
  workspaces: [
    { id: 'w1', plan: 'free', deleted_at: null, created_at: '2025-12-01' },
    { id: 'w2', plan: 'solo', deleted_at: null, created_at: '2025-12-15' },
    { id: 'w3', plan: 'pro', deleted_at: null, created_at: '2025-11-01' },
  ],
  inboxes: [
    { workspace_id: 'w1', email_address: 'y@example.com', provider: 'imap', service: 'yahoo', imap_host: 'imap.mail.yahoo.com', status: 'error', last_error: 'AUTHENTICATIONFAILED\r\nInvalid credentials', deleted_at: null, imap_password: 'SECRETPW' },
    { workspace_id: 'w1', email_address: 'g@example.com', provider: 'gmail', service: null, imap_host: null, status: 'active', last_error: null, deleted_at: null, oauth_refresh_token: 'SECRETTOKEN' },
    { workspace_id: 'w1', email_address: 'm@example.com', provider: 'imap', service: 'generic', imap_host: 'imap.migadu.example', status: 'active', last_error: MARKER, deleted_at: null },
    { workspace_id: 'w1', provider: 'imap', service: 'other', imap_host: 'gone.example', status: 'active', last_error: null, deleted_at: '2026-03-01' },
    { workspace_id: 'w3', provider: 'outlook', service: null, imap_host: null, status: 'active', last_error: null, deleted_at: null },
  ],
};

test('oldest workspace by default; only that workspace, only live inboxes', async () => {
  const client = fakeClient(tables);
  const ctx = await loadTicketContext(client as never, 'u1', null);
  assert.equal(ctx.workspace_id, 'w1');
  assert.equal(ctx.plan, 'free');
  assert.deepEqual(ctx.mailboxes, [
    {
      email: 'y@example.com', provider: 'imap', service: 'yahoo', service_name: 'Yahoo Mail', host: 'imap.mail.yahoo.com',
      status: 'error', health: 'reconnect_required',
      last_error_code: 'AUTHENTICATIONFAILED Invalid credentials', last_error_text: 'AUTHENTICATIONFAILED Invalid credentials',
    },
    {
      email: 'g@example.com', provider: 'gmail', service: null, service_name: 'Gmail', host: null,
      status: 'active', health: 'ok', last_error_code: null, last_error_text: null,
    },
    {
      email: 'm@example.com', provider: 'imap', service: 'generic', service_name: 'IMAP', host: 'imap.migadu.example',
      status: 'active', health: 'reconnect_required',
      // Support keeps the timestamp; the customer sees the sentence alone.
      last_error_code: MARKER,
      last_error_text: "The mail server refused this mailbox's password. Reconnect this inbox to restore access.",
    },
  ]);
});

test('the active-workspace cookie wins only when the user is a member of it', async () => {
  assert.equal((await loadTicketContext(fakeClient(tables) as never, 'u1', 'w2')).workspace_id, 'w2');
  assert.equal((await loadTicketContext(fakeClient(tables) as never, 'u1', 'w3')).workspace_id, 'w1');
});

test('the default is the OLDEST workspace, not the first one joined (matches the dashboard page)', async () => {
  // u4 signed up (own workspace w5, joined first) and was later invited into
  // the older team workspace w4. The page shows w4; so must every API.
  const t = {
    ...tables,
    workspace_members: [
      { user_id: 'u4', workspace_id: 'w5', joined_at: '2026-03-01' },
      { user_id: 'u4', workspace_id: 'w4', joined_at: '2026-04-01' },
    ],
    workspaces: [
      { id: 'w4', plan: 'pro', deleted_at: null as string | null, created_at: '2025-10-01' },
      { id: 'w5', plan: 'free', deleted_at: null as string | null, created_at: '2026-03-01' },
    ],
  };
  assert.equal((await loadTicketContext(fakeClient(t) as never, 'u4', null)).workspace_id, 'w4');
  // A deleted workspace is never the default.
  t.workspaces[0] = { ...t.workspaces[0], deleted_at: '2026-05-01' };
  assert.equal((await loadTicketContext(fakeClient(t) as never, 'u4', null)).workspace_id, 'w5');
});

test('no membership: empty context', async () => {
  const ctx = await loadTicketContext(fakeClient(tables) as never, 'nobody', null);
  assert.deepEqual(ctx, { workspace_id: null, plan: null, mailboxes: [], from: null, provider: null, code: null });
});

test('never reads or returns credential or content columns', async () => {
  const client = fakeClient(tables);
  const ctx = await loadTicketContext(client as never, 'u1', null);
  const serialized = JSON.stringify(ctx);
  assert.equal(serialized.includes('SECRET'), false);
  for (const col of SECRET_COLUMNS) {
    assert.equal(client.selects.inboxes.includes(col), false, col);
  }
  assert.equal(client.selects.inboxes, 'email_address, provider, service, imap_host, status, last_error');
});

test('buildTicketContext carries from/provider/code and caps mailboxes at 20', () => {
  const inboxes = Array.from({ length: 25 }, () => ({ provider: 'imap', service: null, imap_host: 'h', status: 'active', last_error: null }));
  const ctx = buildTicketContext({ workspaceId: 'w', plan: 'free', inboxes }, { from: 'help', provider: 'yahoo', code: 'x' });
  assert.equal(ctx.mailboxes.length, 20);
  assert.equal(ctx.from, 'help');
  assert.equal(ctx.provider, 'yahoo');
  assert.equal(ctx.code, 'x');
});

test('toErrorCode: one line, capped', () => {
  assert.equal(toErrorCode(null), null);
  assert.equal(toErrorCode('  '), null);
  assert.equal(toErrorCode('a\nb'), 'a b');
  assert.equal(toErrorCode('x'.repeat(500))!.length, 200);
  // Over the cap, the cut lands on a word boundary.
  const words = toErrorCode('word '.repeat(60))!;
  assert.equal(words.endsWith('word…'), true);
  assert.equal(words.length <= 200, true);
});

test('serviceDisplayName: catalogue names, generic reads IMAP', () => {
  assert.equal(serviceDisplayName('gmail', null), 'Gmail');
  assert.equal(serviceDisplayName('outlook', null), 'Outlook');
  assert.equal(serviceDisplayName('fastmail', null), 'Fastmail');
  assert.equal(serviceDisplayName('imap', 'yahoo'), 'Yahoo Mail');
  assert.equal(serviceDisplayName('imap', 'generic'), 'IMAP');
  assert.equal(serviceDisplayName('generic', null), 'IMAP');
  assert.equal(serviceDisplayName('imap', 'no-such-service'), 'IMAP');
});
