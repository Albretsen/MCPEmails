// No network or model calls. These types also form the private dashboard wire
// contract. Raw text, conversation excerpts and extracted images never cross it.
export type InvoiceContext = {
  workspaceId: string;
  userId: string;
  inboxId: string;
};
export type InvoiceScan = {
  since: string;
  until: string;
  company: string;
  companyAliases?: string[];
  cursor?: string;
};
export type InvoiceDestination = {
  type: "email" | "google_drive" | "onedrive";
  value: string;
};
export type InvoiceSource = {
  messageId: string;
  attachmentId: string;
  filename: string;
  contentType: string;
  hash: string;
};
export type InvoiceCandidate = InvoiceSource & {
  sender: string;
  supplier?: string;
  date: string;
  kind: "invoice" | "receipt" | "credit" | "refund" | "unknown";
  linkedInvoiceNumber?: string;
  number: string | null;
  amount: string | null;
  currency: string | null;
  issueDate: string | null;
  confident: boolean;
  reason: string;
};

const invoice =
  /invoice|faktur[ae]|factuur|\blasku(?:n|nro)?\b|rechnung|factur[ae]|fattura|fatura|請求書|发票|發票|청구서|계산서/iu;
const receipt = /receipt|kvittering|quittung|kassenbon|reçu|recibo|ricevuta|scontrino|kvitto|領収書|收据|收據|영수증/iu;
const credit =
  /credit[ _-]?(?:note|memo)|kredit(?:nota|note|rechnung)|gutschrift|\bavoir\b|nota (?:di credito|de crédito)|クレジットノート|贷项通知单|대변전표/iu;
const exclude =
  /payment reminder|payment request|overdue notice|account statement|invoice summary|invoice template|invoice reminder|order acknowledgement|delivery note|packing slip|purring|betalingspåminnelse|mahnung|order confirmation|ordrebekreftelse|auftragsbestätigung|pro[ -]?forma|quotation|\bquote\b|\bestimate\b|\btilbud\b|\bdevis\b|\bangebot\b|\bpresupuesto\b|\bpreventivo\b|見積書|报价单|견적서/iu;
const sensitive =
  /payslip|lønnsslipp|gehaltsabrechnung|passport|bank statement|kontoutskrift|medical record|test result|patient|confidential|tax return|policy schedule/iu;
// Normalize labels only for field extraction. Never change the evidence
// used for exclusions, document type, or billed-company matching.
export function regionalFields(text: string, kind: InvoiceCandidate["kind"]) {
  // A balance applied after tax reduces the payable amount, not the
  // invoice total. Only resolve the two if the arithmetic agrees.
  text = text.replace(
    /^Total (\$|€|£)([\d.,]{1,22})\nApplied balance [-−\x00]\1([\d.,]{1,22})\nAmount (due|paid) \1([\d.,]{1,22})( [A-Z]{3})? *$/gm,
    (row, unit, gross, credit, label, net, code) =>
      (kind === "invoice" && label === "due" || kind === "receipt" && label === "paid") &&
        reconciles(net, credit, gross)
        ? "Total " + unit + (kind === "invoice" ? gross : net) + (code ?? "")
        : row,
  );
  if (kind === "receipt") {
    // A receipt may reference the invoice it paid. Prefer its own number.
    if (/receipt (?:number|no\.?|#)[:\s]/i.test(text)) {
      text = text.replace(/invoice (?:number|no\.?|#)(?=[:\s])/giu, "Reference");
    }
    text = text.replace(
      /^(?:date paid|payment date|purchase date|paid on|betalt den|betalingsdato)(?=[:\s])/gimu,
      "Receipt date",
    )
      .replace(/^(?:amount paid|total paid|ticket amount|sum betalt)(?=[:\s])/gimu, "Total");
  }
  if (kind === "credit") {
    text = text.replace(/^credit (note|memo) ([\p{L}\d]+(?:-[\p{L}\d]+)+) *$/gimu, "Credit $1 number: $2");
  }
  if (kind === "credit" && /credit (?:note|memo) (?:number|no\.?|#)/iu.test(text)) {
    text = text.replace(/invoice (?:number|no\.?|#)/giu, "Reference ")
      .replace(/^total credit(?=[:\s])/gimu, "Total");
  }
  // Some PDF table cells arrive in reverse order. Bind the value only
  // when it touches its own label, never a neighboring order or due date.
  text = text.replace(/^(\d{1,2}[./-]\d{1,2}[./-]\d{4})invoice date: *$/gim, "Invoice date: $1")
    .replace(/(facture n° *[\w./-]+) du (\d{1,2} \p{L}{3,14} \d{4})/giu, "$1\nDate de facture: $2")
    .replace(/^([\d., ]{1,22}) € TTCSomme à payer *$/gim, "Total TTC $1 EUR")
    .replace(/\bfactuur totaal(?= [A-Z]{3} [\d.,])/giu, "Total")
    .replace(/^grand total Rs\.? (?=\d)/gim, "Grand total ");
  return text
    .replace(/^(\d{3,25})fakturanummer *$/gimu, "Invoice number: $1")
    .replace(/^(\d{2}\.\d{2}\.\d{4})dato *$/gimu, "Invoice date: $1")
    .replace(
      /^(grand total|total(?: due)?|amount due) *:? *(-?\d{1,16}[.,]\d{3}) (KWD|BHD|OMR|TND|JOD) *$/gim,
      "$1 $3 $2",
    )
    .replace(/^totalt inkl\.? mva(?=[:\s])/gimu, "Total")
    .replace(/^invoice no\.? *: *# */gimu, "Invoice number: ")
    .replace(/^invoice(?:: | (?=INV[/-])|\n# )(?=[\p{L}\d/._-]{2,61} *$)/gimu, "Invoice number ")
    .replace(/^(\d{3,25})factuurnummer: *$/gimu, "Invoice number: $1")
    .replace(/^(\d{1,2} \p{L}{3,14} \d{4})factuurdatum: *$/gimu, "Invoice date: $1")
    .replace(/^(?:totaal|totalt|total for this invoice)(?=[:\s])(?! (?:excl|incl|inkl|uten|eks))/gimu, "Total")
    .replace(/(\p{L}{3,12} \d{1,2}) , (\d{4})/gu, "$1, $2")
    // A table with net, tax and gross columns must reconcile exactly.
    .replace(
      /^total ([-\d.,]{1,22}) ([-\d.,]{1,22}) ([-\d.,]{1,22}) ([A-Z]{3}) *$/gmi,
      (row, net, tax, gross, unit) => reconciles(net, tax, gross) ? "Total " + gross + " " + unit : row,
    )
    .replace(
      /^([-\d., ]{1,22})\n([-\d., ]{1,22})\n([-\d., ]{1,22})\n\d+(?:[.,]\d+)?% VAT\nTotal ([A-Z]{3})\nTotal \4 Incl\. VAT *$/gm,
      (row, net, tax, gross, unit) => reconciles(net, tax, gross) ? "Total " + gross + " " + unit : row,
    )
    .replace(
      /^(?:fakturanr\.?|invoice (?:no\.?|number)) (?:fakturadato|invoice date)\b[^\n]{0,120}\n([\p{L}\d/._-]{2,60}) (\d{1,2}[./-]\d{1,2}[./-]\d{4})\b/gimu,
      (row, id, date) => /\d/.test(id) ? "Invoice number: " + id + "\nInvoice date: " + date : row,
    )
    .replace(
      /(?:n[uú]mero (?:de factura|da fatura|fattura)|numéro de facture|(?:numer|nr) faktury|číslo faktury|faktura č\.|laskun numero|laskunro|factuur(?:nummer|nr\.?)|(?:factura|fatura) n\.o|bill (?:no\.?|number|#))(?=[:\s])/giu,
      "Invoice number",
    )
    .replace(
      /(?:datum vystavení|vystaveno|data (?:wystawienia|faktury|di emissione|da fatura)|date (?:de facture|d['’]émission)|fecha de emisión|factuurdatum|fakturadatum|laskun päivämäärä|päiväys|^datum|^issued|(?<!date )issued(?=:))(?=[:\s])/gimu,
      "Invoice date",
    )
    .replace(
      /(?:celkem k úhradě|k úhradě|i alt at betale|rechnungsbetrag|total (?:a pagar|com iva|factura)|maksettava yhteensä|^yhteensä|net à payer|totale (?:da pagare|fattura)|te betalen(?! vóór)|totaal incl\.? btw|do zapłaty|razem brutto|att betala|totalt inkl\.? moms)(?=[:\s\d])/gimu,
      "Total",
    )
    .replace(/(\d)\x00(?=\d{3}(?:\x00\d{3}){0,5}[.,]\d{2}(?!\d))/g, "$1 ");
}

// Written dates use inflected month names in several languages. Resolve
// them using the runtime's locale data without relying on Date.parse.
const months = new Map<string, number>();
function localMonth(name: string) {
  if (!months.size) {
    for (const locale of ["en", "nb", "da", "sv", "fi", "nl", "de", "fr", "es", "pt", "it", "pl", "cs"]) {
      for (const month of ["long", "short"] as const) {
        const fmt = new Intl.DateTimeFormat(locale, { day: "numeric", month, timeZone: "UTC" });
        for (let n = 1; n <= 12; n++) {
          const value = fmt.formatToParts(Date.UTC(2024, n - 1, 1)).find((p) => p.type === "month")?.value;
          if (value) months.set(value.toLowerCase().replace(/\.$/, ""), n);
        }
      }
    }
  }
  return months.get(name.toLowerCase());
}

const numberLabel =
  /(?:invoice|receipt|credit (?:note|memo)|factura|facture|faktura|rechnungs?|fattura|fatura|kreditnota|kvittering|請求書|发票|영수증)[ ._-]*(?:number|reference|nummer|numéro|número|n[º°]|n\.|nr\.?|no\.?|id|#|番号|号码|번호)\s*[:#-]?\s*([\p{L}\d][\p{L}\d/._-]{1,60})(?![\p{L}\d/._\x00-])/giu;
const dateLabel =
  /(?:date of issue|date issued|issue date|invoice date|receipt date|fakturadato|rechnungsdatum|date de facturation|fecha de factura|data fattura|data de emissão|発行日|开票日期|발행일|(?<!due |payment |expiry |delivery |posting |order |shipping |service |transaction |purchase )\bdate\b|\bdato\b)\s*:?\s*(\d{4}[-./年]\d{1,2}[-./月]\d{1,2}|\d{1,2}[./-] ?\d{1,2}[./-] ?\d{4}|\d{1,2}\.? (?:de )?\p{L}{3,15}\.? (?:de )?\d{4}|[A-Za-z]{3,9} \d{1,2},? \d{4})/iu;
const totalLabel =
  /(?:(?<!tax |vat |mva |net |sub )\btotal(?: due| amount| ttc| incl\. vat| \((?:including|incl\.?) (?:tax|vat)\)| in(?= [A-Z]{3}\b))?|amount due|balance due|å betale|å betala|sum inkl\.? mva|gesamtbetrag|endbetrag|zu zahlen|importe total|totale|til betaling|beløp å betale|montant à payer|合計|价税合计|합계)\s*:?\s*(USD|EUR|NOK|DKK|SEK|GBP|AUD|CAD|JPY|CHF|BRL|INR|CNY|KRW|NZD|PLN|AED|SAR|CZK|Kč|zł|CA\$|C\$|A\$|AU\$|NZ\$|€|£|₹|₩|US\$|\$|¥|kr)?\s*(-?\d[0-9., ]{0,21})\s*(USD|EUR|NOK|DKK|SEK|GBP|AUD|CAD|JPY|CHF|BRL|INR|CNY|KRW|NZD|PLN|AED|SAR|CZK|Kč|zł|CA\$|C\$|A\$|AU\$|NZ\$|€|£|₹|₩|kr|\$|¥)?(?![\d.,\x00]|[\p{L}])/giu;
const customer =
  /(?:bill(?:ed)? to|customer(?: name)?(?!\s*(?:number|id|no\.|#|support|service))|invoice to|kunde(?:navn)?(?!nr|nummer)|fakturamottaker|faktura til|rechnung an|rechnungsempfänger|facturé à|cliente|destinatario|faturado a|請求先|购买方|공급받는자)\s*[:：]?\s*/giu;
// PDF text often has columns collapsed into a single line. Only a labelled
// field may terminate a name mid-line. A prefix of a different business must
// never qualify (e.g. "Demo" vs "Demo Consulting").
const nextField =
  /\n|\s+(?=(?:invoice (?:number|date|no\.?|#)|date of issue|issue date|due date|receipt (?:number|date|#)|billing address|address:|ship to|customer (?:number|id)|item description|description\s+qty|faktura(?:dato|nr|nummer)|forfallsdato|kundenr|rechnungs(?:nummer|datum)|betrag|date de facturation|total(?:\s+due)?[ :]|amount due|å betale|gesamtbetrag)\s*)/iu;
const clean = (v: string) => v.normalize("NFKC").toLowerCase().replace(/[^\p{L}\d]+/gu, " ").trim();

export function documentKind(text: string): InvoiceCandidate["kind"] {
  if (
    /^ *(?:refund(?: receipt)? *$|refund (?:number|amount|date|#)|amount refunded|your refund\b)|\brefunded on\b|^refund[-_.]/im
      .test(text)
  ) return "refund";
  if (credit.test(text)) return "credit";
  if (receipt.test(text.replace(/(?:on|upon|after) receipt/gi, ""))) {
    return "receipt";
  }
  if (invoice.test(text)) return "invoice";
  return "unknown";
}

export function likelyDocument(text: string) {
  return documentKind(text) !== "unknown" && !exclude.test(text) &&
    !sensitive.test(text);
}

function matchesCompany(text: string, name: string, aliases: string[] = []) {
  const company = clean(name);
  if (company.length < 3) return false;
  // Preserve punctuation in approved aliases, especially email-based names.
  const exact = (value: string) => value.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
  const names = new Set<string>();
  for (const match of text.matchAll(customer)) {
    const line = text.slice(
      match.index + match[0].length,
      match.index + match[0].length + 240,
    );
    const billed = line.split(nextField, 1)[0];
    if (billed.length === 240) return false;
    names.add(exact(billed));
    if (names.size > 1) return false;
  }
  return names.size === 1 &&
    (clean([...names][0]) === company || aliases.some((alias) => clean(alias).length >= 3 && names.has(exact(alias))));
}

function validDate(value: string | undefined): string | null {
  if (!value) return null;
  const named = /^(?:(\d{1,2})\.? (?:de )?(\p{L}{3,15})\.? (?:de )?|(\p{L}{3,15}) (\d{1,2}),? )(\d{4})$/u.exec(value);
  let fields: number[];
  if (named) {
    const month = localMonth(named[2] ?? named[3]);
    if (!month) return null;
    fields = [Number(named[5]), month, Number(named[1] ?? named[4])];
  } else fields = value.split(/[./年月-]/).map(Number);
  // Preserve the original notation for ambiguous local dates. A month-first
  // date is unambiguous when the second field cannot be a month.
  const [y, m, d] = fields[0] > 999 ? fields : fields[1] > 12 ? [fields[2], fields[0], fields[1]] : fields.reverse();
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 &&
      date.getUTCDate() === d
    ? value
    : null;
}

const money =
  /^-?(?:\d+(?:[.,]\d{2})?|\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\d{1,3}(?:\.\d{3})+(?:,\d{2})?|\d{1,3}(?: \d{3})+(?:[.,]\d{2})?)$/;

function reconciles(net: string, tax: string, gross: string) {
  if (![net, tax, gross].every((v) => money.test(v.trim()))) return false;
  const cents = (v: string) => BigInt(v.replace(/[., ]/g, "") + (/[.,]\d{2}$/.test(v.trim()) ? "" : "00"));
  return cents(net) + cents(tax) === cents(gross);
}

function totals(text: string) {
  const symbols: Record<string, string> = {
    "€": "EUR",
    "£": "GBP",
    "₹": "INR",
    "₩": "KRW",
    "US$": "USD",
    "CA$": "CAD",
    "C$": "CAD",
    "A$": "AUD",
    "AU$": "AUD",
    "NZ$": "NZD",
    "KČ": "CZK",
    "ZŁ": "PLN",
  };
  const ambiguous: Record<string, string[]> = {
    "$": ["USD", "CAD", "AUD", "NZD"],
    "¥": ["JPY", "CNY"],
    KR: ["NOK", "SEK", "DKK"],
  };
  const empty = { amount: null, currency: null, review: false };
  const amounts = new Map<string, string>();
  const units = new Set<string>();
  const markers = new Set<string>();
  let review = false;
  const matches = Array.from(text.matchAll(totalLabel));
  // Three-decimal currencies must never take the thousands-grouping path.
  const precise = Array.from(
    text.matchAll(/^(?:grand total|total(?: due)?|amount due) *:? *(KWD|BHD|OMR|TND|JOD) (-?\d{1,16}[.,]\d{3}) *$/gim),
  );
  if (precise.length) {
    const values = new Set(precise.map((m) => m[1].toUpperCase() + m[2]));
    if (
      matches.length || values.size !== 1 ||
      Array.from(text.matchAll(/^(?:invoice currency|currency|valuta) *: *([A-Z]{3}) *$/gim))
        .some((m) => m[1].toUpperCase() !== precise[0][1].toUpperCase())
    ) return empty;
    return { amount: precise[0][2], currency: precise[0][1].toUpperCase(), review: true };
  }
  if (!matches.length) return null;
  const labelled = new Set(matches.map((m) => m[2].trim()));
  for (const m of matches) {
    let amount = m[2].trim();
    // A PDF page counter sometimes sticks to the last decimal. Require
    // both the split footer and independent confirmation from another total.
    if (
      /[.,]\d{3}$/.test(amount) && labelled.has(amount.slice(0, -1)) &&
      /^\n\d+\/ *$/.test(text.slice(m.index + m[0].length, m.index + m[0].length + 10).split("\n", 2).join("\n"))
    ) {
      review = true;
      amount = amount.slice(0, -1);
    }
    if (!money.test(amount)) return empty;
    // Merge repeated totals across layouts without rounding or parsing floats.
    const cents = /[.,]\d{2}$/.test(amount);
    const digits = amount.replace(/[., ]/g, "");
    amounts.set(cents ? digits : digits + "00", amount);
    const labels = [m[1], m[3]].filter(Boolean).map((s) => s.toUpperCase());
    for (const label of labels) {
      if (/^(?:AED|SAR|CZK|KČ|ZŁ|CA\$|C\$|A\$|AU\$|NZ\$)$/.test(label)) review = true;
      if (ambiguous[label]) markers.add(label);
      else units.add(symbols[label] ?? label);
    }
    if (!labels.some((label) => !ambiguous[label])) review = true;
  }
  // Explicit invoice currency is stronger than a symbol. Never infer it
  // from the recipient address, tax conversion or mailbox language.
  for (const m of text.matchAll(/^(?:invoice currency|currency|valuta) *: *([A-Z]{3}) *$/gim)) {
    const code = m[1].toUpperCase();
    if (
      ["USD", "CAD", "AUD", "NZD", "JPY", "CNY", "NOK", "DKK", "SEK", "GBP", "EUR", "AED", "SAR", "CZK", "PLN"]
        .includes(code)
    ) units.add(code);
  }
  if (amounts.size !== 1 || units.size > 1 || markers.size > 1) return empty;
  const currency = [...units][0] ?? null;
  const marker = [...markers][0];
  if (marker && currency && !ambiguous[marker].includes(currency)) return empty;
  // A lone kr, $ or ¥ gives a useful amount for review, never a currency.
  return { amount: [...amounts.values()][0], currency, review };
}

// Some PDF producers emit values as a column, followed by the labels.
// Accept only a repeated invoice identifier and an unambiguous value column.
// These fallback fields are for review, never for automatic delivery.
function columnFields(text: string, number: string | null) {
  const row = /^\.{3,} *([^\s]+)\n\.{3,} *([A-Za-z]{3,9} \d{1,2},? \d{4}) *$/m
    .exec(text);
  if (
    !number || row?.[1] !== number ||
    !/Invoice number\s+Invoice date/i.test(text)
  ) return null;
  const totals = new Map<string, { amount: string; currency: string }>();
  for (
    const m of text.matchAll(
      /^([A-Z]{3}) (-?[\d., ]{1,22})\n\1 (-?[\d., ]{1,22})\n\1 (-?[\d., ]{1,22})\nSubtotal in \1\nVAT[^\n]{0,20}\nTotal in \1 *$/gm,
    )
  ) {
    if (!reconciles(m[2], m[3], m[4])) return null;
    totals.set(m[1] + m[4], { amount: m[4].trim(), currency: m[1] });
  }
  return {
    date: validDate(row[2]),
    total: totals.size === 1 ? [...totals.values()][0] : null,
  };
}

// Stripe repeats the original payment total and invoice number on refund
// PDFs. Only take the refund's own identity, amount and date. A bare dollar
// sign remains ambiguous, even when the original payment has a currency.
function refundFields(text: string) {
  const lines: string[] = [];
  const explicitNumber = /^ *refund (?:number|no\.?|#)[: ]/im.test(text);
  for (const row of text.split("\n")) {
    const line = row.trim();
    if (/^refund (?:number|no\.?|#)[: ]/i.test(line)) lines.push(line.replace(/^refund/i, "Receipt"));
    else if (!explicitNumber && /^receipt (?:number|no\.?|#)[: ]/i.test(line)) lines.push(line);
    else if (/^(?:refund date|date refunded|date issued)[: ]/i.test(line)) {
      lines.push(line.replace(/^(refund date|date refunded)/i, "Date issued"));
    } else if (/^(?:amount refunded|refund amount|total refunded)[: ]/i.test(line)) {
      lines.push(line.replace(/^(amount refunded|refund amount|total refunded)/i, "Total"));
    } else {
      const m = /^(?:[\w-]+ · )?([^·]{1,35}) refunded on (.{1,40})$/i.exec(line);
      if (m) lines.push("Total " + m[1], "Date issued " + m[2]);
    }
  }
  return lines.join("\n");
}

// A linked receipt may be paired only when it has its own identity.
// Allow simple label substitutions here, never calculated or repaired values.
function labelledReceipt(text: string, fields: string) {
  return /^ *receipt *$/im.test(text) && /^ *receipt (?:number|no\.?|#)[: ]/im.test(text) &&
    fields === text.replace(/invoice (?:number|no\.?|#)(?=[:\s])/giu, "Reference")
        .replace(/^(?:date paid|payment date)(?=[:\s])/gimu, "Receipt date")
        .replace(/^(?:amount paid|total paid)(?=[:\s])/gimu, "Total");
}

function receiptReference(text: string) {
  const ids = new Set(
    Array.from(text.matchAll(numberLabel))
      .filter((m) => /^invoice\b/i.test(m[0])).map((m) => m[1]),
  );
  const [id] = ids;
  return ids.size === 1 && /\d/.test(id) ? id : undefined;
}

export type Evidence = {
  subject: string;
  filename: string;
  text: string;
  verified: boolean;
  company: string;
  companyAliases?: string[];
  // A non-null obstacle always disables automatic delivery.
  obstacle?:
    | "locked"
    | "portal"
    | "image"
    | "too_large"
    | "unreadable"
    | "incomplete";
  approvalRequired?: boolean;
  allowUnlabelledImage?: boolean;
};

export function classifyInvoice(input: Evidence) {
  const hints = input.subject + " " + input.filename;
  const raw = input.text.slice(0, 60_000).normalize("NFKC").replace(
    /\r\n?/g,
    "\n",
  ).replace(/[^\S\n]+/g, " ");
  // A missing font glyph can truncate a shared invoice prefix. Only restore
  // a separator when the full identifier also appears in the file name.
  const text = !raw.includes("\x00")
    ? raw
    : raw.replace(/(?<![\p{L}\d_])[\p{L}\d_]+(?:\x00[\p{L}\d_]+)+/gu, (token) => {
      const id = token.replaceAll("\x00", "-");
      return input.filename.includes(id) ? id : token;
    });
  const head = text.slice(0, 1000);
  // A reference to the original quotation in payment instructions is
  // not a quote title. Still require manual review for this exception.
  const footerReference = /^facture n° *[\w./-]*\d/im.test(head) && /^total ttc *:/im.test(head) &&
    /(?:envoi|acceptation) du devis\b/i.test(head);
  const checkedHead = footerReference ? head.replace(/(?:envoi|acceptation) du devis\b/gi, "") : head;
  if (exclude.test(hints) || exclude.test(checkedHead) || sensitive.test(hints) || sensitive.test(text)) return null;
  // An invoice may mention a receipt in its footer. Require both an
  // explicit heading and an invoice ID, and never override a receipt title.
  const mixed = documentKind(head) === "receipt" && /^invoice *$/im.test(head) &&
    /invoice (?:no\.?|number|#)[: ]/i.test(head) && !/^(?:receipt|kvittering)(?:$| (?:number|no|nr))/im.test(head);
  const title = mixed ? "invoice" : documentKind(head);
  const kind = documentKind(input.filename) === "refund" ? "refund" : title === "unknown" ? documentKind(hints) : title;
  if (
    (kind === "unknown" &&
      !(input.obstacle === "image" && input.allowUnlabelledImage)) ||
    (input.obstacle === "image" &&
      /logo|signature|banner|avatar/i.test(input.filename))
  ) {
    return null;
  }
  const fields = kind === "refund" ? refundFields(text) : regionalFields(text, kind);
  const linkedInvoiceNumber = kind === "receipt" ? receiptReference(text) : undefined;
  const numbers = new Set(
    Array.from(fields.matchAll(numberLabel), (match) => match[1]).filter((n) => /\d/.test(n)),
  );
  const id = numbers.size === 1 ? Array.from(numbers)[0] : null;
  // A blank label followed by a date is not evidence of an invoice ID.
  const number =
    id && !/^(?:\d{1,2}[./-]\d{1,2}[./-](?:19|20)\d{2}|(?:19|20)\d{2}[./-]\d{1,2}[./-]\d{1,2})(?:date|dato)?$/i.test(id)
      ? id
      : null;
  const columns = kind === "refund" ? null : columnFields(text, number);
  const dates = Array.from(fields.matchAll(new RegExp(dateLabel.source, "giu")));
  const labelled = dates.filter((match) => !/^(?:date|dato)\b(?! of issue| issued)/i.test(match[0]));
  const values = new Set((labelled.length ? labelled : dates).map((match) => match[1]));
  const dated = values.size === 1 ? validDate([...values][0]) : null;
  const paid = /^tax invoice paid\n(\d{1,2})(?:st|nd|rd|th) ([a-z]{3,9} \d{4}) - [A-Z]{3} [\d.,]+/im
    .exec(text);
  const issueDate = values.size ? dated : columns?.date ??
    (paid ? validDate(paid[1] + " " + paid[2]) : null);
  const direct = totals(fields);
  const { amount, currency } = direct ?? columns?.total ?? { amount: null, currency: null };
  const altered = kind === "refund"
    ? title !== "refund" || !/^ *refund(?: receipt)? *$/im.test(head)
    : fields !== text && !(linkedInvoiceNumber && labelledReceipt(text, fields));
  const recovered = footerReference || mixed || altered || raw !== text || !dated || !!columns ||
    direct?.review ||
    /invoice reference\b/i.test(text);
  const billMatches = matchesCompany(text, input.company, input.companyAliases);
  // A Stripe receipt email can also carry the original invoice. Trust its
  // distinct heading only with an exact file/number match.
  const receiptInvoice = title === "invoice" && kind === "invoice" && /^ *invoice *$/im.test(head) &&
    documentKind(input.subject) === "receipt" && number && input.filename === "Invoice-" + number + ".pdf";
  const complete = title !== "unknown" && number && issueDate && amount &&
    currency &&
    (receiptInvoice || documentKind(hints) === "unknown" || documentKind(hints) === title);
  const reason = input.obstacle ??
    (!complete
      ? "incomplete"
      : !clean(input.company)
      ? "company_missing"
      : !billMatches
      ? "company_mismatch"
      : !input.verified
      ? "unverified_sender"
      : input.approvalRequired || recovered
      ? "approval_required"
      : "matched");
  return {
    kind,
    ...(linkedInvoiceNumber ? { linkedInvoiceNumber } : {}),
    number,
    issueDate,
    amount,
    currency,
    confident: reason === "matched",
    reason,
  };
}

// Check file signatures before preview or export and choose the extension from
// the bytes. Neither a sender-controlled MIME type nor a filename proves format.
export function invoiceMedia(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { contentType: "image/jpeg", extension: "jpg" };
  }
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b)) {
    return { contentType: "image/png", extension: "png" };
  }
  if (new TextDecoder().decode(bytes.subarray(0, 5)) === "%PDF-") {
    return { contentType: "application/pdf", extension: "pdf" };
  }
  return null;
}

export function invoiceFilename(input: string, extension: string) {
  const stem = input.replace(/\.[^.]+$/, "").replace(/[^\p{L}\d _-]+/gu, "_")
    .trim().slice(0, 100);
  return (stem || "invoice") + "." + extension;
}
