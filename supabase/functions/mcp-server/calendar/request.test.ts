import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { CalendarError, operationCode, request } from "./request.ts";
import { submit } from "../contacts/write-model.ts";

Deno.test("provider error categories contain no provider messages or identifiers", async () => {
  for (
    const [method, status, category] of [
      ["GET", 401, "access"],
      ["PATCH", 412, "conflict"],
      ["GET", 503, "provider"],
      ["DELETE", 503, "unknown_outcome"],
      ["POST", 400, "access"],
    ] as const
  ) {
    const body = method === "POST"
      ? new URLSearchParams({ grant_type: "refresh_token" })
      : undefined;
    const error = await assertRejects(
      () =>
        request(
          "https://example.invalid/private",
          { method, body },
          async () => new Response("private", { status }),
        ),
      CalendarError,
    );
    assertEquals(operationCode("calendar", error), "calendar_" + category);
  }
  assertEquals(
    operationCode("contacts", new Error("private")),
    "contacts_error",
  );
  for (const reason of ["expired", "access", "approval", "conflict"] as const) {
    assertEquals(
      operationCode("contacts", new CalendarError("private", reason)),
      "contacts_" + reason,
    );
  }
});
Deno.test("lost write acknowledgements remain uncertain and never retry", async () => {
  let attempts = 0;
  const lost = async () => {
    attempts++;
    throw new Error("private");
  };
  const error = await assertRejects(() => submit(lost), CalendarError);
  assertEquals(operationCode("contacts", error), "contacts_unknown_outcome");
  const interrupted = await assertRejects(
    () =>
      request("https://example.invalid/token-event", { method: "PUT" }, lost),
    CalendarError,
  );
  assertEquals(
    operationCode("calendar", interrupted),
    "calendar_unknown_outcome",
  );
  assertEquals(attempts, 2);
});
