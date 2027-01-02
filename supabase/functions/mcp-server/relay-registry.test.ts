// ---------------------------------------------------------------------------
// The relay registry and the one relayed retry after a direct failure.
//
// What has to hold:
//
//   - Only failures a different egress address can fix earn the retry. A wrong
//     password retried through the relay is one more failed sign-in against
//     the customer's account and ends the same way.
//   - A host is relayed from then on only when the store ACCEPTS the learning.
//     The store refuses hosts that work directly, so one lucky retry cannot
//     move a big provider onto the relay.
//   - The edge copy and the web copy of the refusal patterns are the same, or a
//     host would be relayed when connected and not when read (or the reverse).
// ---------------------------------------------------------------------------

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  configureRelayRegistry,
  isLearnedRelayHost,
  isOriginRefusalText,
  learnRelayHost,
  noteRelayFallbackFailed,
  type RelayRegistryStore,
  refreshLearnedRelayHosts,
  resetRelayRegistryForTests,
} from "./relay-registry.ts";
import {
  connectThroughRelay,
  isIpLiteralHost,
  relayFailureIsRelayDown,
  relayRouteFor,
  RelayTargetRefusedError,
  RelayUnavailableError,
  resetRelayStateForTests,
} from "./smtp-relay.ts";
import {
  mailFromRefusal,
  relayedTransport,
  smtpSubmissionRoute,
  relayOnlyTransport,
  shouldRetrySmtpThroughRelay,
  SmtpAuthError,
  SmtpNotSentError,
} from "./smtp-client.ts";
import {
  failedAfterPassword,
  ImapAuthError,
  ImapConnectionLimitError,
  markAfterPassword,
  shouldRetryImapThroughRelay,
} from "./imap-client.ts";

async function withRelay<T>(body: () => Promise<T> | T): Promise<T> {
  const previous = { url: Deno.env.get("SMTP_RELAY_URL"), hosts: Deno.env.get("SMTP_RELAY_HOSTS") };
  resetRelayStateForTests();
  resetRelayRegistryForTests();
  Deno.env.set("SMTP_RELAY_URL", "http://user:pass@203.0.113.7:3128");
  Deno.env.delete("SMTP_RELAY_HOSTS");
  try {
    return await body();
  } finally {
    if (previous.url === undefined) Deno.env.delete("SMTP_RELAY_URL");
    else Deno.env.set("SMTP_RELAY_URL", previous.url);
    if (previous.hosts === undefined) Deno.env.delete("SMTP_RELAY_HOSTS");
    else Deno.env.set("SMTP_RELAY_HOSTS", previous.hosts);
    resetRelayStateForTests();
    resetRelayRegistryForTests();
  }
}

function fakeStore(options: { learned?: Array<{ host: string; protocol: "imap" | "smtp" }>; accept?: boolean } = {}) {
  const calls: string[] = [];
  const store: RelayRegistryStore = {
    loadLearned() {
      calls.push("load");
      return Promise.resolve(options.learned ?? []);
    },
    learn(host, protocol) {
      calls.push(`learn ${protocol} ${host}`);
      return Promise.resolve(options.accept ?? true);
    },
    record(event) {
      calls.push(`record ${event.route} ${event.outcome}`);
      return Promise.resolve();
    },
  };
  return { store, calls };
}

/** Let fire-and-forget registry work settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

Deno.test("origin refusal text: the measured cases match, the ordinary refusals do not", () => {
  for (
    const text of [
      "NO [ALERT] Authentication failed.",
      "SMTP RCPT TO <a@b.no> rejected: 550 [ACR04] Amazon AWS IP 44.195.26.28 may not use this server.",
      "535 5.7.0 Authentication disabled due to threshold limitation",
      "550 Service refused, please try later. OFR105_103",
      "554 5.7.1 Client host rejected: listed at zen.spamhaus.org",
      "554 5.7.1 - ERROR: Mail refused - <104.28.1.2> blocked - See https://www.spectrum.net/support/internet/understanding-email-error-codes AUP#Out-1130",
      "SMTP MAIL FROM <a@twc.com> refused: 554 5.7.1 <104.28.1.2> blocked AUP#O-1010",
      "SMTP MAIL FROM <a@b.it> refused: 550 5.1.0 <a@b.it> Connessione da 3.239.182.61 temporaneamente rifiutata / Connection from 3.239.182.61 temporarily rejected",
    ]
  ) assert(isOriginRefusalText(text), text);
  for (
    const text of [
      "NO [AUTHENTICATIONFAILED] Authentication failed.",
      "535 5.7.8 Error: authentication failed:",
      "NO [ALERT] Application-specific password required: https://support.google.com/accounts/answer/185833 (Failure)",
      "NO [ALERT] The server details you are using seems incorrect.",
      "SMTP RCPT TO <x@sis.uz> rejected: 550 The account or domain may not exist, they may be blacklisted, or missing the proper dns entries.",
      "SMTP: expected 250, got 554 5.7.1 Message rejected due to content restrictions",
      "554 5.7.1 Message refused as spam AUP#In-1000",
      "SMTP authentication failed: 535 5.7.8 Authentication credentials invalid",
      "AUP#Outlook-1130",
    ]
  ) assert(!isOriginRefusalText(text), text);
});

Deno.test("the web connect form and this runtime use the same refusal patterns", async () => {
  const edge = await Deno.readTextFile(new URL("./relay-registry.ts", import.meta.url));
  const web = await Deno.readTextFile(
    new URL("../../../apps/web/src/lib/email/relay-fallback.ts", import.meta.url),
  );
  const patterns = (source: string) => {
    const start = source.indexOf("const ORIGIN_REFUSAL_PATTERN = new RegExp(");
    const end = source.indexOf("].join(", start);
    assert(start >= 0 && end > start, "ORIGIN_REFUSAL_PATTERN not found");
    return source.slice(start, end).replace(/'/g, '"').replace(/\s+/g, "");
  };
  const alert = (source: string) => /\/\\\[ALERT\\\]\/i\.test\(value\) && !\/[^\n]+\/i\.test\(value\)/.exec(source)?.[0];
  assertEquals(patterns(web), patterns(edge));
  assertEquals(alert(web), alert(edge));
});

Deno.test("a learned host is relayed only once the store accepts it", async () => {
  await withRelay(async () => {
    const refused = fakeStore({ accept: false });
    configureRelayRegistry(refused.store);
    learnRelayHost("imap.mail.yahoo.com", "imap", "network blip");
    await settle();
    assertEquals(isLearnedRelayHost("imap.mail.yahoo.com", "imap"), false);
    assertEquals(relayRouteFor("imap.mail.yahoo.com", "imap"), null);

    const accepted = fakeStore({ accept: true });
    configureRelayRegistry(accepted.store);
    learnRelayHost("SMTP.Telstra.com.", "smtp", "SMTP connect timeout");
    await settle();
    assertEquals(accepted.calls, ["learn smtp smtp.telstra.com"]);
    assertEquals(isLearnedRelayHost("smtp.telstra.com", "smtp"), true);
    assertEquals(isLearnedRelayHost("smtp.telstra.com", "imap"), false, "learned per protocol");
    assertEquals(relayRouteFor("smtp.telstra.com", "smtp"), "learned");
  });
});

Deno.test("the learned list is read at most once per refresh interval", async () => {
  await withRelay(async () => {
    const { store, calls } = fakeStore({ learned: [{ host: "mail.allsimple.net", protocol: "imap" }] });
    configureRelayRegistry(store);
    await refreshLearnedRelayHosts(10_000_000);
    await refreshLearnedRelayHosts(10_000_001);
    assertEquals(calls, ["load"]);
    assertEquals(relayRouteFor("mail.allsimple.net", "imap"), "learned");
  });
});

Deno.test("a store that throws leaves the relay working on its lists", async () => {
  await withRelay(async () => {
    configureRelayRegistry({
      loadLearned: () => Promise.reject(new Error("relation does not exist")),
      learn: () => Promise.reject(new Error("nope")),
      record: () => Promise.reject(new Error("nope")),
    });
    await refreshLearnedRelayHosts(10_000_000);
    learnRelayHost("smtp.telstra.com", "smtp", "x");
    await settle();
    assertEquals(relayRouteFor("smtp.telstra.com", "smtp"), null);
    assertEquals(relayRouteFor("smtp.domeneshop.no", "smtp"), "listed");
    assertEquals(relayRouteFor("imap.orange.fr", "imap"), "listed");
  });
});

Deno.test("smtp: what earns the relay retry", async () => {
  await withRelay(() => {
    const host = "smtp.telstra.com";
    const timeout = new SmtpNotSentError("SMTP connect timeout — smtp.telstra.com:465 did not respond", true);
    assert(shouldRetrySmtpThroughRelay(host, timeout), "a submission port that never answered");
    assert(
      shouldRetrySmtpThroughRelay(
        host,
        new SmtpNotSentError("SMTP RCPT TO <a@b.no> rejected: 550 [ACR04] Amazon AWS IP 1.2.3.4 may not use this server", true),
      ),
      "an envelope refusal that names our address",
    );
    assert(
      shouldRetrySmtpThroughRelay(host, new SmtpAuthError("SMTP authentication failed: 535 5.7.0 Authentication disabled due to threshold limitation")),
      "Telenor's refusal after IMAP accepted the same password",
    );

    assert(
      !shouldRetrySmtpThroughRelay(host, new SmtpNotSentError("SMTP RCPT TO <nobody@b.no> rejected: 550 5.1.1 no such user", false)),
      "a recipient that does not exist",
    );
    assert(
      !shouldRetrySmtpThroughRelay(host, new SmtpNotSentError("SMTP RCPT TO <x@y.z> rejected: 452 4.2.2 mailbox full", true)),
      "an envelope refusal that does not name our address",
    );
    assert(
      !shouldRetrySmtpThroughRelay(host, mailFromRefusal("a@b.no", { code: 550, text: "5.7.1 <a@b.no>... Command rejected", lines: [] })),
      "a MAIL FROM policy refusal that does not name our address",
    );
    assert(
      shouldRetrySmtpThroughRelay(
        host,
        mailFromRefusal("a@b.no", { code: 550, text: "[ACR04] Amazon AWS IP 1.2.3.4 may not use this server", lines: [] }),
      ),
      "a MAIL FROM refusal that names our address",
    );
    assert(
      !mailFromRefusal("a@b.no", { code: 553, text: "5.1.8 sender domain does not exist", lines: [] }).retryable,
      "a MAIL FROM refusal of the sender address itself repeats on every attempt",
    );
    assert(!shouldRetrySmtpThroughRelay(host, new SmtpAuthError("SMTP authentication failed: 535 5.7.8 bad")), "a wrong password");
    assert(!shouldRetrySmtpThroughRelay(host, new Error("after DATA: connection reset")), "possibly delivered");
    assert(
      !shouldRetrySmtpThroughRelay(host, new SmtpNotSentError("invalid peer certificate: Expired", true)),
      "a certificate problem the tunnel would reach unchanged",
    );
    assert(!shouldRetrySmtpThroughRelay("smtp.domeneshop.no", timeout), "already relayed: the failure came through it");

    noteRelayFallbackFailed(host, "smtp");
    assert(!shouldRetrySmtpThroughRelay(host, timeout), "a host whose relay retry just failed is left alone");
  });
});

Deno.test("smtp: no relay configured means no retry through it", () => {
  const previous = Deno.env.get("SMTP_RELAY_URL");
  resetRelayStateForTests();
  Deno.env.delete("SMTP_RELAY_URL");
  try {
    assert(!shouldRetrySmtpThroughRelay("smtp.telstra.com", new SmtpNotSentError("SMTP connect timeout", true)));
  } finally {
    if (previous !== undefined) Deno.env.set("SMTP_RELAY_URL", previous);
    resetRelayStateForTests();
  }
});

Deno.test("smtp: a relayed 465 row is submitted on 587, everything else is untouched", () => {
  const base = { host: "smtp.telstra.com", email: "a@b", password: "p" };
  assertEquals(relayedTransport({ ...base, port: 465, security: "tls" }), { ...base, port: 587, security: "starttls" });
  assertEquals(relayedTransport({ ...base, port: 587, security: "starttls" }), { ...base, port: 587, security: "starttls" });
  const aruba = { ...base, host: "out.postassl.it", port: 465, security: "tls" as const };
  assertEquals(relayedTransport(aruba, false), { ...aruba, port: 587, security: "starttls" }, "465 stays off until the box carries it");
  const bt = { ...aruba, host: "mail.btinternet.com" };
  assertEquals(relayedTransport(bt, true), bt);
  assertEquals(relayedTransport(bt, false), { ...bt, port: 587, security: "starttls" });
  const pec = { ...aruba, host: "smtps.pec.aruba.it" };
  assertEquals(relayedTransport(pec, true), pec);
  assertEquals(relayedTransport(pec, false), pec);
  assertEquals(relayedTransport(aruba, true), aruba, "Aruba Business keeps 465 once the box carries it");
  assertEquals(relayedTransport({ ...base, port: 465, security: "tls" }, true), { ...base, port: 587, security: "starttls" }, "other hosts keep the 587 rule");
});

Deno.test("imap: what earns the relay retry", async () => {
  await withRelay(() => {
    const host = "mail.allsimple.net";
    assert(shouldRetryImapThroughRelay(host, new Error("IMAP response timeout")), "a server that went quiet");
    assert(shouldRetryImapThroughRelay(host, new Error("Connection refused (os error 61)")), "a refused connection");
    assert(
      shouldRetryImapThroughRelay(host, new ImapAuthError("IMAP authentication failed: NO [ALERT] Authentication failed.")),
      "Orange's refusal of a correct password",
    );

    assert(
      !shouldRetryImapThroughRelay(host, new ImapAuthError("IMAP authentication failed: NO [AUTHENTICATIONFAILED] Authentication failed.")),
      "a wrong password",
    );
    assert(!shouldRetryImapThroughRelay(host, new ImapConnectionLimitError("too many connections")), "the account's own sessions");
    assert(!shouldRetryImapThroughRelay(host, new Error("dns error: failed to lookup address information")), "a name that does not resolve");
    assert(!shouldRetryImapThroughRelay(host, new Error("invalid peer certificate: UnknownIssuer")), "a certificate problem");
    assert(!shouldRetryImapThroughRelay("imap.orange.fr", new Error("IMAP response timeout")), "already relayed");
  });
});

Deno.test("imap: nothing after the password went out is retried, except a server that went quiet", async () => {
  await withRelay(() => {
    const host = "exchange.ionos.eu";
    assert(shouldRetryImapThroughRelay(host, new Error("unexpected end of file")), "before the password, a hang-up may be about our address");
    const hungUpAfter = new Error("unexpected end of file");
    markAfterPassword(hungUpAfter);
    assert(failedAfterPassword(hungUpAfter));
    assert(
      !shouldRetryImapThroughRelay(host, hungUpAfter),
      "after it, a hang-up is the server's answer to the password: a retry is a second failed sign-in",
    );
    const resetAfter = new Error("Connection reset by peer (os error 104)");
    markAfterPassword(resetAfter);
    assert(!shouldRetryImapThroughRelay(host, resetAfter), "nor a reset");
    const quietAfter = new Error("IMAP read timeout");
    markAfterPassword(quietAfter);
    assert(shouldRetryImapThroughRelay("imap.gmail.com", quietAfter), "a server that never answered has judged nothing");
    const alertAfter = new ImapAuthError("IMAP authentication failed: NO [ALERT] Authentication failed.");
    markAfterPassword(alertAfter);
    assert(shouldRetryImapThroughRelay("imap.example.net", alertAfter), "a refusal that blames our address still earns it");
  });
});

Deno.test("an IP-literal host never gets the relay retry: the relay's filter refuses it", async () => {
  await withRelay(() => {
    assert(isIpLiteralHost("203.0.113.9"));
    assert(isIpLiteralHost("[2001:db8::1]"));
    assert(isIpLiteralHost("2001:db8::1"));
    assert(!isIpLiteralHost("mail.example.com"));
    assert(!isIpLiteralHost("1.example"));
    assert(!shouldRetryImapThroughRelay("203.0.113.9", new Error("IMAP read timeout")));
    assert(!shouldRetrySmtpThroughRelay("203.0.113.9", new SmtpNotSentError("SMTP connect timeout", true)));
  });
});

Deno.test("a relay that refuses one target is not a relay that is down", () => {
  assert(relayFailureIsRelayDown(new RelayUnavailableError("relay unreachable")));
  assert(!relayFailureIsRelayDown(new RelayTargetRefusedError("relay will not carry 10.0.0.1:993: 403 Filtered")));
  assert(new RelayTargetRefusedError("x") instanceof RelayUnavailableError, "callers that only know the parent still catch it");
  assert(!relayFailureIsRelayDown(new Error("something else")));
});

Deno.test("a 403 from CONNECT is a refused target, a 502 is a relay that cannot carry it", async () => {
  const relay = { host: "relay.test", port: 3128, authorization: null, hostSuffixes: [], relayOnlyHostSuffixes: [] };
  const cannedRelay = (reply: string) => ({
    connect: () => {
      const bytes = new TextEncoder().encode(reply);
      let offset = 0;
      return Promise.resolve({
        remoteAddr: { transport: "tcp", hostname: "91.98.23.184", port: 3128 },
        write: (b: Uint8Array) => Promise.resolve(b.length),
        read: (into: Uint8Array) => {
          if (offset >= bytes.length) return Promise.resolve(null);
          into[0] = bytes[offset++];
          return Promise.resolve(1);
        },
        close: () => {},
      } as unknown as Deno.TcpConn);
    },
  });
  const refused = await connectThroughRelay(
    relay,
    { host: "10.0.0.1", port: 993 },
    cannedRelay("HTTP/1.0 403 Filtered\r\n\r\n"),
  ).catch((err) => err);
  assert(refused instanceof RelayTargetRefusedError, String(refused));
  const down = await connectThroughRelay(
    relay,
    { host: "imap.example.com", port: 993 },
    cannedRelay("HTTP/1.0 502 Bad Gateway\r\n\r\n"),
  ).catch((err) => err);
  assert(down instanceof RelayUnavailableError && !(down instanceof RelayTargetRefusedError), String(down));
});

Deno.test("PEC submission pins the fixed relay without registry learning and preserves TLS", async () => {
  await withRelay(() => {
    const cfg = { host: "SMTPS.PEC.ARUBA.IT.", email: "a@b", password: "p", port: 465, security: "tls" as const };
    assertEquals(smtpSubmissionRoute(cfg).relayMode, "relay");
    assertEquals(relayedTransport(relayOnlyTransport(cfg, () => true), false), cfg);
    assertEquals(smtpSubmissionRoute({ ...cfg, relayMode: "direct" }).relayMode, "direct");
    for (const host of ["smtps.aruba.it", "out.postassl.it", "smtps.pec.aruba.it.example.org"]) {
      assertEquals(smtpSubmissionRoute({ ...cfg, host }).relayMode, undefined);
    }
  });
});
