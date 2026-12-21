import { assert, assertEquals, assertRejects, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { gmailInvoiceIndexes, gmailInvoicePage, invoiceEmail, outlookInvoicePage } from "./invoice-providers.ts";
import { classifyInvoice, documentKind, invoiceFilename, invoiceMedia } from "./invoice-classifier.ts";
import {
  type InvoiceMailbox,
  invoiceUidOrder,
  performInvoiceOperation,
  scanInvoicePage,
} from "./invoice-collection.ts";
import { SEND_MAX_BYTES } from "./file-limits.ts";

const text = "Invoice\nInvoice number: A-102\nBill to: Demo Widgets AS\nInvoice date: 2026-10-13\nTotal: NOK 1 203,50";
const evidence = { text, subject: "Invoice", filename: "invoice.pdf", company: "Demo Widgets AS", verified: true };

Deno.test("only a complete, verified, unambiguous company invoice is automatic", () => {
  assertEquals(classifyInvoice(evidence), {
    kind: "invoice",
    number: "A-102",
    issueDate: "2026-10-13",
    amount: "1 203,50",
    currency: "NOK",
    confident: true,
    reason: "matched",
  });
  for (
    const [input, reason] of [
      [{ verified: false }, "unverified_sender"],
      [{ company: "Widgets AS" }, "company_mismatch"],
      [{ company: "" }, "company_missing"],
      [{ text: "" }, "incomplete"],
      [{ text: text.replace("2026-10-13", "2026-02-30") }, "incomplete"],
      [{ text: text + "\nInvoice number: A-103" }, "incomplete"],
      [{ text: text + "\nTotal: USD 155.00" }, "incomplete"],
      [{ text: text.replace("NOK", "") }, "incomplete"],
      [{ approvalRequired: true }, "approval_required"],
      [{ obstacle: "locked" }, "locked"],
    ] as const
  ) {
    const c = classifyInvoice({ ...evidence, ...input });
    assertEquals(c?.reason, reason);
    assertEquals(c?.confident, false);
  }
  for (
    const subject of [
      "Payment reminder",
      "Pro forma invoice",
      "Order confirmation",
      "Purring",
      "Angebot",
      "Payroll payslip",
    ]
  ) {
    assertEquals(classifyInvoice({ ...evidence, subject }), null);
  }
});

Deno.test("regional document detection and decimal separators", () => {
  for (
    const label of [
      "Invoice",
      "Faktura",
      "Rechnung",
      "Factura",
      "Facture",
      "Fattura",
      "Fatura",
      "請求書",
      "发票",
      "청구서",
    ]
  ) {
    assertEquals(documentKind(label), "invoice");
  }
  for (const label of ["Credit note", "Kreditnota", "Gutschrift", "Avoir"]) assertEquals(documentKind(label), "credit");
  for (const label of ["Receipt", "Kvittering", "Quittung", "Recibo", "Reçu"]) {
    assertEquals(documentKind(label), "receipt");
  }
  const nordic = classifyInvoice({
    ...evidence,
    text: "Faktura\nFakturanr. 20301\nKunde: Demo Widgets AS\nFakturadato 20.11.2026\nÅ betale 1.209,60 NOK",
  });
  assert(nordic?.confident);
  assertEquals(nordic.amount, "1.209,60");
  const german = classifyInvoice({
    ...evidence,
    text:
      "Rechnung\nRechnungsnummer: 20301\nRechnung an: Demo Widgets AS\nRechnungsdatum 20.11.2026\nGesamtbetrag 1.209,60 €",
  });
  assert(german?.confident);
  assertEquals(german.currency, "EUR");
});

Deno.test("media checks use bytes and strip malicious filenames", () => {
  assertEquals(invoiceMedia(new TextEncoder().encode("<script>")), null);
  assertEquals(invoiceMedia(new Uint8Array([255, 216, 255]))?.contentType, "image/jpeg");
  assertEquals(invoiceMedia(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]))?.contentType, "image/png");
  assertEquals(invoiceFilename("../foo\r\nX-A:a.html", "pdf"), "_foo_X-A_a.pdf");
});

const scan = { since: "2026-10-01T00:00:00Z", until: "2026-10-31T23:59:59Z", company: evidence.company };
const message = {
  id: "m",
  date: "2026-10-14T12:00:00Z",
  subject: "Invoice",
  sender: "info@example.test",
  hasAttachments: true,
};
const entry = { index: 0, filename: "invoice.pdf", mime_type: "application/pdf", size_bytes: 25 };
const pdf = "%PDF-1.7\nsynthetic";
function mailbox(overrides: Partial<InvoiceMailbox> = {}): InvoiceMailbox {
  return {
    email: "account@example.test",
    approvalRequired: false,
    verified: () => Promise.resolve(true),
    search: () => Promise.resolve({ messages: [message], more: false }),
    readBody: () => Promise.resolve({ sender: message.sender, subject: message.subject, text: null, reply: false }),
    attachments: () => Promise.resolve({ manifest: [entry], load: () => Promise.resolve(btoa(pdf)) }),
    extract: () => Promise.resolve({ text, truncated: false, outcome: "ok", warnings: [] }),
    decode: (s) => new TextEncoder().encode(atob(s)),
    deliver: () => Promise.reject(new Error("unexpected delivery")),
    ...overrides,
  };
}

Deno.test("multiple file cursor continues within a message without missing or duplicating files", async () => {
  const box = mailbox({
    attachments: () =>
      Promise.resolve({
        manifest: Array.from({ length: 9 }, (_, index) => ({ ...entry, index })),
        load: (n) => Promise.resolve(btoa(pdf + n)),
      }),
  });
  const page = await scanInvoicePage(box, scan);
  assert(page.cursor);
  const next = await scanInvoicePage(box, { ...scan, cursor: page.cursor });
  assertEquals(next.cursor, null);
  assertEquals([page.scannedMessages, next.scannedMessages], [0, 1]);
  const items = page.items.concat(next.items);
  assertEquals(items.length, 9);
  assertEquals(new Set(items.map((d) => d.hash)).size, 9);
  assertEquals(new Set(items.map((d) => d.attachmentId)).size, 9);
  assert(!JSON.stringify(items).includes("Bill to"));
  await assertRejects(() => scanInvoicePage(box, { ...scan, cursor: "-1" }));
});

Deno.test("do not fetch outside period, self-sends, portals, unsupported or oversized attachments", async () => {
  const box = mailbox({
    search: () =>
      Promise.resolve({
        messages: [
          { ...message, date: "2025-01-01" },
          { ...message, sender: "account@example.test" },
          { ...message, hasAttachments: false },
          { ...message, id: "large" },
        ],
        more: false,
      }),
    attachments: (id) => {
      assertEquals(id, "large");
      return Promise.resolve({
        manifest: [{ ...entry, size_bytes: SEND_MAX_BYTES + 1 }, {
          ...entry,
          index: 1,
          filename: "invoice.exe",
          mime_type: "application/octet-stream",
        }],
        load: () => Promise.reject(new Error("unwanted download")),
      });
    },
  });
  const page = await scanInvoicePage(box, scan);
  assertEquals(page.scannedMessages, 4);
  assertEquals(page.dismissedPortalIds, []);
  assertEquals(page.items.map((i) => i.reason), ["too_large"]);
  assert(page.items.every((i) => !i.attachmentId && !i.confident));
});

Deno.test("failed authentication, password-protected and scanned PDFs are held", async () => {
  const unverifiable = mailbox({ verified: () => Promise.reject(new Error("unavailable")) });
  assertEquals((await scanInvoicePage(unverifiable, scan)).items[0].reason, "unverified_sender");
  const locked = mailbox({
    extract: () => Promise.resolve({ outcome: "failed", warnings: ["password-protected"], text: "", truncated: false }),
  });
  assertEquals((await scanInvoicePage(locked, scan)).items[0].reason, "locked");
  const scanned = mailbox({
    extract: () => Promise.resolve({ outcome: "empty", warnings: [], text: "", truncated: false }),
  });
  assertEquals((await scanInvoicePage(scanned, scan)).items[0].reason, "image");
});

Deno.test("download and all delivery paths pin bytes, respect approval, and pass one file only", async () => {
  const sent: string[] = [];
  const box = mailbox({
    deliver: (file, d) => {
      assertEquals(new TextDecoder().decode(file.bytes), pdf);
      sent.push(d.type);
      return Promise.resolve();
    },
  });
  const source = (await scanInvoicePage(box, scan)).items[0];
  const read = await performInvoiceOperation(box, { operation: "read", source });
  assertEquals(await read.text(), pdf);
  assertEquals(read.headers.get("cache-control"), "no-store");
  for (const type of ["email", "google_drive", "onedrive"]) {
    const args = { operation: "deliver", source, destination: { type, value: "demo" } };
    assertEquals(
      (await performInvoiceOperation(box, { ...args, source: { ...source, hash: "0".repeat(64) } })).status,
      409,
    );
    assertEquals((await performInvoiceOperation({ ...box, approvalRequired: true }, args)).status, 403);
    assertEquals(
      (await performInvoiceOperation({ ...box, approvalRequired: true }, { ...args, manual: true })).status,
      204,
    );
  }
  assertEquals(sent, ["email", "google_drive", "onedrive"]);
});

Deno.test("flattened PDF fields match only a complete recipient and an explicit issue date", () => {
  for (
    const sample of [
      "Invoice number: XX-501 Date of issue December 12, 2026 Bill to Demo Widgets AS Amount due EUR 250.00",
      "Tax Invoice Bill to: Demo Widgets AS Invoice # A220 Invoice date 12/23/2026 Total due GBP 120.00",
      "Faktura Kunde Demo Widgets AS Fakturanr 520101 Fakturadato 20.04.2026 Å betale 1 250,00 NOK",
      "Rechnung Rechnung an Demo Widgets AS Rechnungsnummer: DE-77 Rechnungsdatum: 20.01.2026 Gesamtbetrag: 123,00 €",
      "Invoice # INV-322 Billing department\nInvoice date 11 Dec 2026\nBill to\nDemo Widgets AS\nAmount due 10.25 USD",
    ]
  ) {
    const result = classifyInvoice({ ...evidence, text: sample });
    assert(result?.confident, sample + " " + JSON.stringify(result));
  }
  for (
    const sample of [
      text + "\nBill to: Another Company",
      text.replace("Demo Widgets AS", "Demo Widgets AS Consulting"),
      text.replace("Invoice date", "Due date"),
      text.replace("Invoice date", "Payment date"),
      text.replace("2026-10-13", "February 30, 2026"),
      text.replace("NOK", "$"),
      text.replace("Bill to", "Supplier"),
    ]
  ) {
    assert(!classifyInvoice({ ...evidence, text: sample })?.confident, sample);
  }
});

Deno.test("a real locally parsed PDF travels from mailbox to typed invoice with the original hash", async () => {
  const { makePdf } = await import("./extract/test-fixtures.ts");
  const { runLocal } = await import("./extract/service.ts");
  const { sha256Hex } = await import("./cloud-save.ts");
  const line = "Invoice # INV-325 Bill to Demo AS Invoice date 2026-10-13 Total NOK 230";
  const fixture = makePdf(Array.from(new TextEncoder().encode(line), (b) => b.toString(16).padStart(2, "0")).join(""));
  // Fit the complete line on the fixture page without changing stream length.
  const bytes = new TextEncoder().encode(new TextDecoder().decode(fixture).replace("18 Tf", "10 Tf"));
  const box = mailbox({
    decode: () => bytes,
    extract: (file) =>
      runLocal(
        file.bytes,
        file.filename,
        file.contentType,
        async () => (await import("npm:unpdf@2.2.2")) as unknown as import("./extract/types.ts").PdfLib,
      ),
  });
  const result = (await scanInvoicePage(box, { ...scan, company: "Demo AS" })).items[0];
  assertEquals(result?.number, "INV-325");
  assertEquals(result?.confident, true);
  assertEquals(result?.hash, await sha256Hex(bytes));
});

Deno.test("regional currency symbols require a matching code and payment terms do not change the document kind", () => {
  for (
    const [value, currency] of [
      ["$99.00 USD", "USD"],
      ["$99.00 CAD", "CAD"],
      ["£99.00 GBP", "GBP"],
      ["¥99 JPY", "JPY"],
      ["kr 99,00 NOK", "NOK"],
    ]
  ) {
    const c = classifyInvoice({ ...evidence, text: text.replace("NOK 1 203,50", value) + "\nDue upon receipt" });
    assertEquals(c?.kind, "invoice");
    assertEquals(c?.currency, currency);
    assert(c?.confident);
  }
  for (const value of ["$99.00", "$99.00 GBP", "¥99", "£99.00 USD", "kr 99,00"]) {
    assert(!classifyInvoice({ ...evidence, text: text.replace("NOK 1 203,50", value) })?.confident);
  }
});

Deno.test("body invoices produce deterministic review PDFs with typed fields only and never auto-deliver", async () => {
  const { runLocal } = await import("./extract/service.ts");
  const { sha256Hex } = await import("./cloud-save.ts");
  const m = { ...message, hasAttachments: false, supplier: "Example   Billing" };
  const mail = {
    sender: m.sender,
    subject: m.subject,
    text: text + "\nPrivate note (unrelated)\nhttps://example.test",
    reply: false,
  };
  const sent: string[] = [];
  const box = mailbox({
    search: () => Promise.resolve({ messages: [m], more: false }),
    readBody: () => Promise.resolve(mail),
    attachments: () => Promise.reject(new Error("must never read attachments")),
    async deliver(file, dest) {
      assertEquals(file.contentType, "application/pdf");
      assertEquals(file.hash, await sha256Hex(file.bytes));
      sent.push(dest.type);
    },
  });
  const [source] = (await scanInvoicePage(box, scan)).items;
  assertEquals(source.reason, "email_body");
  assertEquals(source.supplier, "Example Billing");
  assertEquals(source.confident, false);
  assertEquals(source.attachmentId, "body");
  const request = { operation: "read", source };
  const file = await performInvoiceOperation(box, request);
  const bytes = new Uint8Array(await file.arrayBuffer());
  assertEquals(source.hash, await sha256Hex(bytes));
  const parsed = await runLocal(
    bytes,
    source.filename,
    source.contentType,
    async () => (await import("npm:unpdf@2.2.2")) as unknown as import("./extract/types.ts").PdfLib,
  );
  assertEquals(parsed.outcome, "ok");
  for (const value of ["Invoice summary", m.sender, "A-102", "2026-10-13", "1 203,50 NOK"]) {
    assert(parsed.text.includes(value), value);
  }
  for (const hidden of ["Private note", "unrelated", "https://", "Demo Widgets AS"]) {
    assert(!parsed.text.includes(hidden));
  }
  for (const type of ["email", "google_drive", "onedrive"]) {
    const delivery = { operation: "deliver", source, destination: { type, value: "Invoices" } };
    assertEquals((await performInvoiceOperation(box, delivery)).status, 403);
    assertEquals((await performInvoiceOperation(box, { ...delivery, manual: true })).status, 204);
  }
  assertEquals(sent, ["email", "google_drive", "onedrive"]);
  mail.text = text.replace("A-102", "A-103");
  assertEquals((await performInvoiceOperation(box, request)).status, 409);
  assertEquals((await performInvoiceOperation(box, { ...request, operation: "deliver", manual: true })).status, 409);
});

Deno.test("email summaries reject threads, mixed documents, incomplete mail and non-invoice text", async () => {
  const { bodyInvoice } = await import("./invoice-body.ts");
  const src = { sender: message.sender, subject: "Invoice A-102", text, reply: false };
  for (
    const change of [
      { subject: "Re: Invoice A-102" },
      { subject: "Fwd: Invoice" },
      { subject: "Invoice reminder" },
      { text: "See your invoice online" },
      { text: "Please call about the issue" },
      { reply: true },
      { text: "> " + text },
      { text: "---------- Forwarded message ---------\n" + text },
      { text: text + "\nOn Friday, Sam wrote:\n> Something private" },
      { text: text + "\nInvoice No. A-107" },
      { text: text + "\nTotal USD 5.00" },
      { html: "<blockquote>Prior conversation</blockquote>" },
      { sender: "test@test() Tj ET\n" },
    ]
  ) assertEquals(await bodyInvoice({ ...src, ...change }), null);
});

Deno.test("generic scans with no filename hints are eligible for local OCR without enabling delivery", async () => {
  const large = new Uint8Array(90_000);
  large.set([255, 216, 255]);
  const files = ["photo.jpg", "logo.png", "small.jpg"];
  const box = mailbox({
    search: () => Promise.resolve({ messages: [{ ...message, subject: "Documents" }], more: false }),
    attachments: () =>
      Promise.resolve({
        manifest: files.map((filename, index) => ({
          index,
          filename,
          mime_type: "image/jpeg",
          size_bytes: index === 2 ? 1200 : large.length,
        })),
        load: (index) => {
          assertEquals(index, 0);
          return Promise.resolve("sample");
        },
      }),
    decode: () => large,
  });
  const page = await scanInvoicePage(box, scan);
  assertEquals(page.items.length, 1);
  assertEquals(page.items[0].reason, "image");
  assertEquals(page.items[0].kind, "unknown");
  assertEquals(page.items[0].confident, false);
  const attempt = await performInvoiceOperation(box, {
    operation: "deliver",
    source: page.items[0],
    destination: { type: "email", value: "office@example.test" },
  });
  assertEquals(attempt.status, 403);
});

Deno.test("IMAP pagination resumes in UID order across reverse FETCH responses and body-only messages", async () => {
  const uids = [9, 8, 7, 6, 5, 4, 3, 2, 1];
  const box = mailbox({
    search: (_since, _until, limit, offset) => {
      const page = uids.slice(offset, offset + limit);
      const rows = [...page].reverse().map((uid) => ({ ...message, uid, id: String(uid), hasAttachments: false }));
      return Promise.resolve({ messages: invoiceUidOrder(page, rows), more: false });
    },
    readBody: (id) =>
      Promise.resolve({
        sender: message.sender,
        subject: message.subject,
        text: text.replace("A-102", "A-10" + id),
        reply: false,
      }),
  });
  const first = await scanInvoicePage(box, scan);
  assert(first.cursor);
  const last = await scanInvoicePage(box, { ...scan, cursor: first.cursor });
  assertEquals(last.cursor, null);
  assertEquals([...first.items, ...last.items].map((item) => item.messageId), uids.map(String));
  await assertRejects(async () => invoiceUidOrder([1, 2], [{ uid: 2 }]), Error, "incomplete_search");
});

Deno.test("oversize IMAP mail never loads into memory or blocks subsequent invoices", async () => {
  const reads: string[] = [];
  const rows = [83, 15, 12].map((mb) => ({ ...message, id: String(mb), wireBytes: mb * 1024 * 1024 }));
  const box = mailbox({
    search: (_since, _until, _limit, offset) => Promise.resolve({ messages: rows.slice(offset), more: false }),
    attachments: (id) => {
      reads.push(id);
      return Promise.resolve({ manifest: [entry], load: () => Promise.resolve(btoa(pdf)) });
    },
  });
  const page = await scanInvoicePage(box, scan);
  assertEquals(page.items[0].reason, "too_large");
  assertEquals(page.items[0].attachmentId, "");
  assertEquals(page.cursor, "2:0");
  const last = await scanInvoicePage(box, { ...scan, cursor: page.cursor! });
  assertEquals(last.cursor, null);
  assertEquals(reads, ["15", "12"]);
});

Deno.test("Outlook follows opaque nextLink past 1000 records and resumes a split message on the final page", async () => {
  const calls: number[] = [];
  const get = (path: string) => {
    const url = new URL(path, "https://graph.microsoft.com");
    const start = Number(url.searchParams.get("$skip") ?? 0);
    calls.push(start);
    if (!start) {
      assertEquals(url.pathname, "/me/mailFolders/inbox/messages");
      assertEquals(
        url.searchParams.get("$filter"),
        "receivedDateTime ge 2026-10-01T00:00:00.000Z and receivedDateTime lt 2026-10-31T23:59:59.001Z",
      );
      assertEquals(url.searchParams.get("$orderby"), "receivedDateTime desc");
      assert(!url.searchParams.get("$select")?.includes("body"));
    }
    const size = start === 0 ? 8 : Math.min(50, 1010 - start);
    const next = start + size;
    return Promise.resolve(Response.json({
      value: Array.from({ length: size }, (_, i) => ({
        id: "message-" + (start + i),
        subject: "order",
        receivedDateTime: message.date,
        from: { emailAddress: { address: message.sender } },
        hasAttachments: start + i === 1009,
      })),
      "@odata.nextLink": next >= 1010
        ? undefined
        : "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?$skip=" + next,
    }));
  };
  const box = mailbox({
    search: (...args) => outlookInvoicePage(get, ...args),
    attachments: (id) => {
      assertEquals(id, "message-1009");
      return Promise.resolve({
        manifest: Array.from({ length: 8 }, (_, index) => ({ ...entry, index })),
        load: (n) => Promise.resolve(btoa(pdf + n)),
      });
    },
  });
  const ids = [];
  let cursor: string | undefined;
  do {
    assert(calls.length < 25);
    const result = await scanInvoicePage(box, { ...scan, cursor });
    ids.push(...result.items.map((x) => x.attachmentId));
    cursor = result.cursor ?? undefined;
  } while (cursor);
  assertEquals(calls.slice(-2), [1008, 1008]);
  assertEquals(ids, ["0", "1", "2", "3", "4", "5", "6", "7"]);
  await assertRejects(
    () => scanInvoicePage(box, { ...scan, cursor: "0:0:https://wrong.test/foo" }),
    Error,
    "invalid_cursor",
  );
});

Deno.test("Gmail pages use exact INBOX scope, bounded MIME structure, opaque tokens and fatal metadata failures", async () => {
  const parse = (email: string) => ({ email, name: "Supplier" });
  const token = "two:page+/=";
  const get = (path: string) => {
    const url = new URL("https://example.test/messages" + path);
    if (path.startsWith("?")) {
      assertEquals(url.searchParams.get("labelIds"), "INBOX");
      assertEquals(
        url.searchParams.get("q"),
        "after:" + (Date.parse(scan.since) / 1000 - 1) + " before:" + (Date.parse(scan.until) / 1000 + 1),
      );
      const continuation = url.searchParams.get("pageToken");
      if (continuation) assertEquals(continuation, token);
      return Promise.resolve(Response.json({
        messages: continuation ? Array.from({ length: 7 }, (_, i) => ({ id: String(i) })) : [{ id: "first" }],
        nextPageToken: continuation ? undefined : token,
      }));
    }
    assertEquals(url.searchParams.get("format"), "full");
    assert(!url.searchParams.get("fields")?.includes("body"));
    return Promise.resolve(Response.json({
      id: url.pathname.split("/").pop(),
      internalDate: String(Date.parse(message.date)),
      payload: { headers: [{ name: "From", value: message.sender }], parts: [{ mimeType: "multipart/related" }] },
    }));
  };
  const box = mailbox({ search: (...args) => gmailInvoicePage(get, parse, ...args) });
  const one = await scanInvoicePage(box, scan);
  assertEquals(one.items.length, 1);
  const two = await scanInvoicePage(box, { ...scan, cursor: one.cursor! });
  const three = await scanInvoicePage(box, { ...scan, cursor: two.cursor! });
  assertEquals([...two.items, ...three.items].map((i) => i.messageId), ["0", "1", "2", "3", "4", "5", "6"]);
  assertEquals(three.cursor, null);
  await assertRejects(
    () =>
      gmailInvoicePage(
        (path) => path.startsWith("?") ? get(path) : Promise.resolve(new Response(null, { status: 429 })),
        parse,
        Date.parse(scan.since),
        Date.parse(scan.until),
        50,
        0,
      ),
    Error,
    "incomplete_search",
  );
});

Deno.test("delivery isolates one verified destination and file, refuses changed order and nested email", async () => {
  assertEquals([
    ...gmailInvoiceIndexes({
      parts: [{ mimeType: "message/rfc822", filename: "a.eml", parts: [{ filename: "inner.pdf" }] }, {
        filename: "original.pdf",
      }],
    }),
  ], [2]);
  const box = mailbox();
  const source = (await scanInvoicePage(box, scan)).items[0];
  const wrong = mailbox({
    attachments: () => Promise.resolve({ manifest: [entry], load: () => Promise.resolve(btoa(pdf + "changed")) }),
  });
  const dest = { type: "email", value: "office@example.test" };
  assertEquals(
    (await performInvoiceOperation(wrong, { operation: "deliver", manual: true, source, destination: dest })).status,
    409,
  );
  const file = { ...source, bytes: new TextEncoder().encode(pdf) };
  const compose = (address: string) =>
    invoiceEmail(file, address, box.email, (x) => x.includes("@"), (bytes) => btoa(new TextDecoder().decode(bytes)));
  for (const address of ["bad", "ACCOUNT@example.test", "a@b.test,b@c.test", "a@b.test\r\nBcc:x@y.test"]) {
    assertThrows(() => compose(address), Error, "invalid_destination");
  }
  assertEquals(compose(dest.value), {
    to: [dest.value],
    cc: [],
    bcc: [],
    subject: "MCPEmails document " + source.hash.slice(0, 12),
    textBody: "The requested document is attached.",
    attachments: [{ filename: "invoice.pdf", mime_type: "application/pdf", data: btoa(pdf) }],
  });
});

Deno.test("empty Graph pages still advance and repeated provider tokens are rejected", async () => {
  const link = "https://graph.microsoft.com/v1.0/me/mailFolders(%27inbox%27)/messages?$skip=1";
  const get = () => Promise.resolve(Response.json({ value: [], "@odata.nextLink": link }));
  const box = mailbox({ search: (...args) => outlookInvoicePage(get, ...args) });
  const first = await scanInvoicePage(box, scan);
  assertEquals(first.cursor, "0:0:" + link);
  await assertRejects(() => scanInvoicePage(box, { ...scan, cursor: first.cursor! }), Error, "incomplete_search");
});

Deno.test("portal tasks need document links or concrete retrieval instructions, including Nordic notices", async () => {
  const cases = [
    ["Invoice INV-12", "View invoice: https://example.test/link/abc"],
    ["Your invoice is ready", "Download PDF https://example.test/doc/abc"],
    ["Faktura fra Papir AS", "Se fakturaen her: https://example.test/abcd"],
    ["Din faktura", "Åpne fakturaen https://example.test/redirect"],
    ["Ny faktura", "Fakturaen er klar: https://example.test/redirect"],
    ["Your invoice", "Invoice 54231: https://example.test/redirect"],
    ["Your invoice", "Your invoice is available here: https://example.test/redirect"],
    ["Din faktura", "Logg inn på Min side for å se fakturaen."],
    ["Ny faktura", "Fakturaen ligger i nettbanken."],
    ["Ny faktura", "Hent din faktura https://example.test/ab"],
    ["Din faktura", "Din faktura finns på Mina sidor."],
    ["Kvittering", "Last ned kvitteringen https://example.test/d/1"],
    ["Kreditnota", "https://example.test/kreditnota/A-1"],
    ["Rechnung", "Rechnung herunterladen https://example.test/doc"],
    ["Factura", "Ver factura https://example.test/doc"],
    ["Votre facture", "Télécharger la facture https://example.test/doc"],
    ["請求書", "請求書をダウンロード https://example.test/doc"],
    ["发票", "查看发票 https://example.test/doc"],
    ["영수증", "영수증 확인 https://example.test/doc"],
    ["Receipt", null, '<a href="https://example.test/get?private=abcdef"><b>View receipt</b></a>'],
  ];
  for (const [subject, text, html] of cases) {
    const box = mailbox({
      search: () =>
        Promise.resolve({ messages: [{ ...message, subject: subject!, hasAttachments: false }], more: false }),
      readBody: () => Promise.resolve({ subject: subject!, text, html, sender: message.sender, reply: false }),
    });
    const page = await scanInvoicePage(box, scan);
    assertEquals(page.items.map((item) => item.reason), ["portal"], String(text ?? html));
    assertEquals(page.dismissedPortalIds, []);
    assert(!page.items[0].attachmentId && !page.items[0].confident);
    assert(!JSON.stringify(page).includes("https://"));
    assert(!JSON.stringify(page).includes("abcdef"));
  }
});

Deno.test("portal rescans retire only definitively irrelevant standalone notices", async () => {
  const bodies = [
    { text: "Can you confirm the due date?" },
    { text: "View in browser https://example.test/blog\nUnsubscribe https://example.test/unsubscribe" },
    { text: "Contact support https://example.test/help/invoices" },
    { text: "Invoice processing webinar. Register today at https://example.test/event" },
    { text: "No attachments this time.", html: '<img src="https://example.test/invoice/read">' },
    { text: "Invoice is ready." },
    { text: "Download invoice", html: '<a href="javascript:alert(1)">Download invoice</a>' },
    { text: null },
    { text: "", html: "<script>invoice</script>" },
    { text: "View invoice https://example.test/link", reply: true },
    { text: "View invoice https://example.test/link", sender: "unknown@example.test" },
    { text: "> View invoice https://example.test/old" },
    { text: "x".repeat(30001) },
    { text: "Nothing here.", subject: "Invoice issue" },
  ];
  const box = mailbox({
    search: (_since, _until, _limit, offset) =>
      Promise.resolve({
        messages: bodies.map((_, i) => ({ ...message, id: String(i), hasAttachments: false })).slice(offset),
        more: false,
      }),
    readBody: (id) =>
      Promise.resolve({ sender: message.sender, subject: message.subject, reply: false, ...bodies[Number(id)] }),
  });
  const dismissed = [];
  let scanned = 0;
  let cursor: string | undefined;
  do {
    const page = await scanInvoicePage(box, { ...scan, cursor });
    assertEquals(page.items, []);
    dismissed.push(...page.dismissedPortalIds);
    scanned += page.scannedMessages;
    cursor = page.cursor ?? undefined;
  } while (cursor);
  assertEquals(dismissed, ["0", "1", "2", "3", "4", "5", "6"]);
  assertEquals(scanned, bodies.length);
});

Deno.test("approved billing aliases require an unambiguous full name and authenticated sender", async () => {
  const options = { ...scan, company: "Primary Company", companyAliases: ["Demo Widgets AS"] };
  const result = async (body: string, verified = true) =>
    (await scanInvoicePage(
      mailbox({
        verified: () => Promise.resolve(verified),
        extract: () => Promise.resolve({ text: body, truncated: false, outcome: "ok", warnings: [] }),
      }),
      options,
    )).items[0].reason;
  assertEquals(await result(text), "matched");
  assertEquals(await result(text, false), "unverified_sender");
  assertEquals(await result(text.replace("Demo Widgets AS", "Demo-Widgets AS")), "company_mismatch");
  assertEquals(await result(text.replace("Demo Widgets AS", "Demo Widgets AS Limited")), "company_mismatch");
  assertEquals(await result(text + "\nBill to: Primary Company"), "company_mismatch");
  assertEquals(
    (await scanInvoicePage(mailbox(), { ...scan, company: "Primary Company" })).items[0].reason,
    "company_mismatch",
  );
});

Deno.test("a receipt email can carry a separately identified invoice and payment proof", async () => {
  const receiptText = "Receipt\nReceipt number R-123\nInvoice number A-102\nBill to: Demo Widgets AS\n" +
    "Date paid 2026-10-13\nAmount paid NOK 1 203,50";
  const box = mailbox({
    search: () => Promise.resolve({ messages: [{ ...message, subject: "Your receipt from Example" }], more: false }),
    attachments: () =>
      Promise.resolve({
        manifest: [{ ...entry, filename: "Receipt-R-123.pdf" }, { ...entry, filename: "Invoice-A-102.pdf", index: 1 }],
        load: (n) => Promise.resolve(btoa(pdf + n)),
      }),
    extract: (file) =>
      Promise.resolve({
        text: file.filename.startsWith("Receipt") ? receiptText : text,
        truncated: false,
        outcome: "ok",
        warnings: [],
      }),
  });
  const { items } = await scanInvoicePage(box, scan);
  assertEquals(items.map((x) => [x.kind, x.number, x.linkedInvoiceNumber, x.confident]), [
    ["receipt", "R-123", "A-102", true],
    ["invoice", "A-102", undefined, true],
  ]);
  assertEquals(
    classifyInvoice({ ...evidence, subject: "Your receipt", filename: "Invoice-other.pdf" })?.confident,
    false,
  );
});
