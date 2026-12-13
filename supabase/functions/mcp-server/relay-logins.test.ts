// MAIL_RELAY_LOGINS: single mailbox logins carried by the relay whatever their
// host, for a provider that refuses one account's correct password from our
// address only (2026-11-09).

import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  directOnlyLogin,
  directOnlyRoute,
  normalizeRelayMode,
  noteRelayFailure,
  parseRelayLogins,
  pinnedRelayFor,
  relayLoginListed,
  relaySuspended,
  resetRelayStateForTests,
} from "./smtp-relay.ts";

async function withEnv<T>(env: Record<string, string | undefined>, body: () => T | Promise<T>): Promise<T> {
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, Deno.env.get(key)]));
  const apply = (values: Record<string, string | undefined>) => {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
    resetRelayStateForTests();
  };
  apply(env);
  try {
    return await body();
  } finally {
    apply(previous);
  }
}

Deno.test("parseRelayLogins: commas or whitespace, trimmed, lower-cased, blanks dropped", () => {
  assertEquals([...parseRelayLogins(" A@Example.de, b@example.com\nc@example.net ,, ")], [
    "a@example.de",
    "b@example.com",
    "c@example.net",
  ]);
  assertEquals(parseRelayLogins(undefined).size, 0);
  assertEquals(parseRelayLogins("").size, 0);
});

Deno.test("relayLoginListed: only a listed login, compared without case or spaces", async () => {
  await withEnv(
    { SMTP_RELAY_URL: "http://user:pass@203.0.113.7:3128", SMTP_RELAY_HOSTS: undefined, MAIL_RELAY_LOGINS: "listed@example.de" },
    () => {
      assert(relayLoginListed("listed@example.de"));
      assert(relayLoginListed(" Listed@Example.DE "));
      assert(!relayLoginListed("other@example.de"), "every other mailbox keeps its direct route");
      assert(!relayLoginListed(""));
      assert(!relayLoginListed(null));
    },
  );
});

Deno.test("relayLoginListed: nothing is listed when the secret is unset or no relay is configured", async () => {
  await withEnv({ SMTP_RELAY_URL: "http://user:pass@203.0.113.7:3128", MAIL_RELAY_LOGINS: undefined }, () => {
    assert(!relayLoginListed("listed@example.de"));
  });
  await withEnv({ SMTP_RELAY_URL: undefined, MAIL_RELAY_LOGINS: "listed@example.de" }, () => {
    assert(!relayLoginListed("listed@example.de"), "no relay, nothing to route through");
  });
});

// MAIL_DIRECT_ONLY_LOGINS: the opposite list. A login there is never relayed
// and never retried through the relay or the legacy TLS bridge (2026-12-07).

Deno.test("directOnlyLogin: only a listed login, with or without a relay configured", async () => {
  await withEnv(
    { SMTP_RELAY_URL: "http://user:pass@203.0.113.7:3128", MAIL_DIRECT_ONLY_LOGINS: "direct@example.no other@x.test" },
    () => {
      assert(directOnlyLogin(" Direct@Example.NO "));
      assert(directOnlyLogin("other@x.test"));
      assert(!directOnlyLogin("someone@example.no"));
      assert(!directOnlyLogin(null));
    },
  );
  await withEnv({ SMTP_RELAY_URL: undefined, MAIL_DIRECT_ONLY_LOGINS: "direct@example.no" }, () => {
    assert(directOnlyLogin("direct@example.no"));
  });
  await withEnv({ MAIL_DIRECT_ONLY_LOGINS: undefined }, () => {
    assert(!directOnlyLogin("direct@example.no"));
  });
});

Deno.test("directOnlyRoute wiring: every relay route and retry in imap-client and smtp-client checks it", async () => {
  const imap = await Deno.readTextFile(new URL("./imap-client.ts", import.meta.url));
  assert(imap.includes("const directOnly = directOnlyRoute(cfg.email, cfg.relayMode);"));
  assert(imap.includes("if (directOnly || pinned || !shouldRetryImapThroughRelay(cfg.host, err)) throw err;"));
  assert(imap.includes("!directOnly && !pinned && legacyTlsHost(cfg.host)"));
  assert(imap.includes("const directOnly = mode === \"auto\" && directOnlyRoute(cfg.email, cfg.relayMode);"));
  assert(imap.includes("const hostRelay = mode === \"fallback\" || directOnly ? null : pinnedRelay ?? imapRelayFor(cfg.host);"));
  assert(imap.includes("mode === \"auto\" && !directOnly && !hostRelay && relayLoginListed(cfg.email)"));
  assert(
    imap.includes("if (mode === \"fallback\" || pinnedRelay || relayOnlyHost(cfg.host)) throw err;"),
    "a pinned mailbox never falls back to direct",
  );
  assert(!imap.includes("directOnlyLogin("), "imap-client asks directOnlyRoute, never the env list alone");
  const smtp = await Deno.readTextFile(new URL("./smtp-client.ts", import.meta.url));
  assert(smtp.includes("const directOnly = directOnlyRoute(cfg.email, cfg.relayMode);"));
  assert(smtp.includes("!viaLegacyTls && !directOnly && !pinned && attempt > 1"));
  assert(smtp.includes("SmtpAuthError && !directOnly && !pinned && shouldRetrySmtpThroughRelay"));
  assert(smtp.includes("attempt > 1 && !directOnly && !pinned && legacyTlsHost(cfg.host)"));
  assert(smtp.includes("mode === \"auto\" && directOnlyRoute(storedCfg.email, storedCfg.relayMode)"));
  assert(!smtp.includes("directOnlyLogin("), "smtp-client asks directOnlyRoute, never the env list alone");
  const open = smtp.slice(smtp.indexOf("async function openGuardedSmtpConn("));
  const direct = open.indexOf("directOnlyRoute(cfg.email, cfg.relayMode)");
  const pinned = open.indexOf("pinnedRelayFor(cfg.email, cfg.relayMode)");
  assert(direct > 0 && direct < pinned, "direct-only is decided before the pinned relay");
  assert(pinned < open.indexOf("relayLoginListed(cfg.email)"), "the pinned relay is decided before any other relay");
  assert(open.includes("return await openFallbackSmtpConn(cfg, pinned, \"listed\");"), "a pinned send has no direct fallback");
});

// inboxes.relay_mode (MCPE-19): the per-mailbox route, feeding the same
// decisions as MAIL_DIRECT_ONLY_LOGINS.

Deno.test("normalizeRelayMode: only direct and relay are kept, anything else is auto", () => {
  assertEquals(normalizeRelayMode("direct"), "direct");
  assertEquals(normalizeRelayMode("relay"), "relay");
  assertEquals(normalizeRelayMode("auto"), "auto");
  assertEquals(normalizeRelayMode(undefined), "auto");
  assertEquals(normalizeRelayMode("DIRECT"), "auto");
  assertEquals(normalizeRelayMode(1), "auto");
});

Deno.test("directOnlyRoute: the env list OR the mailbox's own direct route", async () => {
  await withEnv(
    { SMTP_RELAY_URL: "http://user:pass@203.0.113.7:3128", MAIL_DIRECT_ONLY_LOGINS: "listed@example.no" },
    () => {
      assert(directOnlyRoute("listed@example.no"), "the env list alone");
      assert(directOnlyRoute("listed@example.no", "auto"));
      assert(directOnlyRoute("listed@example.no", "relay"), "the operator's direct-only list wins over a pinned route");
      assert(directOnlyRoute("someone@example.no", "direct"), "the mailbox setting alone");
      assert(directOnlyRoute(null, "direct"));
      assert(!directOnlyRoute("someone@example.no", "auto"));
      assert(!directOnlyRoute("someone@example.no", "relay"));
      assert(!directOnlyRoute("someone@example.no"));
    },
  );
});

Deno.test("pinnedRelayFor: only route relay, only with a relay configured, never for a direct-only login", async () => {
  await withEnv(
    { SMTP_RELAY_URL: "http://user:pass@203.0.113.7:3128", MAIL_DIRECT_ONLY_LOGINS: "listed@example.no" },
    () => {
      const relay = pinnedRelayFor("someone@example.it", "relay");
      assert(relay !== null);
      assertEquals(relay.host, "203.0.113.7");
      assertEquals(pinnedRelayFor("someone@example.it", "auto"), null);
      assertEquals(pinnedRelayFor("someone@example.it", "direct"), null);
      assertEquals(pinnedRelayFor("someone@example.it"), null);
      assertEquals(pinnedRelayFor("listed@example.no", "relay"), null);
    },
  );
  await withEnv({ SMTP_RELAY_URL: undefined }, () => {
    assertEquals(pinnedRelayFor("someone@example.it", "relay"), null, "no relay, no fixed address to pin to");
  });
});

Deno.test("pinnedRelayFor ignores the breaker: a pinned mailbox has nothing to fall back to", async () => {
  await withEnv({ SMTP_RELAY_URL: "http://user:pass@203.0.113.7:3128" }, () => {
    noteRelayFailure();
    assert(relaySuspended());
    assert(pinnedRelayFor("someone@example.it", "relay") !== null);
  });
});

Deno.test("only automatic unpinned BOL connections may start the guarded slow-dial fallback", async () => {
  const source = await Deno.readTextFile(new URL("./imap-client.ts", import.meta.url));
  const branch = source.slice(source.indexOf("// BOL accepts"), source.indexOf("const conn = await ImapClient.dialDirect(cfg);"));
  assert(branch.includes('mode === "auto" && !directOnly && !relay && cfg.host.toLowerCase() === "imap.bol.com.br"'));
  assert(branch.includes('relayForFallback() && !relayFallbackCoolingDown(cfg.host, "imap")'));
  assert(branch.includes('ImapClient.openTransport(cfg, "fallback")'));
  assert(!branch.includes("greetAndLogin"));
  assert(source.includes("ImapClient.relayTried.has(err)"));
});
