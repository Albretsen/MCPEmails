import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { classifyInvoice } from "./invoice-classifier.ts";

const base = "Invoice\nInvoice number RX-109\nBill to: Example Works\nInvoice date 2026-04-01\n";
function read(text: string, filename = "document.pdf") {
  const result = classifyInvoice({ text, filename, subject: "Invoice", verified: true, company: "Example Works" });
  if (!result) throw new Error("Expected a candidate");
  return result;
}

Deno.test("preserve monetary evidence without guessing the currency or trusting conflicting values", () => {
  for (const value of ["359,00kr", "kr 359,00", "$359,00", "359,00"]) {
    const result = read(base + "Total " + value);
    assertEquals([result.amount, result.currency, result.confident], ["359,00", null, false]);
  }
  for (const value of ["Total $35.00\nAmount due $35.00 CAD", "Total 35.00\nAmount due CAD 35,00"]) {
    const result = read(base + value);
    assertEquals([result.currency, result.confident], ["CAD", false]);
    assertEquals(result.amount?.replace(",", "."), "35.00");
  }
  for (
    const value of [
      "Total $50.00\nAmount due 50.00 NOK",
      "Total $50.00\nAmount due $35.00 USD",
      "Total 35.00 CAD\nAmount due 35.00 USD",
      "Total USD 1.2.3",
      "Total £40.00 CAD",
    ]
  ) {
    const result = read(base + value);
    assertEquals([result.amount, result.currency, result.confident], [null, null, false]);
  }
});

Deno.test("a broken font cannot collapse recurring invoice numbers into the same identifier", () => {
  for (const suffix of ["140", "141"]) {
    const text = base.replace("RX-109", "SERIES7\x00" + suffix) + "Total EUR 91.00";
    const result = read(text, "Invoice-SERIES7-" + suffix + ".pdf");
    assertEquals([result.number, result.confident], ["SERIES7-" + suffix, false]);
    assertEquals(read(text).number, null);
  }
});

Deno.test("separate invoice values from tax subtotals, due dates and page counters", () => {
  const paid = read(
    "Tax invoice PAID\n3rd March 2025 - EUR 90.00\nInvoice reference: 99-222\n" +
      "Bill to: Example Works\nTotal EUR 90.00\nTax total EUR 9.00",
  );
  assertEquals([paid.number, paid.issueDate, paid.amount, paid.confident], ["99-222", "3 March 2025", "90.00", false]);
  const pages = read(
    "Statement Date 2026-03-31\n" + base +
      "Total (including Tax) EUR 49,30\nTotal EUR 49,303\n4/\n",
  );
  assertEquals([pages.issueDate, pages.amount, pages.confident], ["2026-04-01", "49,30", false]);
  assertEquals(read(base + "Total EUR 49,303\n4/\n").amount, "49,303");
  assertEquals(read(base + "Invoice date 2026-04-02\nTotal EUR 30.00").issueDate, null);
});

Deno.test("out-of-order PDF columns require repeated identity and an arithmetically correct total", () => {
  const text = "Invoice number: 7878\n......7878\n......Apr 5, 2025\nInvoice number\nInvoice date\n" +
    "Bill to: Example Works\nEUR 120.00\nEUR 24.00\nEUR 144.00\nSubtotal in EUR\nVAT (20%)\nTotal in EUR";
  const result = read(text);
  assertEquals([result.issueDate, result.amount, result.currency, result.confident], [
    "Apr 5, 2025",
    "144.00",
    "EUR",
    false,
  ]);
  assertEquals(read(text.replace("144.00", "143.00")).amount, null);
  assertEquals(read(text.replace("......7878", "......7879")).issueDate, null);
});

Deno.test("regional text layers handle inflected months, currencies and missing PDF separators", () => {
  for (
    const [text, amount, currency] of [
      ["Lasku\nLaskun numero: EX-210\nPäiväys 7. helmikuuta 2025\nMaksettava yhteensä124,20 €", "124,20", "EUR"],
      ["Factuurnummer: EX-210\nFactuurdatum: 7 maart 2025\nTotaal incl. btw € 140,25", "140,25", "EUR"],
      ["Faktura\nNr faktury EX-210\nData wystawienia 3 marca 2025\nDo zapłaty 700,00 zł", "700,00", "PLN"],
      ["Faktura č. EX-210\nDatum vystavení 1. 4. 2025\nK úhradě 400,50 Kč", "400,50", "CZK"],
      [
        "Facture\nNuméro de facture EX-210\nDate d’émission 21 février 2025\nTotal TTC 3\x00101,20 EUR",
        "3 101,20",
        "EUR",
      ],
      ["Invoice: EX-210\nIssued: 2025-03-20\nBalance due A$42.00", "42.00", "AUD"],
      ["Fatura n.º EX-210\nData da fatura 3 de março de 2025\nTotal com IVA 35,00 EUR", "35,00", "EUR"],
    ]
  ) {
    const r = read(text);
    assertEquals([r.number, !!r.issueDate, r.amount, r.currency, r.confident], [
      "EX-210",
      true,
      amount,
      currency,
      false,
    ], text);
  }
  assertEquals(read("Invoice number\n2026-02-24").number, null);
  assertEquals(read("Invoice\nPosting date 2025-03-20").issueDate, null);
  assertEquals(read("Invoice\nTotal EUR 7\x0012,45").amount, null);
});

Deno.test("separate the original invoice, credit identifier and amount actually paid", () => {
  const lines = "Total $125.00\nApplied balance -$40.00\nAmount due $85.00 USD";
  const inv = read(base + lines);
  assertEquals([inv.amount, inv.currency, inv.confident], ["125.00", "USD", false]);
  const receipt = read(
    "Receipt\nReceipt number R-20\nInvoice number I-30\nDate paid 2025-06-02\n" + lines.replace("due", "paid"),
  );
  assertEquals([receipt.kind, receipt.number, receipt.issueDate, receipt.amount], [
    "receipt",
    "R-20",
    "2025-06-02",
    "85.00",
  ]);
  assertEquals(read(base + lines.replace("40.00", "39.00")).amount, null);
  const credit = read("Credit Note\nCredit Note CM-210\nInvoice # INV-012\nTotal credit GBP 5.00");
  assertEquals([credit.kind, credit.number, credit.amount], ["credit", "CM-210", "5.00"]);
});

Deno.test("a receipt mention in an invoice footer cannot exclude the invoice or cause automatic delivery", () => {
  const r = read(base + "Total EUR 27.00\nKeep your receipt.");
  assertEquals([r.kind, r.confident], ["invoice", false]);
  assertEquals(read("Receipt\n" + base).kind, "receipt");
});

Deno.test("adjacent headings and VAT summaries require consistent numeric evidence", () => {
  const header = "Fakturanr. Fakturadato Kundenummer\nEX-55 10.02.2026 9902\n";
  const r = read(header + "Total 120,00 30,00 150,00 NOK");
  assertEquals([r.number, r.issueDate, r.amount, r.currency], ["EX-55", "10.02.2026", "150,00", "NOK"]);
  assertEquals(read(header + "Total 120,00 30,00 151,00 NOK").amount, null);
  assertEquals(read(header + "120,00\n30,00\n150,00\n25% VAT\nTotal NOK\nTotal NOK Incl. VAT").amount, "150,00");
});

Deno.test("require explicit currencies for ambiguous symbols and preserve three decimals", () => {
  assertEquals(read(base + "Currency: CAD\nTotal $45.50").currency, "CAD");
  assertEquals(read(base + "Valuta: NOK\nTotal $45.50").currency, null);
  for (const value of ["Total KWD 12.430", "Amount due 12.430 KWD"]) {
    const r = read(base + value);
    assertEquals([r.currency, r.amount, r.confident], ["KWD", "12.430", false]);
  }
  assertEquals(read(base + "Total KWD 12.430\nTotal EUR 12.43").amount, null);
});

Deno.test("regional layouts keep references to quotes separate from actual quotes", () => {
  const invoice = "Facture n° 7120 du 10 mars 2025\nTotal TTC : 25,80 €\nVoir le courriel d’envoi du devis.";
  const r = read(invoice);
  assertEquals([r.number, r.issueDate, r.amount, r.confident], ["7120", "10 mars 2025", "25,80", false]);
  for (const title of ["Devis", "Estimate", "Pro forma", "Payment reminder", "Bank statement"]) {
    assertEquals(
      classifyInvoice({
        text: title + "\n" + invoice,
        subject: "Invoice",
        filename: "invoice.pdf",
        company: "Example Works",
        verified: true,
      }),
      null,
    );
  }
  const reverse = read("Factuur\n789056Factuurnummer:\n5 april 2025Factuurdatum:\nTotaal € 300,50");
  assertEquals([reverse.number, reverse.issueDate, reverse.amount], ["789056", "5 april 2025", "300,50"]);
});

Deno.test("refund PDFs identify only refunded amounts and never inherit payment or tax currencies", () => {
  const source = {
    company: "Example Works",
    verified: true,
    subject: "Your refund from Example",
    filename: "Refund-1234-5678.pdf",
    text: "Refund\nInvoice number I-100\nReceipt number 1234-5678\nDate issued December 18, 2026\n" +
      "Bill to: Example Works\n$12.34 refunded on December 18, 2026\n" +
      "VAT amount in NOK: kr 130.00\nTotal USD 123.45\nAmount paid $123.45\n" +
      "Refund instructions\n1234-5678 · $12.34 refunded on December 18, 2026",
  };
  const r = classifyInvoice(source)!;
  assertEquals([r.kind, r.number, r.issueDate, r.amount, r.currency, r.confident, r.linkedInvoiceNumber], [
    "refund",
    "1234-5678",
    "December 18, 2026",
    "12.34",
    null,
    false,
    undefined,
  ]);
  const verified = classifyInvoice({ ...source, text: source.text.replaceAll("$12.34", "USD 12.34") })!;
  assertEquals([verified.currency, verified.confident], ["USD", true]);
  const conflict = classifyInvoice({ ...source, text: source.text + "\nAmount refunded USD 101.00" })!;
  assertEquals([conflict.amount, conflict.confident], [null, false]);
  const incomplete = classifyInvoice({ ...source, text: "Receipt\nInvoice number I-100\nTotal USD 101.00" })!;
  assertEquals([incomplete.kind, incomplete.amount, incomplete.number, incomplete.confident], [
    "refund",
    null,
    null,
    false,
  ]);
  const original = classifyInvoice({ ...source, text: base + "Total USD 123.45", filename: "Invoice-RX-109.pdf" })!;
  assertEquals([original.kind, original.confident], ["invoice", false]);
});

Deno.test("receipt links require exactly one explicitly referenced invoice", () => {
  const receipt = "Receipt\nReceipt number 1111-1111\nInvoice number INV-200\nTotal USD 10.00";
  assertEquals(read(receipt).linkedInvoiceNumber, "INV-200");
  assertEquals(read(receipt + "\nInvoice number INV-300").linkedInvoiceNumber, undefined);
  assertEquals(read(receipt.replace("Invoice number", "Order number")).linkedInvoiceNumber, undefined);
  assertEquals(read(base).linkedInvoiceNumber, undefined);
});
