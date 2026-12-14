import { classifyInvoice, regionalFields } from '../../../../../supabase/functions/mcp-server/invoice-classifier.ts';
import type { InvoiceCandidate } from './engine.ts';

// Keep the original classifier's exclusions. Add local terms before promoting
// a generic scan, even when its filename looks like an invoice.
const excluded = [
  /payment advice|remittance advice|rappel (?:de )?facture impay[ée]e/iu,
  /betalingsvarsel|inkassovarsel|lønnsslipp|kontoauszug|lieferschein|zahlungserinnerung/iu,
  /recordatorio de pago|extracto bancario|confirmación de pedido|nómina|albarán/iu,
  /relance de paiement|rappel de paiement|relevé (?:bancaire|de compte)|bulletin de paie|bon de (?:livraison|commande)/iu,
  /lembrete de pagamento|extrato bancário|orçamento|holerite|confirmação de pedido/iu,
  /sollecito di pagamento|estratto conto|busta paga|conferma d'ordine/iu,
  /報價單|银行对账单|銀行對賬單|工资单|付款提醒|催款通知|送货单|納品書|給与明細|督促状|注文確認|급여명세서|거래명세서|납부독촉|주문확인/iu,
];

function normalize(text: string) {
  return text.normalize('NFKC')
    // Letter-spaced titles from scan headers, never free-form body words.
    .replace(/^(?:i *n *v *o *i *c *e|f *a *t *t *u *r *a|f *a *c *t *u *r *[ae]|f *a *k *t *u *r *a|r *e *c *h *n *u *n *g)(?=\s|$)/gim, title => title.replaceAll(' ', ''))
    .replace(/[^\S\n]+/g, ' ')
    .replace(/([\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Hangul}]) (?=[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Hangul}])/gu, '$1');
}

// Translate only field labels. NFKC turns º into o, including in "n.º".
function numberLabels(text: string) {
  return text
    .replace(/\b(?:n[uú]mero|numéro|n[.]?[o°]|n[.]|nr[.]?) ?(?:de la |de |da |d['’]|della )?(?:factura|facture|fatura|nota fiscal|fattura|recibo|ricevuta)\b/giu, 'Invoice number')
    .replace(/(?:invoice|receipt|credit (?:note|memo)|factura(?: rectificativa)?|facture|faktura|rechnungs?|fattura|fatura|nota fiscal|kreditnota|kvittering|gutschrift|quittung|recibo|reçu|ricevuta|scontrino|avoir|nota (?:di credito|de crédito))[ ._-]*(?:number|nummer|numéro|n[uú]mero|n[.]?[o°][.]?|n[.]|nr[.]?|id|#)(?=[ :#-]|\d|\n)/giu, 'Invoice number ')
    .replace(/(?:請求書|領収書|伝票)番号|(?:发票|收据)(?:号码|号)|(?:發票|收據)(?:號碼|號)|(?:승인|계산서|청구서|영수증|문서)번호/gu, 'Invoice number ');
}

const dateLabel = /\b(?:date of issue|date issued|issue date|invoice date|receipt date|fakturadato|utstedelsesdato|rechnungsdatum|ausstellungsdatum|belegdatum|date de facturation|date (?:de (?:la )?facture|d['’][ée]mission)|fecha de (?:la )?factura|fecha de emisi[oóòôõö]n|data (?:della |da )?(?:fattura|fatura)|data (?:di )?emissione|data de emiss[aãáàâä][oóòôõö])(?![\p{L}\d])|^ *(?:date|dato|data|fecha|datum)\b|発行年月日|発行日|請求日|開票日期|开票日期|發票日期|发票日期|작성일자?|발행일자?|발급일자?/gimu;
const numericDate = /^\s*:?\s*(\d{4} *([-./]) *\d{1,2} *\2 *\d{1,2}\.?|\d{4} *年 *\d{1,2} *月 *\d{1,2} *日|\d{4} *년 *\d{1,2} *월 *\d{1,2} *일|\d{1,2} *([./-]) *\d{1,2} *\3 *\d{4})(?!\d)/u;

// Do not feed locale-specific or ambiguous day/month strings to Date.parse.
// Build a small dictionary only when a scan contains a written month.
const monthNumbers = new Map<string, number>();
function monthNumber(name: string) {
  if (!monthNumbers.size) {
    for (const locale of ['en', 'nb', 'es', 'fr', 'de', 'pt', 'it']) {
      for (const month of ['short', 'long'] as const) {
        const formatter = new Intl.DateTimeFormat(locale, { month, timeZone: 'UTC' });
        for (let i = 0; i < 12; i++) {
          const word = formatter.format(Date.UTC(2024, i, 1)).replace(/\.$/, '').toLowerCase();
          monthNumbers.set(word, i + 1);
        }
      }
    }
  }
  return monthNumbers.get(name.toLowerCase());
}

const namedDate = /^ *:? *((?:(\d{1,2})\.? (?:de )?(\p{L}{3,12})\.? (?:de )?|(\p{L}{3,12})\.? (\d{1,2}),? )(\d{4}))(?!\d)/u;

function issueDate(text: string) {
  const dates = new Set<string>();
  for (const match of text.matchAll(dateLabel)) {
    const after = match.index + match[0].length;
    const tail = text.slice(after, after + 50);
    const numeric = numericDate.exec(tail)?.[1]?.replace(/ /g, '').replace(/\.$/, '');
    let value, year, month, day;
    if (numeric) {
      value = numeric;
      const [a, b, c] = value.split(/[-./年月日년월일]/u).map(Number);
      const english = /^(?:invoice date|receipt date|date of issue|date issued|issue date|date)$/i.test(match[0].trim());
      [year, month, day] = a > 999 ? [a, b, c] : b > 12 && english ? [c, a, b] : [c, b, a];
    } else {
      const named = namedDate.exec(tail);
      if (!named) continue;
      value = named[1];
      day = Number(named[2] || named[5]);
      month = monthNumber(named[3] || named[4]);
      year = Number(named[6]);
      if (!month) return null;
    }
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    dates.add(value);
  }
  return dates.size === 1 ? [...dates][0] : null;
}

const totalLabel = [
  /\b(?:grand total|total(?: due| amount| ttc| incl\.? vat| a pagar| da fatura| geral)?|amount due|balance due|sum inkl\.? mva|til betaling|gesamtbetrag|gesamtsumme|endbetrag|zu zahlen|rechnungsbetrag|bruttobetrag|importe total|importe a pagar|monto total|valor total(?: da nota)?|totale(?: (?:fattura|documento|da pagare))?|importo totale|montant (?:à payer|ttc)|net à payer)\b/iu,
  /å betale|价税合计|價稅合計|总金额|總金額|应付金额|應付金額|合计(?:金额)?|合計(?:金額)?|(?:ご)?請求金額|お支払金額|합계(?:금액)?|청구금액|총액|결제금액/u,
];
const unit = /USD|EUR|NOK|DKK|SEK|GBP|AUD|CAD|JPY|CHF|BRL|INR|CNY|KRW|NZD|PLN|CZK|AED|SAR|Kč|zł|CA\$|A\$|NZ\$|MXN|HKD|TWD|RMB|人民币|人民幣|€|£|₹|₩|US\$|R\$|\$|¥|kr|円|元|원/u;
const money = new RegExp(
  String.raw`^\s*:?\s*(?:\((?:小写|小寫|税込|税込み)\)\s*:?\s*)?(${unit.source})?\s*(-?\d[\d., ]{0,23})\s*(${unit.source})?(?![\d.,a-z])`, 'iu',
);
const symbols: Record<string, string> = {
  '€': 'EUR', '£': 'GBP', '₹': 'INR', '₩': 'KRW', 원: 'KRW', 円: 'JPY',
  'US$': 'USD', 'CA$': 'CAD', 'A$': 'AUD', 'NZ$': 'NZD', 'KČ': 'CZK', 'ZŁ': 'PLN', 'R$': 'BRL', RMB: 'CNY', 人民币: 'CNY', 人民幣: 'CNY',
};
const ambiguous: Record<string, string[]> = {
  '$': ['USD', 'CAD', 'AUD', 'NZD', 'MXN', 'HKD', 'TWD'],
  '¥': ['JPY', 'CNY'], KR: ['NOK', 'DKK', 'SEK'], 元: ['CNY', 'TWD'],
};

// OCR can turn a narrow thousands space into a digit. When an explicit
// net/tax/gross summary is present, reject inconsistent readings instead of
// silently exporting the larger amount or "repairing" a digit.
function consistentSummary(text: string, amount: string) {
  const minor = (v: string) => {
    const match = /^(-?\d[\d., ]{0,19})[.,](\d{2})$/.exec(v.trim());
    return match ? BigInt(match[1].replace(/[., ]/g, '') + match[2]) : null;
  };
  const gross = minor(amount);
  if (gross === null) return true;
  const summary = /^(?:total ht|montant hors taxes|net amount|nettobetrag|sum ekskl\.? mva|base imponible|imponibile)\s*:? *([^\n]{1,48})\n((?:(?:montant )?(?:tva|vat|mwst\.?|mva|iva|umsatzsteuer) [^\n]{1,48}\n){1,6})(?:[^\d\n]{0,28}\n){0,2}(?=total\b|net [aà] payer|amount due|gesamtbetrag|å betale|totale\b)/gimu;
  const parse = (line: string) => {
    const value = line.match(/^(?:(?:[A-Z]{3}|[€£$]) *)?(-?\d[\d., ]{0,20})(?: *(?:[A-Z]{3}|[€£$]))?$/iu);
    return value ? minor(value[1]) : null;
  };
  for (const group of text.matchAll(summary)) {
    let expected = parse(group[1]);
    if (expected === null) return false;
    const taxes = group[2].trim().split('\n');
    for (const line of taxes) {
      const tax = parse(line.replace(/^(?:montant )?\S+ (?:amount )?(?:[\d.,]+ *% *)?/i, ''));
      if (tax === null) return false;
      // A lost thousands separator can add the same spurious digit to
      // both net and gross. Cross-check a single printed rate independently.
      const rate = taxes.length === 1 && line.match(/ (\d{1,2})(?:[.,](\d{1,2}))? *%/);
      if (rate) {
        const basisPoints = BigInt(rate[1] + (rate[2] ?? '').padEnd(2, '0'));
        const delta = expected * basisPoints - tax * BigInt(10000);
        if (delta < -BigInt(20000) || delta > BigInt(20000)) return false;
      }
      expected += tax;
    }
    if (expected !== gross) return false;
  }
  return true;
}

function totals(text: string) {
  const found = new Map<string, { amount: string; currency: string }>();
  const labels = new RegExp(totalLabel.map(label => label.source).join('|'), 'giu');
  for (const label of text.matchAll(labels)) {
    const start = label.index + label[0].length;
    const match = money.exec(text.slice(start, start + 90));
    if (!match) continue;
    const amount = match[2].trim();
    const units = [match[1], match[3]].filter(Boolean).map(s => symbols[s.toUpperCase()] ?? s.toUpperCase());
    const currency = units.find(u => !ambiguous[u]);
    if (!currency || units.some(u => u !== currency && !ambiguous[u]?.includes(currency))) return null;
    // Reject mixed thousands separators, partial decimals, and OCR-corrupted sums.
    if (!/^-?(?:\d+(?:[.,]\d{2})?|\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\d{1,3}(?:\.\d{3})+(?:,\d{2})?|\d{1,3}(?: \d{3})+(?:[.,]\d{2})?)$/.test(amount)) return null;
    found.set(currency + amount, { amount, currency });
  }
  const candidate = found.size === 1 ? [...found.values()][0] : null;
  return candidate && consistentSummary(text, candidate.amount) ? candidate : null;
}

// A first pass may contain a recognizable script but no legible title.
// Check exclusions even when the classifier has no document kind yet.
export function canRetryOcr(item: InvoiceCandidate, text: string) {
  const page = normalize(text.slice(0, 60_000));
  if (excluded.some(pattern => pattern.test(page) || pattern.test(normalize(item.filename)))) return false;
  return !!classifyInvoice({
    subject: item.kind, filename: item.filename, text: page, verified: false, company: '',
    allowUnlabelledImage: true, obstacle: 'image',
  });
}

export function parseOcr(item: InvoiceCandidate, company: string, text: string): InvoiceCandidate | null {
  const page = normalize(text.slice(0, 60_000));
  if (!page.trim()) return item.kind === 'unknown' ? null : { ...item, confident: false };
  if (excluded.some(pattern => pattern.test(page) || pattern.test(normalize(item.filename)))) return null;
  const head = page.slice(0, 1000);
  const credit = /factura rectificativa|nota de cr[eé]dito|貸項通知單|红字发票|수정세금계산서/iu.test(head);
  // The Korean title is often printed in a decorative font. Only recover it
  // when all three standard tax-invoice fields are independently present.
  const koreanTax = /승인번호 *:? *[0-9]/u.test(head) && /작성일자/u.test(head) && /공급받는자/u.test(head);
  const subject = credit || item.kind === 'credit' ? 'credit note'
    : koreanTax || /\bnota fiscal\b/iu.test(head) ? 'invoice' : item.kind;
  const fields = classifyInvoice({
    subject, filename: item.filename, text: page, company, verified: false, obstacle: 'image',
  });
  if (!fields) return null;
  // OCR flattens adjacent header cells onto one line and their values onto
  // the next. Require the paired labels and the original ID and date tokens.
  const localized = regionalFields(numberLabels(page), fields.kind)
    .replace(/^invoice number *:?[ ]+(?:invoice date|date of issue|fakturadato|rechnungsdatum|fecha de (?:factura|emisi[oó]n)|data (?:fattura|de emiss[aã]o)|date de facturation)\b[^\n]{0,70}\n([\p{L}\d/._-]{2,60}) (?=\d{1,4}[./ -])/gimu,
      'Invoice number $1\nInvoice date ')
    .replace(/^net a payer\b/gim, 'Net à payer');
  // Do not return the first digits of an OCR-fragmented ID as if complete.
  const brokenId = /invoice number *:? *[\w./-]+[:|]\d/iu.test(localized);
  const identifiers = classifyInvoice({
    subject, filename: item.filename, text: localized, company, verified: false, obstacle: 'image',
  });
  const total = totals(localized);
  return {
    ...item, kind: credit ? 'credit' : fields.kind,
    number: brokenId ? null : identifiers?.number ?? null, issueDate: issueDate(localized),
    currency: total?.currency ?? null, amount: total?.amount ?? null,
    confident: false, reason: 'ocr_review',
  };
}
