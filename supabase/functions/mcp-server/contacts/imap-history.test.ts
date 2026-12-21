import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { contactHistory } from "./imap-history.ts";

Deno.test("IMAP contact history includes Sent, deduplicates copies and falls back to Inbox", async () => {
  let folder = "";
  const client = {
    selectMailbox(name: string) {
      folder = name;
      return Promise.resolve();
    },
    listMailboxes() {
      return Promise.resolve([{
        name: "Gesendet",
        delimiter: "/",
        flags: ["\\Sent"],
      }]);
    },
    uidSearch() {
      return Promise.resolve(folder === "INBOX" ? [1] : [1, 2]);
    },
    fetchSummaries(ids: number[]) {
      return Promise.resolve(ids.map((uid) => ({
        uid,
        hasAttachments: false,
        preview: "",
        flags: [],
        envelope: {
          from: [],
          to: [],
          subject: "",
          date: "2026-12-0" + uid,
          messageId: "msg" + uid,
        },
      })));
    },
  };
  const all = await contactHistory(
    client,
    "ALL",
    10,
    () => Promise.resolve(null),
  );
  assertEquals(folder, "Gesendet");
  assertEquals(all.summaries.map((s) => s.uid), [2, 1]);
  assertEquals(all.capped, false);
  const limited = await contactHistory(
    client,
    "ALL",
    1,
    () => Promise.resolve("Custom"),
  );
  assertEquals(folder, "Custom");
  assertEquals(limited.summaries.map((s) => s.uid), [2]);
  assertEquals(limited.capped, true);
  client.listMailboxes = () => Promise.reject(new Error("unavailable"));
  const partial = await contactHistory(
    client,
    "ALL",
    10,
    () => Promise.resolve(null),
  );
  assertEquals(partial.summaries.map((s) => s.uid), [1]);
  assertEquals(partial.capped, true);
});
