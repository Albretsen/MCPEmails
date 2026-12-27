import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { classifyReadError, contactSearchAudit } from "./search-audit.ts";
const both = { mail: true, directory: true };
const hit = {
  status: "fulfilled",
  value: { hits: ["private"], capped: false },
} as const;
const failed = { status: "rejected", reason: new Error("private") } as const;
Deno.test("mixed search distinguishes matches from partial reads without recording content", () => {
  assertEquals(
    contactSearchAudit("all", both, [hit, failed], false, {
      contacts: [],
      partial: true,
      unavailable: true,
      failure: "dav_auth",
    }),
    {
      phase: "contact_search",
      requested: "all",
      mail: "partial",
      mail_match: true,
      address_book: "failed",
      book_match: false,
      book_failure: "dav_auth",
    },
  );
  assertEquals(classifyReadError(failed.reason), "provider");
});
Deno.test("skipped, unavailable and empty sources are distinct", () => {
  const book = { contacts: ["private"], partial: false, unavailable: false };
  assertEquals(
    contactSearchAudit(
      "address_book",
      { mail: false, directory: true },
      [],
      false,
      book,
    ),
    {
      phase: "contact_search",
      requested: "address_book",
      mail: "skipped",
      mail_match: false,
      address_book: "ok",
      book_match: true,
    },
  );
  assertEquals(
    contactSearchAudit(undefined, both, [], false, null).address_book,
    "none",
  );
  assertEquals(
    contactSearchAudit(undefined, both, [], false, { ...book, contacts: [] })
      .address_book,
    "ok",
  );
  assertEquals(
    contactSearchAudit(
      "mail",
      { mail: true, directory: false },
      [failed],
      false,
      null,
    ).mail,
    "failed",
  );
});
