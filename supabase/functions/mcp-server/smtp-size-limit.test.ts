import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { advertisedSizeLimit, SmtpMessageTooLargeError, SmtpNotSentError } from "./smtp-client.ts";

Deno.test("advertisedSizeLimit reads the EHLO SIZE line", () => {
  assertEquals(advertisedSizeLimit(["PIPELINING", "SIZE 52428800", "8BITMIME"]), 52428800);
  assertEquals(advertisedSizeLimit(["size 1000"]), 1000);
  assertEquals(advertisedSizeLimit(["SIZE"]), null); // stated without a number
  assertEquals(advertisedSizeLimit(["SIZE 0"]), null); // 0 = no limit
  assertEquals(advertisedSizeLimit(["AUTH PLAIN"]), null);
});

Deno.test("the too-large error says the host's limit in MB and is a not-sent, non-retryable error", () => {
  const err = new SmtpMessageTooLargeError(36 * 1024 * 1024, 25 * 1024 * 1024);
  assertEquals(err instanceof SmtpNotSentError, true);
  assertEquals(err.retryable, false);
  assertStringIncludes(err.message, "up to 25 MB");
  assertStringIncludes(err.message, "36 MB");
  assertStringIncludes(new SmtpMessageTooLargeError(30 * 1024 * 1024, null).message, "552 5.3.4");
});
