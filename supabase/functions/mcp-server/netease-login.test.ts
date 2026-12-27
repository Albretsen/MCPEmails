import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { ImapAuthError, ImapClient, ImapConnectionLimitError } from "./imap-client.ts";
import { isThrottledNeteaseLogin } from "./netease-login.ts";

const HOST = "imaphz.qiye.163.com";
const yes = () => Promise.resolve(true);
const no = () => Promise.resolve(false);

Deno.test("a bare NetEase login error on a mailbox that just signed in is throttling", async () => {
  assertEquals(await isThrottledNeteaseLogin(HOST, "LOGIN Login error", yes), true);
  assertEquals(await isThrottledNeteaseLogin("IMAP.163.com.", "Login error", yes), true);
});

Deno.test("without a recent sign-in, or when the lookup fails, it stays a refused password", async () => {
  assertEquals(await isThrottledNeteaseLogin(HOST, "LOGIN Login error", no), false);
  assertEquals(await isThrottledNeteaseLogin(HOST, "LOGIN Login error", undefined), false);
  assertEquals(await isThrottledNeteaseLogin(HOST, "LOGIN Login error", () => Promise.reject(new Error("db"))), false);
});

Deno.test("other hosts and refusals that name the password never ask", async () => {
  let asked = 0;
  const ask = () => (asked++, Promise.resolve(true));
  for (const text of ["LOGIN Login error password error", "[AUTHENTICATIONFAILED] LOGIN Login error", "LOGIN Unsafe Login"]) {
    assertEquals(await isThrottledNeteaseLogin(HOST, text, ask), false, text);
  }
  for (const host of ["imap.gmail.com", "imap.163.com.example.org", "not163.com"]) {
    assertEquals(await isThrottledNeteaseLogin(host, "LOGIN Login error", ask), false, host);
  }
  assertEquals(asked, 0);
});

/** Run the real greeting and login against a server that refuses every login the way NetEase does. */
function refusedLogin(signedInRecently: () => Promise<boolean>): Promise<unknown> {
  const inbound: number[] = [...new TextEncoder().encode("* OK [CAPABILITY IMAP4rev1 SASL-IR AUTH=PLAIN] ready\r\n")];
  const conn = {
    write(p: Uint8Array) {
      const tag = new TextDecoder().decode(p).split(" ")[0];
      inbound.push(...new TextEncoder().encode(`${tag} NO LOGIN Login error\r\n`));
      return Promise.resolve(p.length);
    },
    read(p: Uint8Array) {
      if (inbound.length === 0) return Promise.resolve(null);
      const chunk = inbound.splice(0, p.length);
      p.set(chunk);
      return Promise.resolve(chunk.length);
    },
    close() {},
  };
  const holder = ImapClient as unknown as {
    new (conn: unknown, host: string): ImapClient;
    greetAndLogin(...args: unknown[]): Promise<unknown>;
  };
  const cfg = { host: HOST, port: 993, email: "owner@example.com", password: "x", signedInRecently };
  return holder.greetAndLogin(new holder(conn, HOST), conn, cfg, null, 0);
}

Deno.test("the login path retries a throttled mailbox and still reports a wrong password", async () => {
  await assertRejects(() => refusedLogin(yes), ImapConnectionLimitError, "Login error");
  await assertRejects(() => refusedLogin(no), ImapAuthError, "Login error");
});
