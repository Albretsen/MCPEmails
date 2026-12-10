// SMTP OAuth sign-in (Yahoo / AOL "Sign in with Yahoo", MCPE-20): the
// exchange SmtpSession.authOAuth sends, against a scripted fake connection.
import { assertEquals } from "jsr:@std/assert@1";
import { SmtpSession } from "./smtp-client.ts";

/** A Deno.Conn stand-in that answers each written line with the next scripted reply. */
function scriptedConn(replies: string[]) {
  const written: string[] = [];
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  let pending: Uint8Array | null = null;
  const conn = {
    write(bytes: Uint8Array): Promise<number> {
      written.push(dec.decode(bytes));
      const next = replies.shift();
      pending = next === undefined ? null : enc.encode(next);
      return Promise.resolve(bytes.length);
    },
    read(buf: Uint8Array): Promise<number | null> {
      if (!pending) return Promise.resolve(null);
      const n = Math.min(buf.length, pending.length);
      buf.set(pending.subarray(0, n));
      pending = pending.length > n ? pending.subarray(n) : null;
      return Promise.resolve(n);
    },
    close() {},
  };
  return { conn: conn as unknown as Deno.Conn, written };
}

Deno.test("authOAuth sends OAUTHBEARER inline and returns the 235", async () => {
  const { conn, written } = scriptedConn(["235 2.7.0 Accepted\r\n"]);
  const reply = await new SmtpSession(conn).authOAuth("OAUTHBEARER", "me@yahoo.com", "tok", "smtp.mail.yahoo.com", 465);
  assertEquals(reply.code, 235);
  assertEquals(written.length, 1);
  const [verb, mech, b64] = written[0].trim().split(" ");
  assertEquals([verb, mech], ["AUTH", "OAUTHBEARER"]);
  assertEquals(atob(b64), "n,a=me@yahoo.com,\x01host=smtp.mail.yahoo.com\x01port=465\x01auth=Bearer tok\x01\x01");
});

Deno.test("a refused token answers the 334 error challenge with ^A and returns the final 535", async () => {
  const { conn, written } = scriptedConn([
    `334 ${btoa('{"status":"invalid_token"}')}\r\n`,
    "535 5.7.8 Authentication failed\r\n",
  ]);
  const reply = await new SmtpSession(conn).authOAuth("XOAUTH2", "me@aol.com", "tok", "smtp.aol.com", 465);
  assertEquals(reply.code, 535);
  assertEquals(written[1], "AQ==\r\n");
});
