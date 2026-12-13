// Unit tests for the pure modules: templating, i18n, keys, sessions, throttle.
//   deno test --allow-env --allow-read=../..

import { assert, assertEquals, assertFalse, assertMatch } from "jsr:@std/assert@1";
import { checkCredentials, isSameOrigin, LoginThrottle, readCookie, Sessions } from "./auth.ts";
import { loadConfig } from "./config.ts";
import { html, raw } from "./html.ts";
import { DICTIONARIES, translator } from "./i18n.ts";
import { generateApiKey, hashApiKey, KEY_PATTERN, keyPrefix } from "./keys.ts";

Deno.test("html escapes interpolated values but not nested templates", () => {
  const name = `<script>alert("x")</script>`;
  const out = html`<p title="${name}">${name} ${html`<b>${"&"}</b>`} ${raw("<i>ok</i>")}</p>`.value;
  assertEquals(
    out,
    `<p title="&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;">&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; <b>&amp;</b> <i>ok</i></p>`,
  );
  assertEquals(html`${[1, 2]}${null}${undefined}${false}`.value, "12");
});

Deno.test("every locale defines every English key", () => {
  const keys = Object.keys(DICTIONARIES.en).sort();
  for (const [locale, dict] of Object.entries(DICTIONARIES)) {
    assertEquals(Object.keys(dict).sort(), keys, `locale ${locale}`);
  }
});

Deno.test("no em dash in UI copy", () => {
  for (const [locale, dict] of Object.entries(DICTIONARIES)) {
    for (const [key, value] of Object.entries(dict)) assertFalse(value.includes("—"), `${locale} ${key}`);
  }
});

Deno.test("translator fills placeholders and leaves unknown ones", () => {
  const t = translator("en");
  assertEquals(t("flash.keyRevoked", { name: "ci" }), "Key ci revoked.");
  assertEquals(t("flash.keyRevoked"), "Key {name} revoked.");
});

Deno.test("API keys match the format the MCP server accepts", async () => {
  const key = generateApiKey();
  assertMatch(key, KEY_PATTERN);
  assertEquals(keyPrefix(key), key.slice(0, 8));
  // SHA-256 of "abc", lowercase hex, as the server's hashApiKey produces.
  assertEquals(await hashApiKey("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

Deno.test("sessions verify, expire and resist tampering", async () => {
  let clock = 1_000_000;
  const sessions = new Sessions("pw", () => clock);
  const token = await sessions.issue();
  assert(await sessions.verify(token));
  assertFalse(await sessions.verify(token.slice(0, -1) + (token.endsWith("A") ? "B" : "A")));
  assertFalse(await sessions.verify(`9${token}`));
  assertFalse(await new Sessions("other", () => clock).verify(token), "a new password invalidates sessions");
  clock += 8 * 86_400_000;
  assertFalse(await sessions.verify(token), "expired after 7 days");
  assertFalse(await sessions.verify(undefined));
});

Deno.test("credentials need the right username and a non-empty password", () => {
  assert(checkCredentials("admin", "s3cret", "s3cret"));
  assertFalse(checkCredentials("root", "s3cret", "s3cret"));
  assertFalse(checkCredentials("admin", "nope", "s3cret"));
  assertFalse(checkCredentials("admin", "", ""));
});

Deno.test("login throttle locks after 5 failures for 15 minutes", () => {
  let clock = 0;
  const throttle = new LoginThrottle(5, 15 * 60_000, () => clock);
  for (let i = 0; i < 4; i++) throttle.fail("1.2.3.4");
  assertFalse(throttle.isLocked("1.2.3.4"));
  throttle.fail("1.2.3.4");
  assert(throttle.isLocked("1.2.3.4"));
  assertFalse(throttle.isLocked("5.6.7.8"));
  clock += 15 * 60_000 + 1;
  assertFalse(throttle.isLocked("1.2.3.4"));
  throttle.fail("1.2.3.4");
  assertFalse(throttle.isLocked("1.2.3.4"), "the count restarts after a lock expires");
});

Deno.test("same-origin check uses Sec-Fetch-Site, then Origin", () => {
  const req = (headers: Record<string, string>) => new Request("http://x/", { method: "POST", headers });
  assert(isSameOrigin(req({ "sec-fetch-site": "same-origin" })));
  assertFalse(isSameOrigin(req({ "sec-fetch-site": "cross-site", origin: "https://a.example", host: "a.example" })));
  assert(isSameOrigin(req({ origin: "https://a.example", host: "a.example" })));
  assertFalse(isSameOrigin(req({ origin: "https://evil.example", host: "a.example" })));
  assertFalse(isSameOrigin(req({})));
});

Deno.test("readCookie finds a cookie among others", () => {
  const req = new Request("http://x/", { headers: { cookie: "a=1; mcpe_admin=tok.en.sig; b=2" } });
  assertEquals(readCookie(req, "mcpe_admin"), "tok.en.sig");
  assertEquals(readCookie(req, "missing"), undefined);
});

Deno.test("config normalises the base path and falls back on bad values", () => {
  const env = (values: Record<string, string>) => (k: string) => values[k];
  assertEquals(loadConfig(env({})).basePath, "/admin");
  assertEquals(loadConfig(env({ ADMIN_BASE_PATH: "/tools/admin/" })).basePath, "/tools/admin");
  assertEquals(loadConfig(env({ ADMIN_BASE_PATH: "/" })).basePath, "");
  const bad = loadConfig(env({ ADMIN_LOCALE: "xx", ADMIN_TIMEZONE: "Nowhere/City", ACTIVITY_RETENTION_DAYS: "0" }));
  assertEquals([bad.locale, bad.timeZone, bad.activityRetentionDays], ["en", "UTC", 90]);
});
