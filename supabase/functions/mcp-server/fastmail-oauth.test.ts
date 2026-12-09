import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  classifyFastmailTokenResponse,
  fastmailAccessToken,
  type FastmailInboxRow,
  type FastmailStoredTokens,
  type FastmailTokenDeps,
  isFastmailOAuthInbox,
} from "./fastmail-oauth.ts";

const HOUR = 3_600_000;

function row(over: Partial<FastmailInboxRow> = {}): FastmailInboxRow {
  return {
    id: "inbox-1",
    provider: "imap",
    email_address: "a@fastmail.com",
    imap_host: "imap.fastmail.com",
    imap_password: null,
    oauth_access_token: "enc:access-0",
    oauth_refresh_token: "enc:refresh-0",
    oauth_token_expires_at: new Date(0).toISOString(),
    ...over,
  };
}

Deno.test("isFastmailOAuthInbox: only token rows on imap.fastmail.com without a password", () => {
  assert(isFastmailOAuthInbox(row()));
  assert(isFastmailOAuthInbox(row({ imap_host: " IMAP.Fastmail.com " })));
  assert(!isFastmailOAuthInbox(row({ imap_password: "enc:pw" })));
  assert(!isFastmailOAuthInbox(row({ oauth_refresh_token: null })));
  assert(!isFastmailOAuthInbox(row({ imap_host: "imap.fastmail.com.evil.example" })));
  assert(!isFastmailOAuthInbox(row({ provider: "outlook" })));
});

Deno.test("classifyFastmailTokenResponse", () => {
  assertEquals(
    classifyFastmailTokenResponse(200, { access_token: "a", refresh_token: "r", expires_in: 1800 }),
    { ok: true, accessToken: "a", refreshToken: "r", expiresIn: 1800 },
  );
  // A success without a rotated refresh token must not be stored.
  assertEquals(classifyFastmailTokenResponse(200, { access_token: "a" }).ok, false);
  const revoked = classifyFastmailTokenResponse(400, { error: "invalid_grant" });
  assertEquals(revoked.ok ? null : revoked.reason, "revoked");
  const temporary = classifyFastmailTokenResponse(400, { error: "invalid_grant", temporary: true });
  assertEquals(temporary.ok ? null : temporary.reason, "temporary");
  const server = classifyFastmailTokenResponse(503, {});
  assertEquals(server.ok ? null : server.reason, "failed");
});

/**
 * A fake `inboxes` row with the same conditional-update semantics as the
 * PostgREST calls in index.ts, plus a fake Fastmail that rotates refresh
 * tokens and revokes the grant when an old one is replayed.
 */
function harness(start: { expiresAt: number; now: number }) {
  let clock = start.now;
  const db = {
    oauth_access_token: "enc:access-0" as string | null,
    oauth_refresh_token: "enc:refresh-0" as string | null,
    oauth_token_expires_at: new Date(start.expiresAt).toISOString() as string | null,
    lock: null as string | null,
    status: "active",
  };
  const fastmail = { current: "refresh-0", generation: 0, calls: 0, revoked: false };
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    fastmail.calls++;
    const body = new URLSearchParams(String(init.body));
    await new Promise((r) => setTimeout(r, 5));
    if (fastmail.revoked || body.get("refresh_token") !== fastmail.current) {
      fastmail.revoked = true; // replaying an old token kills the grant
      return new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 });
    }
    fastmail.generation++;
    fastmail.current = `refresh-${fastmail.generation}`;
    return new Response(
      JSON.stringify({ access_token: `access-${fastmail.generation}`, refresh_token: fastmail.current, expires_in: 3600 }),
      { status: 200 },
    );
  }) as typeof fetch;
  const deps: FastmailTokenDeps = {
    clientId: "cb5641ac",
    refreshThresholdMs: 5 * 60_000,
    decrypt: (c) => Promise.resolve(c.replace(/^enc:/, "")),
    encrypt: (p) => Promise.resolve(`enc:${p}`),
    claim: (_id, expected, untilIso, nowIso) => {
      if (db.oauth_refresh_token !== expected) return Promise.resolve(false);
      if (db.lock && db.lock >= nowIso) return Promise.resolve(false);
      db.lock = untilIso;
      return Promise.resolve(true);
    },
    commit: (_id, expected, patch) => {
      if (db.oauth_refresh_token !== expected) return Promise.resolve(false);
      Object.assign(db, patch);
      db.lock = null;
      return Promise.resolve(true);
    },
    release: (_id, expected) => {
      if (db.oauth_refresh_token === expected) db.lock = null;
      return Promise.resolve();
    },
    reload: () =>
      Promise.resolve<FastmailStoredTokens>({
        oauth_access_token: db.oauth_access_token,
        oauth_refresh_token: db.oauth_refresh_token,
        oauth_token_expires_at: db.oauth_token_expires_at,
      }),
    markRevoked: () => {
      db.status = "error";
      return Promise.resolve();
    },
    now: () => clock,
    sleep: (ms) => {
      clock += ms;
      return new Promise((r) => setTimeout(r, 1));
    },
    fetchImpl,
  };
  const staleRow = () =>
    row({
      oauth_access_token: "enc:access-0",
      oauth_refresh_token: "enc:refresh-0",
      oauth_token_expires_at: new Date(start.expiresAt).toISOString(),
    });
  return { db, fastmail, deps, staleRow, advance: (ms: number) => (clock += ms) };
}

Deno.test("a fresh stored token is used without a refresh", async () => {
  const h = harness({ now: 0, expiresAt: HOUR });
  assertEquals(await fastmailAccessToken(h.staleRow(), h.deps), "access-0");
  assertEquals(h.fastmail.calls, 0);
});

Deno.test("an expiring token is refreshed once and both new tokens are stored", async () => {
  const h = harness({ now: HOUR, expiresAt: HOUR + 1000 });
  const r = h.staleRow();
  assertEquals(await fastmailAccessToken(r, h.deps), "access-1");
  assertEquals(h.fastmail.calls, 1);
  assertEquals(h.db.oauth_refresh_token, "enc:refresh-1");
  assertEquals(h.db.lock, null);
  assertEquals(r.oauth_refresh_token, "enc:refresh-1");
});

Deno.test("two workers with the same stale row: one refresh, no revoke", async () => {
  const h = harness({ now: HOUR, expiresAt: HOUR + 1000 });
  // Two separate rows = two isolates that read the row before either refreshed.
  // Each call is its own module-level in-flight key only per row id, so use
  // two ids pointing at the same fake row to defeat the per-isolate dedupe.
  const a = { ...h.staleRow(), id: "same-row-isolate-a" };
  const b = { ...h.staleRow(), id: "same-row-isolate-b" };
  const [ta, tb] = await Promise.all([fastmailAccessToken(a, h.deps), fastmailAccessToken(b, h.deps)]);
  assertEquals(h.fastmail.calls, 1, "only the lease holder may call Fastmail");
  assertEquals(h.fastmail.revoked, false);
  assertEquals(ta, "access-1");
  assertEquals(tb, "access-1");
  assertEquals(h.db.status, "active");
});

Deno.test("a row read before someone else rotated adopts their token instead of replaying", async () => {
  const h = harness({ now: HOUR, expiresAt: HOUR + 1000 });
  await fastmailAccessToken({ ...h.staleRow(), id: "first" }, h.deps);
  const late = { ...h.staleRow(), id: "late" }; // still holds refresh-0 in memory
  assertEquals(await fastmailAccessToken(late, h.deps), "access-1");
  assertEquals(h.fastmail.calls, 1);
  assertEquals(h.fastmail.revoked, false);
});

Deno.test("a refresh twice in a row rotates twice", async () => {
  const h = harness({ now: HOUR, expiresAt: HOUR + 1000 });
  const r = h.staleRow();
  await fastmailAccessToken(r, h.deps);
  h.advance(2 * HOUR);
  assertEquals(await fastmailAccessToken(r, h.deps), "access-2");
  assertEquals(h.db.oauth_refresh_token, "enc:refresh-2");
  assertEquals(h.fastmail.revoked, false);
});

Deno.test("a revoked grant marks the inbox and throws the reconnect sentinel", async () => {
  const h = harness({ now: HOUR, expiresAt: HOUR + 1000 });
  h.fastmail.revoked = true;
  await assertRejects(() => fastmailAccessToken(h.staleRow(), h.deps), Error, "imap_auth_failed");
  assertEquals(h.db.status, "error");
  assertEquals(h.db.lock, null);
});

Deno.test("a lease left by a dead worker expires and is taken over", async () => {
  const h = harness({ now: HOUR, expiresAt: HOUR + 1000 });
  h.db.lock = new Date(HOUR + 10_000).toISOString(); // held, nobody will finish it
  assertEquals(await fastmailAccessToken(h.staleRow(), h.deps), "access-1");
  assertEquals(h.fastmail.calls, 1);
});

Deno.test("a missing client id fails loudly without calling Fastmail", async () => {
  const h = harness({ now: HOUR, expiresAt: HOUR + 1000 });
  await assertRejects(
    () => fastmailAccessToken(h.staleRow(), { ...h.deps, clientId: undefined }),
    Error,
    "FASTMAIL_CLIENT_ID",
  );
  assertEquals(h.fastmail.calls, 0);
});
