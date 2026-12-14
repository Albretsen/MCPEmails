import { assertEquals } from "jsr:@std/assert@1";
import { DispatchTickBudget, REQUEUE_WINDOW_MS, staleSendingVerdict } from "./dispatch-budget.ts";

Deno.test("the budget stops at the first limit reached and stays stopped", () => {
  let t = 0;
  const b = new DispatchTickBudget({ handoffs: 2, rows: 10, wallMs: 1000 }, () => t);
  assertEquals(b.canStart(), true);
  b.noteRowStarted();
  b.noteHandoff();
  assertEquals(b.canStart(), true);
  b.noteHandoff();
  assertEquals(b.canStart(), false);
  assertEquals(b.stopReason, "handoffs");
  t = 5000;
  assertEquals(b.canStart(), false);
  assertEquals(b.stopReason, "handoffs");
});

Deno.test("the budget stops on wall clock", () => {
  let t = 0;
  const b = new DispatchTickBudget({ handoffs: 9, rows: 9, wallMs: 1000 }, () => t);
  assertEquals(b.canStart(), true);
  t = 1000;
  assertEquals(b.canStart(), false);
  assertEquals(b.summary().stop, "wall");
});

Deno.test("an interrupted row: handed off fails, not handed off is requeued within the window", () => {
  const now = Date.parse("2026-12-13T12:00:00Z");
  assertEquals(staleSendingVerdict({ handed_off_at: "2026-12-13T11:40:00Z", send_at: "2026-12-13T11:39:00Z" }, now), "fail_may_have_sent");
  assertEquals(staleSendingVerdict({ handed_off_at: null, send_at: "2026-12-13T11:39:00Z" }, now), "requeue");
  assertEquals(staleSendingVerdict({ handed_off_at: null, send_at: new Date(now - REQUEUE_WINDOW_MS - 1).toISOString() }, now), "fail_not_sent");
  assertEquals(staleSendingVerdict({ send_at: "garbage" }, now), "fail_not_sent");
});
