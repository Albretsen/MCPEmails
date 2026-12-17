// ---------------------------------------------------------------------------
// POST /api/inboxes/[id]/check and DELETE /api/inboxes/[id]: role gate and
// which Supabase client touches what.
//
// Migration 20261016160200 took every write on public.inboxes away from the
// `authenticated` role and hid the three encrypted credential columns from it.
// Both routes used to read those columns, and the check route also wrote the
// inbox status, through the USER-scoped client, and the check route ran for a
// viewer. These tests pin the new shape:
//
//   - the user-scoped client only ever SELECTs non-secret columns of inboxes,
//     and never writes inboxes;
//   - a viewer gets 403 insufficient_role before any credential is read,
//     decrypted or dialled;
//   - an operator (owner/admin/member) still gets the full check / disconnect,
//     with the credential read and the status write on the service-role
//     client, scoped to the authorized id AND workspace.
//
// Only I/O is stubbed. Every Supabase call lands in one ordered log.
//
// Run: node --test --experimental-strip-types --experimental-test-module-mocks \
//        --import ./scripts/register-ts-alias.mjs \
//        app/api/inboxes/inbox-routes.roles.test.ts
// (Outside [id]/ because node --test reads its arguments as globs, and `[id]`
// is a character class.)
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { mock, beforeEach } from 'node:test';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

const USER = { id: '00000000-0000-4000-8000-0000000000a1', email: 'op@example.test' };
const WS = '11111111-1111-4111-8111-111111111111';
const INBOX = '22222222-2222-4222-8222-222222222222';
const SECRET_COLUMNS = ['imap_password', 'oauth_access_token', 'oauth_refresh_token'];

interface Call {
  client: 'user' | 'service';
  table: string;
  op: 'select' | 'update' | 'insert' | 'upsert' | 'delete';
  columns: string | null;
  filters: Array<[string, string, unknown]>;
  payload: unknown;
}

interface World {
  role: string | null;
  /** The row as the service role sees it (secrets included). */
  row: Record<string, unknown> | null;
  /** Whether the user's RLS SELECT returns the row. */
  visible: boolean;
  calls: Call[];
  imapLogins: Array<{ host: string; appPassword: string }>;
  fetches: string[];
  /** What the stubbed Gmail probe answers. */
  gmailOk: boolean;
  uploads: Array<{ key: string; contentType: string }>;
  /** workspaces.chat_send_confirm_enabled: the internal rollout gate for 'chat'. */
  chatRollout: boolean;
  /** Callbacks scheduled with next/server after(). */
  afters: Array<() => unknown>;
  /** Every rpc() call, and what the next one answers. */
  rpcs: Array<{ client: 'user' | 'service'; name: string; args: Record<string, unknown> }>;
  rpcAnswer: { data: unknown; error: { message: string } | null };
}

let world: World;

function appPasswordRow(): Record<string, unknown> {
  return {
    id: INBOX,
    workspace_id: WS,
    provider: 'imap',
    email_address: 'box@example.test',
    imap_host: 'imap.example.test',
    imap_port: 993,
    smtp_host: 'smtp.example.test',
    smtp_port: 465,
    imap_username: null,
    imap_password: 'enc:app-password',
    oauth_access_token: null,
    oauth_refresh_token: null,
    status: 'error',
    last_error: 'old',
    deleted_at: null,
    send_review_mode: 'dashboard',
    send_approval_required: true,
  };
}

function gmailRow(): Record<string, unknown> {
  return {
    ...appPasswordRow(),
    provider: 'gmail',
    imap_host: null,
    smtp_host: null,
    imap_password: null,
    oauth_access_token: 'enc:access',
    oauth_refresh_token: 'enc:refresh',
  };
}

/**
 * The caller's own personal mailbox. Members manage only these
 * (canManageMailbox): a company mailbox is owner/admin only.
 */
function mine(row: Record<string, unknown> = appPasswordRow()): Record<string, unknown> {
  return { ...row, visibility: 'private', owner_user_id: USER.id };
}

function reset(overrides: Partial<World> = {}): void {
  world = {
    role: 'member',
    row: appPasswordRow(),
    visible: true,
    calls: [],
    imapLogins: [],
    fetches: [],
    gmailOk: true,
    uploads: [],
    chatRollout: false,
    afters: [],
    rpcs: [],
    rpcAnswer: { data: null, error: null },
    ...overrides,
  };
}

function pick(row: Record<string, unknown>, columns: string | null): Record<string, unknown> {
  if (!columns || columns.trim() === '*') return { ...row };
  const out: Record<string, unknown> = {};
  for (const c of columns.split(',').map((s) => s.trim())) out[c] = row[c];
  return out;
}

function resolve(call: Call): { data: unknown; error: unknown } {
  if (call.table === 'workspace_members' && call.op === 'select') {
    return world.role ? { data: { role: world.role }, error: null } : { data: null, error: null };
  }
  if (call.table === 'inboxes' && call.op === 'select') {
    if (!world.row) return { data: null, error: { message: 'not found' } };
    if (call.client === 'user') {
      // The column grant from 20261016160200: authenticated cannot read these.
      const cols = (call.columns ?? '*').split(',').map((s) => s.trim());
      if (cols.includes('*') || cols.some((c) => SECRET_COLUMNS.includes(c))) {
        return { data: null, error: { code: '42501', message: 'permission denied for table inboxes' } };
      }
      if (!world.visible) return { data: null, error: { message: 'no rows' } };
    }
    return { data: pick(world.row, call.columns), error: null };
  }
  if (call.table === 'inboxes' && call.client === 'user') {
    // authenticated has no INSERT/UPDATE/DELETE on inboxes any more.
    return { data: null, error: { code: '42501', message: 'permission denied for table inboxes' } };
  }
  if (call.table === 'inboxes' && call.op === 'update' && world.row) {
    return { data: { ...world.row, ...(call.payload as Record<string, unknown>) }, error: null };
  }
  if (call.table === 'workspaces' && call.op === 'update') return { data: [], error: null };
  if (call.table === 'workspaces' && call.op === 'select') {
    return { data: { chat_send_confirm_enabled: world.chatRollout }, error: null };
  }
  return { data: null, error: null };
}

function client(kind: 'user' | 'service') {
  return {
    from(table: string) {
      const call: Call = { client: kind, table, op: 'select', columns: null, filters: [], payload: null };
      let logged = false;
      const run = () => {
        if (!logged) {
          world.calls.push(call);
          logged = true;
        }
        return resolve(call);
      };
      const builder: Record<string, unknown> = {};
      builder.select = (columns?: string) => {
        if (call.op === 'select') call.columns = columns ?? '*';
        return builder;
      };
      for (const op of ['update', 'insert', 'upsert', 'delete'] as const) {
        builder[op] = (payload?: unknown) => {
          call.op = op;
          call.payload = payload ?? null;
          return builder;
        };
      }
      for (const f of ['eq', 'is', 'in', 'neq', 'order', 'range', 'limit']) {
        builder[f] = (col: string, val: unknown) => {
          call.filters.push([f, col, val]);
          return builder;
        };
      }
      builder.single = async () => run();
      builder.maybeSingle = async () => run();
      builder.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
        Promise.resolve().then(run).then(ok, ko);
      return builder;
    },
    auth: {
      getUser: async () => ({ data: { user: USER }, error: null }),
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      world.rpcs.push({ client: kind, name, args });
      return world.rpcAnswer;
    },
    storage: {
      from: () => ({
        upload: async (key: string, _bytes: Uint8Array, opts: { contentType: string }) => {
          world.uploads.push({ key, contentType: opts.contentType });
          return { error: null };
        },
        getPublicUrl: (key: string) => ({ data: { publicUrl: `https://storage.test/${key}` } }),
      }),
    },
  };
}

nodeMock.module('@/lib/supabase/server', { namedExports: { createClient: async () => client('user') } });
nodeMock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => client('service') } });
nodeMock.module('next/server', {
  namedExports: {
    NextRequest: Request,
    NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
    // The DELETE route schedules the Business mailbox add-on sync after the
    // response; outside a request there is no "after", so run nothing.
    after: (fn: () => unknown) => {
      world.afters.push(fn);
    },
  },
});
// The Business mailbox add-on (and seat) sync, recorded rather than run.
const syncCalls: string[] = [];
let syncFails = false;
nodeMock.module('@/lib/stripe/mailbox-addon', {
  namedExports: {
    syncMailboxAddonForWorkspace: async (workspaceId: string) => {
      syncCalls.push(workspaceId);
      if (syncFails) throw new Error('stripe down');
      return { ok: true };
    },
  },
});
// The Business per-person private cap: no cap unless a test sets one.
let privateLimit: { atLimit: boolean; currentCount: number; maxPrivateInboxes: number | null } = {
  atLimit: false, currentCount: 0, maxPrivateInboxes: null,
};
const privateLimitCalls: Array<{ workspaceId: string; userId: string }> = [];
nodeMock.module('@/lib/plans/check-private-inbox-limit', {
  namedExports: {
    checkPrivateInboxLimit: async (args: { workspaceId: string; userId: string }) => {
      privateLimitCalls.push({ workspaceId: args.workspaceId, userId: args.userId });
      return privateLimit;
    },
  },
});
nodeMock.module('@/lib/crypto', {
  namedExports: { decryptToken: (v: string) => `plain(${v})`, encryptToken: (v: string) => `enc:${v}` },
});

class StubError extends Error {
  code?: string;
}
nodeMock.module('@/lib/email/imap', {
  namedExports: {
    openImapSession: async (opts: { host: string; appPassword: string }) => {
      world.imapLogins.push({ host: opts.host, appPassword: opts.appPassword });
      return { logout: async () => {} };
    },
    McpEmailsError: StubError,
    ImapAuthError: class extends StubError {},
  },
});
nodeMock.module('@/lib/email/host-guard', {
  namedExports: { guardMailHost: async () => ({ ok: true, address: '192.0.2.10' }) },
});
nodeMock.module('@/lib/email-providers/gmail', {
  namedExports: {
    withFreshGmailToken: async () => 'token',
    verifyGmailAccess: async () => world.gmailOk,
    InboxAuthError: class extends StubError {},
  },
});
nodeMock.module('@/lib/email-providers/outlook', {
  namedExports: { checkOutlookMailbox: async () => 'ok', OutlookAuthError: class extends StubError {} },
});
nodeMock.module('@/lib/email-providers/outlook-oauth', {
  namedExports: { OUTLOOK_NO_MAILBOX_REASON: 'no mailbox' },
});
nodeMock.module('@/lib/email/validate-smtp', {
  namedExports: { validateSmtpCredential: async () => ({ ok: true }) },
});
nodeMock.module('@/lib/email/mail-relay', {
  namedExports: {
    mailRelayConfigFromEnv: () => null,
    MailRelayTargetRefusedError: class extends StubError {},
    MailRelayUnavailableError: class extends StubError {},
    openMailRelayTunnel: async () => {
      throw new Error('not used');
    },
  },
});
nodeMock.module('@/lib/email/relay-fallback', {
  namedExports: {
    describeDirectFailure: () => null,
    learnRelayHost: async () => {},
    RELAYED_TRANSPORTS: { smtp: { port: 465, security: 'tls' } },
    recordRelayUse: async () => {},
    refreshLearnedRelayHosts: async () => {},
    relayRouteForHost: () => false,
    shouldTryRelayAfter: () => false,
  },
});
nodeMock.module('@/lib/rate-limit', { namedExports: { checkRateLimit: async () => false } });
nodeMock.module('@/lib/analytics/product-funnel', {
  namedExports: { recordProductFunnelEvent: async () => {} },
});

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  world.fetches.push(String(input));
  return new Response(null, { status: 200 });
}) as typeof fetch;
test.after(() => {
  globalThis.fetch = realFetch;
});

const checkRoute = await import('./[id]/check/route.ts');
const inboxRoute = await import('./[id]/route.ts');
const imageRoute = await import('./[id]/signature/image/route.ts');
const { sniffImageType } = await import('@/lib/inboxes/image-sniff');

const params = { params: Promise.resolve({ id: INBOX }) };
const post = () =>
  checkRoute.POST(new Request(`https://mcpemails.test/api/inboxes/${INBOX}/check`, { method: 'POST' }) as never, params);
const del = () =>
  inboxRoute.DELETE(new Request(`https://mcpemails.test/api/inboxes/${INBOX}`, { method: 'DELETE' }) as never, params);

const inboxCalls = (kind: 'user' | 'service') =>
  world.calls.filter((c) => c.client === kind && c.table === 'inboxes');

/** The invariant both routes must keep under the new grants. */
function assertUserClientNeverTouchesSecretsOrWrites(): void {
  for (const c of inboxCalls('user')) {
    assert.equal(c.op, 'select', `user client must not ${c.op} inboxes`);
    const cols = (c.columns ?? '*').split(',').map((s) => s.trim());
    assert.ok(!cols.includes('*'), `user client must not select * from inboxes (${c.columns})`);
    for (const secret of SECRET_COLUMNS) {
      assert.ok(!cols.includes(secret), `user client must not select ${secret}`);
    }
  }
}

function assertScopedToAuthorizedInbox(c: Call): void {
  assert.ok(c.filters.some(([f, col, v]) => f === 'eq' && col === 'id' && v === INBOX), 'scoped to the inbox id');
  assert.ok(c.filters.some(([f, col, v]) => f === 'eq' && col === 'workspace_id' && v === WS), 'scoped to its workspace');
}

beforeEach(() => reset());

// ── POST /api/inboxes/[id]/check ───────────────────────────────────────────

test('check: a viewer gets 403 insufficient_role and nothing is read, decrypted or dialled', async () => {
  reset({ role: 'viewer' });
  const res = await post();
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.error_code, 'insufficient_role');
  assert.equal(inboxCalls('service').length, 0, 'no service-role read of the credentials');
  assert.equal(world.imapLogins.length, 0, 'no login attempt');
  assertUserClientNeverTouchesSecretsOrWrites();
});

test('check: a caller with no membership row is refused like a viewer', async () => {
  reset({ role: null });
  const res = await post();
  assert.equal(res.status, 403);
  assert.equal(world.imapLogins.length, 0);
});

test('check: an inbox the caller cannot see is 404 before any role or credential lookup', async () => {
  reset({ visible: false });
  const res = await post();
  assert.equal(res.status, 404);
  assert.equal(inboxCalls('service').length, 0);
  assert.equal(world.calls.filter((c) => c.table === 'workspace_members').length, 0);
});

for (const role of ['owner', 'admin', 'member']) {
  test(`check: ${role} still runs the check; credentials and status write go through the service role`, async () => {
    reset({ role });
    const res = await post();
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.status, 'active');

    assert.deepEqual(world.imapLogins, [{ host: 'imap.example.test', appPassword: 'plain(enc:app-password)' }]);

    const serviceRead = inboxCalls('service').find((c) => c.op === 'select');
    assert.ok(serviceRead, 'the full row is read with the service role');
    assertScopedToAuthorizedInbox(serviceRead);

    const write = inboxCalls('service').find((c) => c.op === 'update');
    assert.ok(write, 'the status write uses the service role');
    assertScopedToAuthorizedInbox(write);
    assert.equal((write.payload as Record<string, unknown>).status, 'active');

    assertUserClientNeverTouchesSecretsOrWrites();
  });
}

test('check: a rejected sign-in is persisted as error through the service role', async () => {
  reset({ role: 'member', row: gmailRow(), gmailOk: false });
  const res = await post();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.status, 'error');
  const write = inboxCalls('service').find((c) => c.op === 'update');
  assert.ok(write, 'the error status is written with the service role');
  assertScopedToAuthorizedInbox(write);
  assert.equal((write.payload as Record<string, unknown>).status, 'error');
  assertUserClientNeverTouchesSecretsOrWrites();
});

// ── DELETE /api/inboxes/[id] ───────────────────────────────────────────────

test('disconnect: a viewer gets 403 and no token is read or revoked', async () => {
  reset({ role: 'viewer', row: gmailRow() });
  const res = await del();
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error_code, 'insufficient_role');
  assert.equal(inboxCalls('service').length, 0);
  assert.equal(world.fetches.length, 0);
  assertUserClientNeverTouchesSecretsOrWrites();
});

test('disconnect: a member disconnecting their own Gmail still revokes the grant, tokens read by the service role', async () => {
  reset({ role: 'member', row: mine(gmailRow()) });
  const res = await del();
  assert.equal(res.status, 200);

  const tokenRead = inboxCalls('service').find((c) => c.op === 'select');
  assert.ok(tokenRead, 'tokens are read with the service role');
  assertScopedToAuthorizedInbox(tokenRead);
  assert.ok(tokenRead.columns?.includes('oauth_refresh_token'));

  assert.equal(world.fetches.length, 1);
  assert.ok(
    world.fetches[0].startsWith('https://oauth2.googleapis.com/revoke?token=') &&
      world.fetches[0].includes(encodeURIComponent('plain(enc:refresh)')),
    'the refresh token is the one revoked',
  );

  const write = inboxCalls('service').find((c) => c.op === 'update');
  assert.ok(write);
  assertScopedToAuthorizedInbox(write);
  const payload = write.payload as Record<string, unknown>;
  assert.equal(payload.status, 'revoked');
  assert.equal(payload.imap_password, null);
  assert.equal(payload.oauth_refresh_token, null);

  assertUserClientNeverTouchesSecretsOrWrites();
});

test('disconnect: an app-password inbox has nothing to revoke and reads no tokens', async () => {
  reset({ role: 'owner' });
  const res = await del();
  assert.equal(res.status, 200);
  assert.equal(inboxCalls('service').filter((c) => c.op === 'select').length, 0);
  assert.equal(world.fetches.length, 0);
  assert.ok(inboxCalls('service').some((c) => c.op === 'update'));
  assertUserClientNeverTouchesSecretsOrWrites();
});

// ── PATCH /api/inboxes/[id]: the review gate is touched only by a CHANGE ────
//
// The signature form used to send send_review_mode / send_approval_required
// with every save, and PATCH treated their mere presence as touching the
// owner/admin-only review gate, so a member could not save a signature.

const patch = (body: unknown) =>
  inboxRoute.PATCH(
    new Request(`https://mcpemails.test/api/inboxes/${INBOX}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }) as never,
    params,
  );

const SIGNATURE = { signature_text: 'Regards', signature_enabled: true, signature_reply_mode: 'always' };

test('PATCH: a member saves a signature that restates the stored review mode', async () => {
  reset({ role: 'member', row: mine() });
  const res = await patch({ ...SIGNATURE, send_review_mode: 'dashboard', send_approval_required: true });
  assert.equal(res.status, 200);
  const write = inboxCalls('service').find((c) => c.op === 'update');
  assert.ok(write);
  assertScopedToAuthorizedInbox(write);
  const payload = write.payload as Record<string, unknown>;
  assert.equal(payload.signature_text, 'Regards');
  assert.ok(!('send_review_mode' in payload), 'an unchanged review mode is not written');
  assert.ok(!('send_approval_required' in payload));
  assertUserClientNeverTouchesSecretsOrWrites();
});

test('PATCH: a member saves a signature without review fields', async () => {
  reset({ role: 'member', row: mine() });
  const res = await patch(SIGNATURE);
  assert.equal(res.status, 200);
});

test('PATCH: a member who CHANGES the review mode is refused, and nothing is written', async () => {
  reset({ role: 'member' });
  const res = await patch({ ...SIGNATURE, send_review_mode: 'off', send_approval_required: false });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error_code, 'insufficient_role');
  assert.equal(inboxCalls('service').filter((c) => c.op === 'update').length, 0);
});

test('PATCH: a member flipping only the legacy boolean is refused', async () => {
  reset({ role: 'member' });
  const res = await patch({ send_approval_required: false });
  assert.equal(res.status, 403);
});

test('PATCH: a legacy row (no mode) restated through its boolean is not a change', async () => {
  reset({ role: 'member', row: mine({ ...appPasswordRow(), send_review_mode: null, send_approval_required: true }) });
  const res = await patch({ ...SIGNATURE, send_review_mode: 'dashboard', send_approval_required: true });
  assert.equal(res.status, 200);
});

for (const role of ['owner', 'admin']) {
  test(`PATCH: ${role} changes the review mode`, async () => {
    reset({ role });
    const res = await patch({ send_review_mode: 'off', send_approval_required: false });
    assert.equal(res.status, 200);
    const payload = inboxCalls('service').find((c) => c.op === 'update')!.payload as Record<string, unknown>;
    assert.equal(payload.send_review_mode, 'off');
    assert.equal(payload.send_approval_required, false);
  });
}

test('PATCH: chat mode is stored without holding sends, whatever the client says', async () => {
  reset({ role: 'owner', chatRollout: true });
  const res = await patch({ send_review_mode: 'chat', send_approval_required: true });
  assert.equal(res.status, 200);
  const payload = inboxCalls('service').find((c) => c.op === 'update')!.payload as Record<string, unknown>;
  assert.equal(payload.send_review_mode, 'chat');
  assert.equal(payload.send_approval_required, false);
});

test('PATCH: chat mode is refused for a workspace outside the internal rollout', async () => {
  reset({ role: 'owner', chatRollout: false });
  const res = await patch({ send_review_mode: 'chat' });
  assert.equal(res.status, 400);
  assert.ok(noReviewWrite(), 'no update was written');
});

test('PATCH: an unchanged chat mode never blocks a signature save, even outside the rollout', async () => {
  reset({ role: 'owner', chatRollout: false, row: { ...appPasswordRow(), send_review_mode: 'chat', send_approval_required: false } });
  const res = await patch({ ...SIGNATURE, send_review_mode: 'chat', send_approval_required: false });
  assert.equal(res.status, 200);
});

test('verify PATCH: a member sending chat over stored dashboard is refused', async () => {
  reset({ role: 'member', chatRollout: true, row: { ...appPasswordRow(), send_review_mode: 'dashboard', send_approval_required: true } });
  const res = await patch({ send_review_mode: 'chat' });
  assert.equal(res.status, 403);
  assert.ok(noReviewWrite());
});

test('PATCH: a viewer is refused even a signature-only save', async () => {
  reset({ role: 'viewer' });
  const res = await patch(SIGNATURE);
  assert.equal(res.status, 403);
  assert.equal(inboxCalls('service').filter((c) => c.op === 'update').length, 0);
});

// ── POST /api/inboxes/[id]/signature/image ─────────────────────────────────

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const GIF = new TextEncoder().encode('GIF89a......');
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
const HTML = new TextEncoder().encode('<!doctype html><script>alert(1)</script>');

const upload = (bytes: Uint8Array, type: string, name = 'logo.png') => {
  const form = new FormData();
  form.append('file', new File([bytes as Uint8Array<ArrayBuffer>], name, { type }));
  return imageRoute.POST(
    new Request(`https://mcpemails.test/api/inboxes/${INBOX}/signature/image`, { method: 'POST', body: form }) as never,
    params,
  );
};

test('image: sniffImageType recognises the four raster formats by their bytes and nothing else', () => {
  assert.deepEqual(sniffImageType(PNG), { contentType: 'image/png', ext: 'png' });
  assert.deepEqual(sniffImageType(JPEG), { contentType: 'image/jpeg', ext: 'jpg' });
  assert.deepEqual(sniffImageType(GIF), { contentType: 'image/gif', ext: 'gif' });
  assert.deepEqual(sniffImageType(WEBP), { contentType: 'image/webp', ext: 'webp' });
  assert.equal(sniffImageType(SVG), null);
  assert.equal(sniffImageType(HTML), null);
  assert.equal(sniffImageType(new Uint8Array([])), null);
  assert.equal(sniffImageType(new Uint8Array([0x89, 0x50])), null, 'a truncated header is not a PNG');
});

test('image: a viewer gets 403 and nothing is uploaded', async () => {
  reset({ role: 'viewer' });
  const res = await upload(PNG, 'image/png');
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error_code, 'insufficient_role');
  assert.equal(world.uploads.length, 0);
});

for (const role of ['owner', 'admin', 'member']) {
  test(`image: ${role} uploads a PNG; stored with the sniffed type, under the authorized workspace`, async () => {
    // Owner/admin on a company mailbox; a member on their own personal one.
    reset({ role, row: role === 'member' ? mine() : appPasswordRow() });
    const res = await upload(PNG, 'image/png');
    assert.equal(res.status, 201);
    assert.equal(world.uploads.length, 1);
    assert.equal(world.uploads[0].contentType, 'image/png');
    assert.ok(world.uploads[0].key.startsWith(`${WS}/${INBOX}/`) && world.uploads[0].key.endsWith('.png'));
  });
}

test('image: an SVG or HTML file declared as image/png is refused', async () => {
  for (const bytes of [SVG, HTML]) {
    reset({ role: 'member', row: mine() });
    const res = await upload(bytes, 'image/png');
    assert.equal(res.status, 400);
    assert.equal(world.uploads.length, 0);
  }
});

test('image: a real JPEG declared as image/png is stored as what it is', async () => {
  reset({ role: 'member', row: mine() });
  const res = await upload(JPEG, 'image/png');
  assert.equal(res.status, 201);
  assert.equal(world.uploads[0].contentType, 'image/jpeg');
  assert.ok(world.uploads[0].key.endsWith('.jpg'));
});

// ── Verifier: the "unchanged" comparison cannot be turned into a change ─────
// A member must never be able to weaken (or alter) the review gate, whatever
// the body's types or the stored row's legacy / inconsistent shape.

const noReviewWrite = () =>
  inboxCalls('service').filter((c) => c.op === 'update').length === 0;

for (const [label, body] of [
  ['string "false" for the boolean', { send_approval_required: 'false' }],
  ['number 0 for the boolean', { send_approval_required: 0 }],
  ['null for the boolean', { send_approval_required: null }],
  ['null mode', { send_review_mode: null }],
  ['unknown mode', { send_review_mode: 'OFF' }],
  ['mode as array', { send_review_mode: ['off'] }],
] as const) {
  test(`verify PATCH: a member sending ${label} is rejected and nothing is written`, async () => {
    reset({ role: 'member' });
    const res = await patch({ ...SIGNATURE, ...body });
    assert.ok(res.status === 400 || res.status === 403, `got ${res.status}`);
    assert.ok(noReviewWrite(), 'no update was written');
  });
}

test('verify PATCH: a member sending only send_review_mode=off (stored dashboard) is refused', async () => {
  reset({ role: 'member', row: { ...appPasswordRow(), send_review_mode: 'dashboard', send_approval_required: true } });
  const res = await patch({ send_review_mode: 'off' });
  assert.equal(res.status, 403);
  assert.ok(noReviewWrite());
});

test('verify PATCH: a member sending inline over stored dashboard is refused', async () => {
  reset({ role: 'member', row: { ...appPasswordRow(), send_review_mode: 'dashboard', send_approval_required: true } });
  const res = await patch({ ...SIGNATURE, send_review_mode: 'inline', send_approval_required: true });
  assert.equal(res.status, 403);
  assert.ok(noReviewWrite());
});

test('verify PATCH: an inconsistent stored row (mode off, boolean true) cannot be "restated" by a member', async () => {
  reset({ role: 'member', row: { ...appPasswordRow(), send_review_mode: 'off', send_approval_required: true } });
  const res = await patch({ ...SIGNATURE, send_review_mode: 'off', send_approval_required: false });
  assert.equal(res.status, 403, 'the derived boolean differs from the stored one, so it is a change');
  assert.ok(noReviewWrite());
});

test('verify PATCH: an inconsistent stored row (mode dashboard, boolean false) cannot be "restated" by a member', async () => {
  reset({ role: 'member', row: { ...appPasswordRow(), send_review_mode: 'dashboard', send_approval_required: false } });
  const res = await patch({ ...SIGNATURE, send_review_mode: 'dashboard', send_approval_required: true });
  assert.equal(res.status, 403);
  assert.ok(noReviewWrite());
});

test('verify PATCH: legacy row (mode null, boolean false): member restating off is a no-op, turning review on is refused', async () => {
  reset({ role: 'member', row: mine({ ...appPasswordRow(), send_review_mode: null, send_approval_required: false }) });
  const ok = await patch({ ...SIGNATURE, send_review_mode: 'off', send_approval_required: false });
  assert.equal(ok.status, 200);
  const payload = inboxCalls('service').find((c) => c.op === 'update')!.payload as Record<string, unknown>;
  assert.ok(!('send_review_mode' in payload) && !('send_approval_required' in payload));

  reset({ role: 'member', row: mine({ ...appPasswordRow(), send_review_mode: null, send_approval_required: false }) });
  const refused = await patch({ ...SIGNATURE, send_review_mode: 'dashboard' });
  assert.equal(refused.status, 403);
  assert.ok(noReviewWrite());
});

for (const role of ['owner', 'admin']) {
  test(`verify PATCH: ${role} can still change the mode on an inconsistent legacy row and both columns are written`, async () => {
    reset({ role, row: { ...appPasswordRow(), send_review_mode: null, send_approval_required: true } });
    const res = await patch({ send_review_mode: 'inline' });
    assert.equal(res.status, 200);
    const payload = inboxCalls('service').find((c) => c.op === 'update')!.payload as Record<string, unknown>;
    assert.equal(payload.send_review_mode, 'inline');
    assert.equal(payload.send_approval_required, true);
  });
}

// ── Business privacy model (migration 20261111190000) ─────────────────────
// `visible: false` is what the inboxes RLS policy now does for someone else's
// private inbox: the user-session read finds no row.

const OTHER = '00000000-0000-4000-8000-0000000000b2';
const updates = () => world.calls.filter((c) => c.table === 'inboxes' && c.op === 'update');

test("privacy: someone else's private inbox is 404 for check, settings PATCH and image upload, with nothing read or written", async () => {
  for (const role of ['member', 'admin', 'owner']) {
    reset({ role, visible: false });
    assert.equal((await post()).status, 404, `check as ${role}`);
    assert.equal((await patch(SIGNATURE)).status, 404, `PATCH as ${role}`);
    assert.equal((await upload(PNG, 'image/png')).status, 404, `image as ${role}`);
    assert.equal(inboxCalls('service').length, 0, 'no service-role read of the row');
    assert.equal(world.imapLogins.length, 0);
    assert.equal(world.uploads.length, 0);
    assert.equal(updates().length, 0);
  }
});

test("privacy: a member cannot disconnect someone else's private inbox (404, nothing revoked)", async () => {
  reset({ role: 'member', visible: false });
  const res = await del();
  assert.equal(res.status, 404);
  assert.equal(updates().length, 0);
  assert.deepEqual(world.fetches, []);
});

test("privacy: owner and admin cannot disconnect someone else's private inbox either (404, nothing revoked)", async () => {
  for (const role of ['owner', 'admin']) {
    reset({ role, visible: false, row: { ...gmailRow(), visibility: 'private', owner_user_id: OTHER } });
    const res = await del();
    assert.equal(res.status, 404, role);
    assert.equal(updates().length, 0);
    assert.deepEqual(world.fetches, []);
  }
});

test('privacy: owner and admin can disconnect a company mailbox shared with chosen people they are not one of', async () => {
  for (const role of ['owner', 'admin']) {
    reset({ role, visible: false, row: { ...gmailRow(), visibility: 'company', owner_user_id: OTHER } });
    const res = await del();
    assert.equal(res.status, 200, role);
    const [update] = updates();
    assert.ok(update, 'the soft delete ran');
    assert.equal(update.client, 'service');
    assertScopedToAuthorizedInbox(update);
    assert.equal((update.payload as Record<string, unknown>).status, 'revoked');
  }
  reset({ role: 'member', visible: false, row: { ...gmailRow(), visibility: 'company', owner_user_id: OTHER } });
  assert.equal((await del()).status, 404, 'a member it is hidden from gets 404');
  assert.equal(updates().length, 0);
});

// ── Company mailboxes: disconnect and settings are owner/admin only ───────
// Per-mailbox access (20261201220000) gives a member "can read" or "can
// send" on a company mailbox. Neither lets them disconnect it for everyone
// or change its settings (decided 2026-12-01, canManageMailbox).

const companyRow = (owner = USER.id) => ({ ...gmailRow(), visibility: 'company', owner_user_id: owner });

test('company mailbox: a member (even the one who connected it) cannot disconnect it; nothing read, revoked or written', async () => {
  for (const owner of [USER.id, OTHER]) {
    reset({ role: 'member', row: companyRow(owner) });
    const res = await del();
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.error_code, 'insufficient_role');
    assert.match(body.error, /owners and admins/);
    assert.equal(inboxCalls('service').length, 0, 'no token read');
    assert.deepEqual(world.fetches, [], 'no grant revoked');
    assert.equal(updates().length, 0);
  }
});

test('company mailbox: a member cannot change its signature, sender name or editor setting, or upload an image', async () => {
  for (const body of [SIGNATURE, { display_name: 'Support' }, { draft_editor_hidden: true }]) {
    reset({ role: 'member', row: companyRow() });
    const res = await patch(body);
    assert.equal(res.status, 403, JSON.stringify(body));
    assert.equal((await res.json()).error_code, 'insufficient_role');
    assert.equal(updates().length, 0);
  }
  reset({ role: 'member', row: { ...appPasswordRow(), visibility: 'company', owner_user_id: OTHER } });
  assert.equal((await upload(PNG, 'image/png')).status, 403);
  assert.equal(world.uploads.length, 0);
});

test('company mailbox: owner and admin disconnect it and change its settings', async () => {
  for (const role of ['owner', 'admin']) {
    reset({ role, row: companyRow(OTHER) });
    assert.equal((await patch(SIGNATURE)).status, 200, `PATCH as ${role}`);
    reset({ role, row: companyRow(OTHER) });
    assert.equal((await del()).status, 200, `DELETE as ${role}`);
    assert.equal(updates()[0]?.client, 'service');
  }
});

test("personal mailbox: only the person who connected it; an admin who can somehow see another's is refused", async () => {
  reset({ role: 'member', row: mine() });
  assert.equal((await patch(SIGNATURE)).status, 200);
  reset({ role: 'member', row: mine() });
  assert.equal((await del()).status, 200);
  for (const role of ['owner', 'admin']) {
    reset({ role, row: { ...appPasswordRow(), visibility: 'private', owner_user_id: OTHER } });
    const res = await del();
    assert.equal(res.status, 403, role);
    assert.match((await res.json()).error, /personal mailbox/);
    assert.equal(updates().length, 0);
    reset({ role, row: { ...appPasswordRow(), visibility: 'private', owner_user_id: OTHER } });
    assert.equal((await patch(SIGNATURE)).status, 403, role);
  }
});

// ── PATCH /api/inboxes/[id]/visibility ────────────────────────────────────

const visibilityRoute = await import('./[id]/visibility/route.ts');

const setVisibility = (body: unknown, headers: Record<string, string> = {}) =>
  visibilityRoute.PATCH(
    new Request(`https://mcpemails.test/api/inboxes/${INBOX}/visibility`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: 'https://mcpemails.test', host: 'mcpemails.test', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }) as never,
    params,
  );

function ownedRow(owner: string, visibility: 'private' | 'company'): Record<string, unknown> {
  return { ...appPasswordRow(), owner_user_id: owner, visibility };
}

test('visibility: GET and PATCH are the only exported methods (any other is 405 from Next.js)', () => {
  assert.deepEqual(Object.keys(visibilityRoute).filter((k) => /^[A-Z]+$/.test(k)).sort(), ['GET', 'PATCH']);
});

test('visibility: the inbox owner hands a personal mailbox to the company, as a member', async () => {
  reset({ role: 'member', row: ownedRow(USER.id, 'private') });
  const res = await setVisibility({ visibility: 'company' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { visibility: 'company' });
  const [update] = updates();
  assert.equal(update.client, 'service');
  assert.equal((update.payload as Record<string, unknown>).visibility, 'company');
  assertScopedToAuthorizedInbox(update);
  assert.ok(update.filters.some(([f, col, v]) => f === 'eq' && col === 'owner_user_id' && v === USER.id), 'pinned to the owner');

  // Back to personal is for owner and admins only (MCPE-4), even for the
  // member who connected it.
  reset({ role: 'member', row: ownedRow(USER.id, 'company') });
  const refused = await setVisibility({ visibility: 'private' });
  assert.equal(refused.status, 403);
  assert.deepEqual(await refused.json(), {
    error: 'Only owners and admins can make a company mailbox personal.',
    error_code: 'not_admin',
  });
  assert.equal(updates().length, 0);
  assert.equal(world.rpcs.length, 0);
});

test('visibility: owner and admin make a company mailbox personal for a chosen member', async () => {
  for (const role of ['owner', 'admin']) {
    reset({ role, row: ownedRow(OTHER, 'company'), rpcAnswer: { data: { from_owner: OTHER, to_owner: OTHER }, error: null } });
    const res = await setVisibility({ visibility: 'private', owner_user_id: OTHER });
    assert.equal(res.status, 200, role);
    assert.deepEqual(await res.json(), { visibility: 'private', owner_user_id: OTHER });
    assert.deepEqual(world.rpcs, [
      { client: 'service', name: 'make_inbox_personal', args: { p_inbox_id: INBOX, p_actor: USER.id, p_new_owner: OTHER } },
    ]);
    assert.equal(updates().length, 0, 'the RPC writes, not a direct update');
  }
});

test('visibility: making a company mailbox personal names who keeps it, unless the caller connected it', async () => {
  reset({ role: 'admin', row: ownedRow(OTHER, 'company') });
  assert.equal((await setVisibility({ visibility: 'private' })).status, 400);
  assert.equal((await setVisibility({ visibility: 'private', owner_user_id: 'not-a-uuid' })).status, 400);
  assert.equal(world.rpcs.length, 0);

  reset({ role: 'admin', row: ownedRow(USER.id, 'company') });
  assert.equal((await setVisibility({ visibility: 'private' })).status, 200);
  assert.equal(world.rpcs[0].args.p_new_owner, USER.id, 'defaults to the admin who connected it');
});

test('visibility: make_inbox_personal refusals map to one-line answers', async () => {
  for (const [code, status] of [['not_member', 400], ['not_admin', 403], ['not_found', 404], ['not_company', 409]] as const) {
    reset({ role: 'admin', row: ownedRow(OTHER, 'company'), rpcAnswer: { data: null, error: { message: code } } });
    const res = await setVisibility({ visibility: 'private', owner_user_id: OTHER });
    assert.equal(res.status, status, code);
    assert.equal((await res.json()).error_code, code);
  }
});

test("visibility: someone else's personal mailbox is 404 for owner and admin too (no oracle)", async () => {
  for (const role of ['owner', 'admin']) {
    reset({ role, row: ownedRow(OTHER, 'private'), visible: false });
    assert.equal((await setVisibility({ visibility: 'company' })).status, 404, role);
    assert.equal((await setVisibility({ visibility: 'private', owner_user_id: USER.id })).status, 404, role);
    assert.equal(updates().length, 0);
    assert.equal(world.rpcs.length, 0);
  }
  // Not a member of the mailbox's workspace at all.
  reset({ role: null, row: ownedRow(OTHER, 'company') });
  assert.equal((await setVisibility({ visibility: 'private', owner_user_id: OTHER })).status, 404);
});

test('visibility: a viewer is refused, an unchanged value writes nothing', async () => {
  reset({ role: 'viewer', row: ownedRow(USER.id, 'private') });
  assert.equal((await setVisibility({ visibility: 'company' })).status, 403);
  reset({ role: 'member', row: ownedRow(USER.id, 'private') });
  assert.deepEqual(await (await setVisibility({ visibility: 'private' })).json(), { visibility: 'private' });
  assert.equal(updates().length, 0);
});

test('visibility: the owner of a private mailbox opts in to the workspace instructions; nobody else can', async () => {
  reset({ role: 'member', row: ownedRow(USER.id, 'private') });
  const res = await setVisibility({ workspace_instructions_opt_in: true });
  assert.equal(res.status, 200);
  const [update] = updates();
  assert.equal(update.client, 'service');
  assert.equal((update.payload as Record<string, unknown>).workspace_instructions_opt_in, true);
  assert.equal((update.payload as Record<string, unknown>).visibility, undefined, 'visibility untouched');
  assertScopedToAuthorizedInbox(update);
  assert.ok(update.filters.some(([f, col, v]) => f === 'eq' && col === 'owner_user_id' && v === USER.id), 'pinned to the owner');

  reset({ role: 'member', row: ownedRow(USER.id, 'private') });
  assert.equal((await setVisibility({ workspace_instructions_opt_in: 'yes' })).status, 400);
  for (const role of ['owner', 'admin']) {
    reset({ role, row: ownedRow(OTHER, 'company') });
    assert.equal((await setVisibility({ workspace_instructions_opt_in: true })).status, 403, role);
  }
  reset({ role: 'viewer', row: ownedRow(USER.id, 'private') });
  assert.equal((await setVisibility({ workspace_instructions_opt_in: true })).status, 403);
  reset({ role: 'member', row: ownedRow(USER.id, 'private') });
  assert.equal((await setVisibility({ workspace_instructions_opt_in: true }, { origin: 'https://evil.example' })).status, 403);
  assert.equal(updates().length, 0);
});

test('visibility: GET answers the owner only', async () => {
  const getVisibility = () =>
    visibilityRoute.GET(new Request(`https://mcpemails.test/api/inboxes/${INBOX}/visibility`) as never, params);
  reset({ role: 'member', row: ownedRow(USER.id, 'private') });
  const res = await getVisibility();
  assert.equal(res.status, 200);
  assert.equal((await res.json()).visibility, 'private');
  reset({ role: 'admin', row: ownedRow(OTHER, 'company') });
  assert.equal((await getVisibility()).status, 403);
});

test('visibility: cross-site, non-JSON and bad bodies are refused before any read', async () => {
  reset({ role: 'member', row: ownedRow(USER.id, 'private') });
  assert.equal((await setVisibility({ visibility: 'company' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await setVisibility({ visibility: 'company' }, { 'content-type': 'text/plain' })).status, 403);
  assert.equal((await setVisibility({ visibility: 'everyone' })).status, 400);
  assert.equal((await setVisibility('not json')).status, 400);
  assert.equal(world.calls.length, 0);
});

test('visibility: making a mailbox private respects the per-person private cap; company-wide never checks it', async () => {
  try {
    privateLimit = { atLimit: true, currentCount: 10, maxPrivateInboxes: 10 };
    privateLimitCalls.length = 0;
    syncCalls.length = 0;
    reset({ role: 'admin', row: ownedRow(USER.id, 'company') });
    const res = await setVisibility({ visibility: 'private' });
    assert.equal(res.status, 402);
    const body = await res.json();
    assert.equal(body.error_code, 'private_inbox_limit_reached');
    assert.equal(body.max_private_inboxes, 10);
    assert.equal(updates().length, 0, 'nothing written');
    assert.equal(world.rpcs.length, 0, 'nothing moved');
    assert.deepEqual(privateLimitCalls, [{ workspaceId: WS, userId: USER.id }]);
    for (const fn of world.afters) await fn();
    assert.deepEqual(syncCalls, [], 'no sync on a refusal');

    privateLimitCalls.length = 0;
    reset({ role: 'member', row: ownedRow(USER.id, 'private') });
    assert.equal((await setVisibility({ visibility: 'company' })).status, 200);
    assert.deepEqual(privateLimitCalls, [], 'company-wide is never capped here');

    privateLimit = { atLimit: false, currentCount: 9, maxPrivateInboxes: 10 };
    privateLimitCalls.length = 0;
    reset({ role: 'admin', row: ownedRow(OTHER, 'company') });
    assert.equal((await setVisibility({ visibility: 'private', owner_user_id: OTHER })).status, 200, 'under the cap');
    assert.deepEqual(privateLimitCalls, [{ workspaceId: WS, userId: OTHER }], 'the cap is the new owner\'s');
    for (const fn of world.afters) await fn();
    assert.ok((syncCalls as string[]).includes(WS), 'the add-on and seats re-sync after the change');
  } finally {
    privateLimit = { atLimit: false, currentCount: 0, maxPrivateInboxes: null };
  }
});

const runAfters = async () => {
  for (const fn of world.afters) await fn();
};

test('visibility: a successful change re-syncs the mailbox add-on after the response; a refusal does not', async () => {
  reset({ role: 'member', row: ownedRow(USER.id, 'private') });
  syncCalls.length = 0;
  assert.equal((await setVisibility({ visibility: 'company' })).status, 200);
  await runAfters();
  assert.deepEqual(syncCalls, [WS]);

  syncCalls.length = 0;
  reset({ role: 'member', row: ownedRow(OTHER, 'company') });
  assert.equal((await setVisibility({ visibility: 'private' })).status, 403);
  reset({ role: 'member', row: ownedRow(OTHER, 'private'), visible: false });
  assert.equal((await setVisibility({ visibility: 'company' })).status, 404);
  reset({ role: 'member', row: ownedRow(USER.id, 'private') });
  assert.equal((await setVisibility({ visibility: 'private' })).status, 200, 'unchanged');
  await runAfters();
  assert.deepEqual(syncCalls, []);
});

test('visibility: a failed sync never fails the change', async () => {
  reset({ role: 'member', row: ownedRow(USER.id, 'private') });
  syncFails = true;
  try {
    const res = await setVisibility({ visibility: 'company' });
    assert.equal(res.status, 200);
    await runAfters();
    assert.deepEqual(await res.json(), { visibility: 'company' });
  } finally {
    syncFails = false;
  }
});

test('legacy boolean-only clients still choose dashboard or off, never a card or chat', async () => {
  for (const required of [true, false]) {
    reset({ role: 'owner', row: { ...appPasswordRow(), send_review_mode: 'inline', send_approval_required: true } });
    const res = await patch({ send_approval_required: required });
    assert.equal(res.status, 200);
    const payload = inboxCalls('service').find(c => c.op === 'update')!.payload as Record<string, unknown>;
    assert.equal(payload.send_review_mode, required ? 'dashboard' : 'off');
    assert.equal(payload.send_approval_required, required);
  }
});

test('a display label or future mode cannot become a policy through PATCH', async () => {
  reset({ role: 'owner' });
  assert.equal((await patch({ send_review_mode: 'review' })).status, 400);
  assert.ok(noReviewWrite());
});
