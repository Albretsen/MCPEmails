// No network or model calls. These types also form the private dashboard wire
// contract. Raw text, conversation excerpts and extracted images never cross it.
export type InvoiceContext = { workspaceId: string; userId: string; inboxId: string };
export type InvoiceScan = { since: string; until: string; company: string; cursor?: string };
export type InvoiceDestination = { type: "email" | "google_drive" | "onedrive"; value: string };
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
  /(?:invoice|receipt|credit (?:note|memo)|factura|facture|faktura|rechnungs?|fattura|fatura|kreditnota|kvittering|請求書|发票|영수증)[ ._-]*(?:number|nummer|numéro|número|n[º°]|n\.|nr\.?|no\.?|id|#|番号|号码|번호)\s*[:#-]?\s*([\p{L}\d][\p{L}\d/._-]{1,60})/giu;
const dateLabel =
  /(?:date of issue|date issued|issue date|invoice date|receipt date|fakturadato|rechnungsdatum|date de facturation|fecha de factura|data fattura|data de emissão|発行日|开票日期|발행일|(?<!due |payment |expiry |delivery )\bdate\b|\bdato\b)\s*:?\s*(\d{4}[-./年]\d{1,2}[-./月]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{1,2}\.? [A-Za-z]{3,9} \d{4}|[A-Za-z]{3,9} \d{1,2},? \d{4})/iu;
const totalLabel =
  /(?:\btotal(?: due| amount| ttc| incl\. vat)?|amount due|balance due|å betale|å betala|sum inkl\.? mva|gesamtbetrag|endbetrag|zu zahlen|importe total|totale|til betaling|beløp å betale|montant à payer|合計|价税合计|합계)\s*:?\s*(USD|EUR|NOK|DKK|SEK|GBP|AUD|CAD|JPY|CHF|BRL|INR|CNY|KRW|NZD|PLN|€|£|₹|₩|US\$|\$|¥|kr)?\s*(-?\d[0-9., ]{0,21})\s*(USD|EUR|NOK|DKK|SEK|GBP|AUD|CAD|JPY|CHF|BRL|INR|CNY|KRW|NZD|PLN|€|£|₹|₩)?/giu;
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
  if (receipt.test(text.replace(/(?:on|upon|after) receipt/gi, ""))) return "receipt";
  if (invoice.test(text)) return "invoice";
  return "unknown";
}

export function likelyDocument(text: string) {
  return documentKind(text) !== "unknown" && !exclude.test(text) && !sensitive.test(text);
}

function matchesCompany(text: string, name: string) {
  const company = clean(name);
  if (company.length < 3) return false;
  const names = new Set<string>();
  for (const match of text.matchAll(customer)) {
    const line = text.slice(match.index + match[0].length, match.index + match[0].length + 240);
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
    fields = [Number(parts[2]), monthIndex + 1, Number(parts[0] === month ? parts[1] : parts[0])];
  }
  // Preserve the original notation for ambiguous local dates. A month-first
  // date is unambiguous when the second field cannot be a month.
  const [y, m, d] = fields[0] > 999 ? fields : fields[1] > 12 ? [fields[2], fields[0], fields[1]] : fields.reverse();
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? value : null;
}

function totals(text: string) {
  const symbols: Record<string, string> = { "€": "EUR", "£": "GBP", "₹": "INR", "₩": "KRW" };
  const results = new Map<string, { amount: string; currency: string }>();
  for (const m of text.matchAll(totalLabel)) {
    const left = m[1]?.toUpperCase();
    const right = m[3]?.toUpperCase();
    const prefix = left === "US$" ? "USD" : symbols[left] ?? left;
    const suffix = symbols[right] ?? right;
    // A bare $, ¥ or kr is ambiguous. Require an explicit currency code.
    const allowed = prefix === "$"
      ? ["USD", "CAD", "AUD", "NZD"]
      : prefix === "¥"
      ? ["JPY", "CNY"]
      : prefix === "KR"
      ? ["NOK", "SEK", "DKK"]
      : null;
    if (allowed ? !allowed.includes(suffix) : prefix && suffix && prefix !== suffix) {
      return { amount: null, currency: null };
    }
    const unit = suffix || prefix;
    if (!unit) continue;
    const amount = m[2].trim();
    if (!/^-?\d+(?:[,. ]\d{3})*(?:[,.]\d{2})?$/.test(amount)) continue;
    const currency = symbols[unit] ?? unit;
    results.set(currency + amount, { amount, currency });
  }
  return results.size === 1 ? Array.from(results.values())[0] : { amount: null, currency: null };
}

export type Evidence = {
  subject: string;
  filename: string;
  text: string;
  verified: boolean;
  company: string;
  // A non-null obstacle always disables automatic delivery.
  obstacle?: "locked" | "portal" | "image" | "too_large" | "unreadable" | "incomplete";
  approvalRequired?: boolean;
  allowUnlabelledImage?: boolean;
};

export function classifyInvoice(input: Evidence) {
  const hints = input.subject + " " + input.filename;
  const text = input.text.slice(0, 60_000).normalize("NFKC");
  const head = text.slice(0, 1000);
  if (exclude.test(hints) || exclude.test(head) || sensitive.test(hints) || sensitive.test(text)) return null;
  const title = documentKind(head);
  const kind = title === "unknown" ? documentKind(hints) : title;
  if (
    (kind === "unknown" && !(input.obstacle === "image" && input.allowUnlabelledImage)) ||
    (input.obstacle === "image" && /logo|signature|banner|avatar/i.test(input.filename))
  ) {
    return null;
  }
  const numbers = new Set(Array.from(text.matchAll(numberLabel), (match) => match[1]).filter((n) => /\d/.test(n)));
  const number = numbers.size === 1 ? Array.from(numbers)[0] : null;
  const issueDate = validDate(dateLabel.exec(text)?.[1]);
  const { amount, currency } = totals(text);
  const billMatches = matchesCompany(text, input.company);
  const complete = title !== "unknown" && number && issueDate && amount && currency &&
    (documentKind(hints) === "unknown" || documentKind(hints) === title);
  const reason = input.obstacle ??
    (!complete
      ? "incomplete"
      : !billMatches
      ? "company_mismatch"
      : !input.verified
      ? "unverified_sender"
      : input.approvalRequired
      ? "approval_required"
      : "matched");
  return { kind, number, issueDate, amount, currency, confident: reason === "matched", reason };
}

// Check file signatures before preview or export and choose the extension from
// the bytes. Neither a sender-controlled MIME type nor a filename proves format.
export function invoiceMedia(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { contentType: "image/jpeg", extension: "jpg" };
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b)) {
    return { contentType: "image/png", extension: "png" };
  }
  if (new TextDecoder().decode(bytes.subarray(0, 5)) === "%PDF-") {
    return { contentType: "application/pdf", extension: "pdf" };
  }
  return null;
}

export function invoiceFilename(input: string, extension: string) {
  const stem = input.replace(/\.[^.]+$/, "").replace(/[^\p{L}\d _-]+/gu, "_").trim().slice(0, 100);
  return (stem || "invoice") + "." + extension;
}
