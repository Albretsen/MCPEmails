// ---------------------------------------------------------------------------
// PATCH /api/user/password: setting a FIRST password (MCPE-16).
//
// A Google or GitHub signup has no password, and the form used to demand the
// current one. A request without currentPassword is accepted only when
// public.my_has_password() says false; an account with a password, or a
// failed lookup, still needs the current password.
//
// Run: npm run test:user-password
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { mock, beforeEach } from 'node:test';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

interface World {
  hasPassword: boolean | null;
  rpcError: boolean;
  signInOk: boolean;
  signIns: number;
  updated: string[];
  updateErrorCode: string | null;
  resetLinks: string[];
}
let world: World;
beforeEach(() => {
  world = { hasPassword: false, rpcError: false, signInOk: true, signIns: 0, updated: [], updateErrorCode: null, resetLinks: [] };
});

nodeMock.module('@/lib/supabase/server', {
  namedExports: {
    createClient: async () => ({
      auth: {
        getUser: async () => ({ data: { user: { id: 'u1', email: 'k@gmail.com' } }, error: null }),
        signInWithPassword: async () => {
          world.signIns += 1;
          return { error: world.signInOk ? null : { message: 'bad' } };
        },
        updateUser: async ({ password }: { password: string }) => {
          if (world.updateErrorCode) return { error: { message: 'no', code: world.updateErrorCode } };
          world.updated.push(password);
          return { error: null };
        },
        resetPasswordForEmail: async (email: string) => {
          world.resetLinks.push(email);
          return { error: null };
        },
      },
      rpc: async (fn: string) => {
        assert.equal(fn, 'my_has_password');
        return world.rpcError ? { data: null, error: { message: 'down' } } : { data: world.hasPassword, error: null };
      },
    }),
  },
});
nodeMock.module('next/server', {
  namedExports: {
    NextRequest: Request,
    NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
  },
});

const { PATCH } = (await import('./route.ts')) as unknown as { PATCH: (req: Request) => Promise<Response> };
const call = (body: unknown) => PATCH(new Request('http://x/api/user/password', { method: 'PATCH', body: JSON.stringify(body) }));

test('an account without a password sets one with no current password', async () => {
  const res = await call({ newPassword: 'longenough1' });
  assert.equal(res.status, 200);
  assert.deepEqual(world.updated, ['longenough1']);
  assert.equal(world.signIns, 0);
});

test('an account WITH a password still needs the current one', async () => {
  world.hasPassword = true;
  const res = await call({ newPassword: 'longenough1' });
  assert.equal(res.status, 400);
  assert.deepEqual(world.updated, []);
});

test('a failed lookup fails closed', async () => {
  world.rpcError = true;
  const res = await call({ newPassword: 'longenough1' });
  assert.equal(res.status, 400);
  assert.deepEqual(world.updated, []);
});

test('the change-password path is unchanged: wrong current password refused', async () => {
  world.hasPassword = true;
  world.signInOk = false;
  const res = await call({ currentPassword: 'old-password', newPassword: 'longenough1' });
  assert.equal(res.status, 400);
  assert.equal(world.signIns, 1);
  assert.deepEqual(world.updated, []);
});

test('a short first password is refused', async () => {
  const res = await call({ newPassword: 'short' });
  assert.equal(res.status, 400);
  assert.deepEqual(world.updated, []);
});

test('when Supabase wants a fresh sign-in, a first password falls back to a recovery link', async () => {
  world.updateErrorCode = 'reauthentication_needed';
  const res = await call({ newPassword: 'longenough1' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, emailSent: true });
  assert.deepEqual(world.resetLinks, ['k@gmail.com']);
});

test('the recovery-link fallback never runs for an account with a password', async () => {
  world.hasPassword = true;
  world.updateErrorCode = 'reauthentication_needed';
  const res = await call({ currentPassword: 'old-password', newPassword: 'longenough1' });
  assert.equal(res.status, 500);
  assert.deepEqual(world.resetLinks, []);
});

test('an account with a password cannot skip the check with an empty current password', async () => {
  world.hasPassword = true;
  const res = await call({ currentPassword: '', newPassword: 'longenough1' });
  assert.equal(res.status, 400);
  assert.equal(world.signIns, 0);
  assert.deepEqual(world.updated, []);
});
