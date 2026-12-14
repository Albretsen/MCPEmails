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
