// ---------------------------------------------------------------------------
// /api/workspaces/[id]/mail-settings: workspace AI instructions (MCPE-13) and
// the company signature (MCPE-15).
//
//   GET  any member reads them, plus canEdit/available
//   PUT  owner/admin, same origin, JSON; setting needs Business, clearing
//        never does; HTML signatures go through the shared sanitizer; every
//        change is a workspace_audit_events row
//   any other method is 405 from Next.js (not exported)
//
// Run: npm run test:mail-settings
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

const WS = '11111111-1111-4111-8111-111111111111';
const USER = '00000000-0000-4000-8000-0000000000a1';

type Row = { ai_instructions: string | null; signature_html: string | null; signature_text: string | null };

let signedIn = true;
let role: string | null = 'owner';
let plan: { resolved: boolean; plan?: string } = { resolved: true, plan: 'pro' };
let stored: Row | null = null;
let writeError: { message: string } | null = null;
let writes: Array<Record<string, unknown>> = [];
let auditEvents: Array<Record<string, unknown>> = [];

nodeMock.module('@/lib/supabase/server', {
  namedExports: {
    createClient: async () => ({
      auth: { getUser: async () => ({ data: { user: signedIn ? { id: USER } : null }, error: signedIn ? null : { message: 'no' } }) },
    }),
  },
});

nodeMock.module('@/lib/supabase/service', {
  namedExports: {
    createServiceRoleClient: () => ({
      from(table: string) {
        assert.equal(table, 'workspace_mail_settings');
        let upserted: Record<string, unknown> | null = null;
        const b: Record<string, unknown> = {};
        const chain = () => b;
        Object.assign(b, {
          select: chain,
          eq: chain,
          upsert: (row: Record<string, unknown>) => { upserted = row; return b; },
          maybeSingle: async () => {
            if (upserted) {
              if (writeError) return { data: null, error: writeError };
              writes.push(upserted);
              stored = {
                ai_instructions: upserted.ai_instructions as string | null,
                signature_html: upserted.signature_html as string | null,
                signature_text: upserted.signature_text as string | null,
              };
            }
            return { data: stored, error: null };
          },
        });
        return b;
      },
    }),
  },
});

nodeMock.module('@/lib/workspace/roles', {
  namedExports: {
    fetchWorkspaceRole: async () => role,
    canManageWorkspace: (r: string | null) => r === 'owner' || r === 'admin',
  },
});

nodeMock.module('@/lib/plans/effective-plan', {
  namedExports: { resolveEffectiveWorkspacePlan: async () => plan },
});

nodeMock.module('@/lib/workspace/audit-events', {
  namedExports: {
    recordWorkspaceAuditEvent: async (_db: unknown, event: Record<string, unknown>) => {
      auditEvents.push(event);
      return true;
    },
  },
});

const route = await import('./route.ts');
const { NextRequest } = await import('next/server');

function reset(opts: { role?: string | null; plan?: string | null; stored?: Row | null } = {}) {
  signedIn = true;
  role = opts.role === undefined ? 'owner' : opts.role;
  plan = opts.plan === null ? { resolved: false } : { resolved: true, plan: opts.plan ?? 'pro' };
  stored = opts.stored ?? null;
  writeError = null;
  writes = [];
  auditEvents = [];
}

const ctx = (id = WS) => ({ params: Promise.resolve({ id }) });
const url = (id = WS) => new URL(`/api/workspaces/${id}/mail-settings`, 'https://mcpemails.com');

function put(body: unknown, opts: { origin?: string | null; type?: string; id?: string } = {}) {
  const headers: Record<string, string> = { 'content-type': opts.type ?? 'application/json' };
  if (opts.origin !== null) headers.origin = opts.origin ?? 'https://mcpemails.com';
  return route.PUT(
    new NextRequest(url(opts.id), { method: 'PUT', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }),
    ctx(opts.id),
  );
}

const get = (id = WS) => route.GET(new NextRequest(url(id)), ctx(id));

async function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const original = console.error;
  console.error = () => {};
  try { return await fn(); } finally { console.error = original; }
}

const INSTRUCTIONS = "Always sign off with 'Best regards, the Acme team' and never promise delivery dates.";

test('GET and PUT are the only exported methods (any other is 405 from Next.js)', () => {
  const mod = route as Record<string, unknown>;
  assert.equal(typeof mod.GET, 'function');
  assert.equal(typeof mod.PUT, 'function');
  for (const m of ['POST', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']) assert.equal(mod[m], undefined, m);
});

test('GET: 401 signed out, 404 for a non-member or a malformed id', async () => {
  reset();
  signedIn = false;
  assert.equal((await get()).status, 401);
  reset({ role: null });
  assert.equal((await get()).status, 404);
  reset();
  assert.equal((await get('not-a-uuid')).status, 404);
});

test('GET: a member reads the settings but cannot edit them', async () => {
  reset({ role: 'member', stored: { ai_instructions: INSTRUCTIONS, signature_html: null, signature_text: '{name}' } });
  const body = await (await get()).json();
  assert.equal(body.instructions, INSTRUCTIONS);
  assert.equal(body.signature, '{name}');
  assert.equal(body.canEdit, false);
  assert.equal(body.available, true);
});

test('PUT: an owner on Business sets instructions and a plain-text signature; an audit row records it', async () => {
  reset();
  const res = await put({ instructions: `  ${INSTRUCTIONS}\n`, signature: 'Best regards,\n{name}\n{title}' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { instructions: INSTRUCTIONS, signature: 'Best regards,\n{name}\n{title}' });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].workspace_id, WS);
  assert.equal(writes[0].signature_html, null);
  assert.equal(writes[0].updated_by, USER);
  assert.deepEqual(auditEvents, [{
    workspaceId: WS, actorUserId: USER, kind: 'mail_settings_changed', target: null,
    details: { instructions: 'set', signature: 'set' },
  }]);
});

test('PUT: an HTML signature is sanitized and stored as HTML', async () => {
  reset({ role: 'admin' });
  const res = await put({ signature: '<p onclick="x()">{name}</p><script>alert(1)</script><img src="javascript:alert(1)">' });
  assert.equal(res.status, 200);
  const html = writes[0].signature_html as string;
  assert.ok(html.includes('{name}'), html);
  assert.ok(!/script|onclick|javascript/i.test(html), html);
  assert.equal(writes[0].signature_text, null);
});

test('PUT: a key left out is kept', async () => {
  reset({ stored: { ai_instructions: INSTRUCTIONS, signature_html: null, signature_text: '{name}' } });
  assert.equal((await put({ signature: '{name}, Acme' })).status, 200);
  assert.equal(writes[0].ai_instructions, INSTRUCTIONS);
  assert.deepEqual(auditEvents[0].details, { signature: 'set' });
});

test('PUT: clearing works on any plan; setting off Business is 403 and writes nothing', async () => {
  reset({ plan: 'free', stored: { ai_instructions: INSTRUCTIONS, signature_html: null, signature_text: 'x' } });
  assert.equal((await put({ instructions: '', signature: null })).status, 200);
  assert.equal(writes[0].ai_instructions, null);
  assert.equal(writes[0].signature_text, null);
  for (const p of ['solo', 'free', null]) {
    reset({ plan: p });
    const res = await put({ instructions: INSTRUCTIONS });
    assert.equal(res.status, 403, String(p));
    assert.equal((await res.json()).error_code, 'business_required');
    assert.equal(writes.length, 0);
  }
});

test('PUT: members and viewers are refused; cross-origin and non-JSON too', async () => {
  for (const r of ['member', 'viewer']) {
    reset({ role: r });
    assert.equal((await put({ instructions: INSTRUCTIONS })).status, 403, r);
  }
  reset();
  assert.equal((await put({ instructions: INSTRUCTIONS }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await put('instructions=x', { type: 'application/x-www-form-urlencoded' })).status, 403);
  assert.equal(writes.length, 0);
});

test('PUT: bad bodies and too long values are 400', async () => {
  reset();
  assert.equal((await put('{nope')).status, 400);
  assert.equal((await put({})).status, 400);
  assert.equal((await put({ instructions: 7 })).status, 400);
  const res = await put({ instructions: 'x'.repeat(2001) });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'too_long');
  assert.equal((await put({ signature: 'x'.repeat(10001) })).status, 400);
  assert.equal(writes.length, 0);
});

test('PUT: the same values again write no audit row; a failed write is 500', async () => {
  reset({ stored: { ai_instructions: INSTRUCTIONS, signature_html: null, signature_text: null } });
  assert.equal((await put({ instructions: INSTRUCTIONS })).status, 200);
  assert.equal(auditEvents.length, 0);
  reset();
  writeError = { message: 'boom' };
  assert.equal((await quiet(() => put({ instructions: INSTRUCTIONS }))).status, 500);
  assert.equal(auditEvents.length, 0);
});
