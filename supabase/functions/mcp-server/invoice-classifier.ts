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
  kind: "invoice" | "receipt" | "credit" | "unknown";
  number: string | null;
  amount: string | null;
  currency: string | null;
  issueDate: string | null;
  confident: boolean;
  reason: string;
};

const invoice = /invoice|faktur[ae]|rechnung|factur[ae]|fattura|fatura|請求書|发票|發票|청구서|계산서/iu;
const receipt = /receipt|kvittering|quittung|kassenbon|reçu|recibo|ricevuta|scontrino|kvitto|領収書|收据|收據|영수증/iu;
const credit =
  /credit[ _-]?(?:note|memo)|kredit(?:nota|note|rechnung)|gutschrift|\bavoir\b|nota (?:di credito|de crédito)|クレジットノート|贷项通知单|대변전표/iu;
const exclude =
  /payment reminder|payment request|overdue notice|account statement|invoice summary|invoice template|invoice reminder|order acknowledgement|delivery note|packing slip|purring|betalingspåminnelse|mahnung|order confirmation|ordrebekreftelse|auftragsbestätigung|pro[ -]?forma|quotation|\bquote\b|\bestimate\b|\btilbud\b|\bdevis\b|\bangebot\b|\bpresupuesto\b|\bpreventivo\b|見積書|报价单|견적서/iu;
const sensitive =
  /payslip|lønnsslipp|gehaltsabrechnung|passport|bank statement|kontoutskrift|medical record|test result|patient|confidential|tax return|policy schedule/iu;
const numberLabel =
  /(?:invoice|receipt|credit (?:note|memo)|factura|facture|faktura|rechnungs?|fattura|fatura|kreditnota|kvittering|請求書|发票|영수증)[ ._-]*(?:number|reference|nummer|numéro|número|n[º°]|n\.|nr\.?|no\.?|id|#|番号|号码|번호)\s*[:#-]?\s*([\p{L}\d][\p{L}\d/._-]{1,60})(?![\p{L}\d/._\x00-])/giu;
const dateLabel =
  /(?:date of issue|date issued|issue date|invoice date|receipt date|fakturadato|rechnungsdatum|date de facturation|fecha de factura|data fattura|data de emissão|発行日|开票日期|발행일|(?<!due |payment |expiry |delivery )\bdate\b|\bdato\b)\s*:?\s*(\d{4}[-./年]\d{1,2}[-./月]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{1,2}\.? [A-Za-z]{3,9} \d{4}|[A-Za-z]{3,9} \d{1,2},? \d{4})/iu;
const totalLabel =
  /(?:(?<!tax |vat |mva |net |sub )\btotal(?: due| amount| ttc| incl\. vat| \((?:including|incl\.?) (?:tax|vat)\)| in(?= [A-Z]{3}\b))?|amount due|balance due|å betale|å betala|sum inkl\.? mva|gesamtbetrag|endbetrag|zu zahlen|importe total|totale|til betaling|beløp å betale|montant à payer|合計|价税合计|합계)\s*:?\s*(USD|EUR|NOK|DKK|SEK|GBP|AUD|CAD|JPY|CHF|BRL|INR|CNY|KRW|NZD|PLN|€|£|₹|₩|US\$|\$|¥|kr)?\s*(-?\d[0-9., ]{0,21})\s*(USD|EUR|NOK|DKK|SEK|GBP|AUD|CAD|JPY|CHF|BRL|INR|CNY|KRW|NZD|PLN|€|£|₹|₩|kr|\$|¥)?(?![\d.,]|[\p{L}])/giu;
const customer =
  /(?:bill(?:ed)? to|customer(?: name)?(?!\s*(?:number|id|no\.|#|support|service))|invoice to|kunde(?:navn)?(?!nr|nummer)|fakturamottaker|faktura til|rechnung an|rechnungsempfänger|facturé à|cliente|destinatario|faturado a|請求先|购买方|공급받는자)\s*[:：]?\s*/giu;
// PDF text often has columns collapsed into a single line. Only a labelled
// field may terminate a name mid-line. A prefix of a different business must
// never qualify (e.g. "Demo" vs "Demo Consulting").
const nextField =
  /\n|\s+(?=(?:invoice (?:number|date|no\.?|#)|date of issue|issue date|due date|receipt (?:number|date|#)|billing address|address:|ship to|customer (?:number|id)|item description|description\s+qty|faktura(?:dato|nr|nummer)|forfallsdato|kundenr|rechnungs(?:nummer|datum)|betrag|date de facturation|total(?:\s+due)?[ :]|amount due|å betale|gesamtbetrag)\s*)/iu;
const clean = (v: string) => v.normalize("NFKC").toLowerCase().replace(/[^\p{L}\d]+/gu, " ").trim();

export function documentKind(text: string): InvoiceCandidate["kind"] {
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

function matchesCompany(text: string, name: string) {
  const company = clean(name);
  if (company.length < 3) return false;
  const names = new Set<string>();
  for (const match of text.matchAll(customer)) {
    const line = text.slice(
      match.index + match[0].length,
      match.index + match[0].length + 240,
    );
    names.add(clean(line.split(nextField, 1)[0]));
    if (names.size > 1) return false;
  }
  return names.size === 1 && names.has(company);
}

function validDate(value: string | undefined): string | null {
  if (!value) return null;
  let fields = value.split(/[./年月-]/).map(Number);
  if (/[A-Za-z]/.test(value)) {
    const parts = value.toLowerCase().replace(/[,.]/g, "").split(" ");
    const month = Number.isNaN(Number(parts[0])) ? parts[0] : parts[1];
    const monthIndex = "january february march april may june july august september october november december"
      .split(" ").findIndex((m) => month === m || month === m.slice(0, 3));
    if (monthIndex === -1) return null;
    fields = [
      Number(parts[2]),
      monthIndex + 1,
      Number(parts[0] === month ? parts[1] : parts[0]),
    ];
  }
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

function totals(text: string) {
  const symbols: Record<string, string> = {
    "€": "EUR",
    "£": "GBP",
    "₹": "INR",
    "₩": "KRW",
    "US$": "USD",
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
      if (ambiguous[label]) markers.add(label);
      else units.add(symbols[label] ?? label);
    }
    if (!labels.some((label) => !ambiguous[label])) review = true;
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
    if (!m.slice(2).every((v) => money.test(v.trim()))) return null;
    const cents = (v: string) =>
      BigInt(
        v.replace(/[., ]/g, "") + (/[.,]\d{2}$/.test(v.trim()) ? "" : "00"),
      );
    if (cents(m[2]) + cents(m[3]) !== cents(m[4])) return null;
    totals.set(m[1] + m[4], { amount: m[4].trim(), currency: m[1] });
  }
  return {
    date: validDate(row[2]),
    total: totals.size === 1 ? [...totals.values()][0] : null,
  };
}

export type Evidence = {
  subject: string;
  filename: string;
  text: string;
  verified: boolean;
  company: string;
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
  if (
    exclude.test(hints) || exclude.test(head) || sensitive.test(hints) ||
    sensitive.test(text)
  ) return null;
  const title = documentKind(head);
  const kind = title === "unknown" ? documentKind(hints) : title;
  if (
    (kind === "unknown" &&
      !(input.obstacle === "image" && input.allowUnlabelledImage)) ||
    (input.obstacle === "image" &&
      /logo|signature|banner|avatar/i.test(input.filename))
  ) {
    return null;
  }
  const numbers = new Set(
    Array.from(text.matchAll(numberLabel), (match) => match[1]).filter((n) => /\d/.test(n)),
  );
  const number = numbers.size === 1 ? Array.from(numbers)[0] : null;
  const columns = columnFields(text, number);
  const dates = Array.from(text.matchAll(new RegExp(dateLabel.source, "giu")));
  const labelled = dates.filter((match) => !/^(?:date|dato)\b(?! of issue| issued)/i.test(match[0]));
  const values = new Set((labelled.length ? labelled : dates).map((match) => match[1]));
  const dated = values.size === 1 ? validDate([...values][0]) : null;
  const paid = /^tax invoice paid\n(\d{1,2})(?:st|nd|rd|th) ([a-z]{3,9} \d{4}) - [A-Z]{3} [\d.,]+/im
    .exec(text);
  const issueDate = values.size ? dated : columns?.date ??
    (paid ? validDate(paid[1] + " " + paid[2]) : null);
  const direct = totals(text);
  const { amount, currency } = direct ?? columns?.total ?? { amount: null, currency: null };
  const recovered = raw !== text || !dated || !!columns || direct?.review ||
    /invoice reference\b/i.test(text);
  const billMatches = matchesCompany(text, input.company);
  const complete = title !== "unknown" && number && issueDate && amount &&
    currency &&
    (documentKind(hints) === "unknown" || documentKind(hints) === title);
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
