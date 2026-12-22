// Generate a review copy of labelled fields only. No email body, arbitrary HTML,
// addresses of other participants, URLs, quoted text or supplier art enters the PDF.
import { classifyInvoice, documentKind, likelyDocument } from "./invoice-classifier.ts";
import { quotedHtmlStart, quotedTextLine } from "./quoted-reply.ts";
import { stripHtmlToText } from "./text-extract.ts";
import { sha256Hex } from "./cloud-save.ts";

export type BodySource = {
  sender: string;
  subject: string;
  text: string | null;
  html?: string | null;
  reply: boolean;
};

const marker = /^(?:re|fw|fwd|sv|vs|aw|wg|tr|rv|enc|res|答复|转发|返信|転送)\s*[:：]/iu;
const quoted =
  /^\s*>|(?:^|\s)(?:forwarded message|begin forwarded|original message|message transféré|videresendt melding|wrote:|skrev:|schrieb:|a écrit :|escribió:)|^\s*(?:from|cc|bcc|subject|reply-to|sent|fra|til|emne|von|betreff)\s*:/imu;

export function couldBeBodyInvoice(subject: string) {
  return likelyDocument(subject) && !marker.test(subject.trim());
}

// A subject mentioning an invoice is a reason to inspect the message, not a
// reason to create a task. Look for a document action near a visible link,
// a direct document URL, or specific instructions for retrieving it after login.
const retrieve =
  /(?<!\p{L})(?:view|see|open|download|access|retrieve|vis|se|åpne|åbn|öppna|last ned|ladda ner|hent|downloaden|ansehen|anzeigen|herunterladen|abrufen|ver|descargar|consultar|voir|télécharger|consulter|baixar|visualizar|scarica|visualizza)\b|查看|下载|下載|表示|ダウンロード|확인|다운로드/iu;
const location =
  /\b(?:portal(?:en)?|kundeportal(?:en)?|kundportal(?:en)?|kundenportal|my account|your account|billing page|billing dashboard|log ?in|sign in|logg inn|logga in|min side|mine sider|mina sidor|mit konto|din konto|nettbank(?:en)?|netbank(?:en)?|ditt konto)\b/iu;
const available =
  /\b(?:ready|available|issued|klar|tilgjengelig|tilgængelig|tillgänglig|ligger|finnes|finns|finner|hittar|bereit|disponible|disponível|disponibile)\b/iu;
const unrelated =
  /\b(?:unsubscribe|preferences|privacy|terms|support|help|contact us|view (?:this )?(?:email|in browser)|web version|read receipt|return receipt|confirm receipt|acknowledge receipt|receipt of|how to|tutorial|webinar|newsletter|template|free trial|invoice software|invoice automation|learn more|visit our website|read more|avmeld|meld deg av|personvern|kundeservice|lesebekreftelse|les i nettleser)\b/iu;

function actionableNotice(subject: string, text: string) {
  const kind = documentKind(subject);
  const matches = (s: string) => documentKind(s) === kind && likelyDocument(s);
  // Bound the context of each link so a footer never supplies the action
  // for a previous paragraph. Never request, store or send these URLs.
  let previous = 0;
  for (const hit of text.matchAll(/https?:\/\/[^\s<>"']+/giu)) {
    const label = text.slice(Math.max(previous, hit.index - 130), hit.index).trim().split(/\n\s*\n/).pop() ?? "";
    previous = hit.index + hit[0].length;
    if (hit[0].length > 4096 || !URL.canParse(hit[0])) continue;
    const url = new URL(hit[0]);
    if (!url.hostname.includes(".") || url.username || url.password) continue;
    const path = url.pathname.replace(/[-_/]+/g, " ");
    if (unrelated.test(path) || unrelated.test(label.slice(-60))) continue;
    if (matches(path) || /\.pdf$/i.test(url.pathname)) return true;
    if (
      matches(label) &&
      (available.test(label) || /(?:\b(?:link|lenke|her|here|lien|enlace|PDF)\b|\d{2,})/iu.test(label))
    ) {
      return true;
    }
    if (retrieve.test(label) && (matches(label) || location.test(label) || /\bPDF\b/i.test(label))) return true;
    if ((available.test(subject) || available.test(label)) && (retrieve.test(label) || location.test(label))) {
      return true;
    }
  }
  // A portal may deliberately send no clickable link. Require directions
  // to a specific place, not just "your invoice is ready".
  return text.split(/[.!?\n]+/).some((line) =>
    line.length <= 300 && !unrelated.test(line) && matches(line) && location.test(line) &&
    (retrieve.test(line) || available.test(line))
  );
}

// null means the body cannot be assessed reliably. Never retire an older
// notice on an unreadable, quoted, truncated or ambiguous message.
export function hasInvoicePortal(source: BodySource): boolean | null {
  const { text, subject, html } = source;
  if (
    source.reply || !couldBeBodyInvoice(subject) ||
    (text && (text.length > 30_000 || quoted.test(text) || quotedTextLine(text) >= 0)) ||
    (html &&
      (html.length > 250_000 || quotedHtmlStart(html) >= 0 ||
        /<blockquote\b|gmail_quote|divRplyFwdMsg|yahoo_quoted/i.test(html)))
  ) return null;
  const visible = html ? stripHtmlToText(html, { keepLinks: true }) : "";
  if (!text?.trim() && !visible.trim()) return null;
  if (
    /\b(?:read receipt|return receipt|confirm receipt|acknowledge receipt|receipt of|how to|tutorial|webinar|newsletter|invoice software|invoice automation|lesebekreftelse)\b/iu
      .test(subject)
  ) return false;
  return Boolean((text && actionableNotice(subject, text)) || (visible && actionableNotice(subject, visible)));
}

// The xref offsets and stream length are exact because the entire PDF source is
// ASCII. All values become literal hex strings, never syntax or active content.
function summaryPdf(title: string, sender: string, number: string, date: string, total: string) {
  const encoder = new TextEncoder();
  const hex = (s: string) => Array.from(encoder.encode(s), (b) => b.toString(16).padStart(2, "0")).join("");
  const label = (s: string, x: number, y: number, size: number, bold = false) =>
    `BT /${bold ? "F2" : "F1"} ${size} Tf ${x} ${y} Td <${hex(s)}> Tj ET`;
  const stream = [
    "0.13 0.27 0.87 rg",
    label("MCPEmails", 56, 770, 16, true),
    "0.08 0.11 0.18 rg",
    label(title, 56, 697, 30, true),
    label("Extracted from email. Check the original message before recording this document.", 56, 671, 11),
    ...[["Sender", sender], ["Document number", number], ["Issue date", date], ["Total", total]].flatMap(
      ([key, value], i) => {
        const y = 594 - i * 98;
        return [
          "0.85 0.87 0.92 RG",
          `56 ${y + 26} m 539 ${y + 26} l S`,
          "0.35 0.40 0.50 rg",
          label(key, 56, y, 11),
          "0.08 0.11 0.18 rg",
          label(value, 56, y - 26, Math.min(18, Math.floor(470 / value.length)), true),
        ];
      },
    ),
    "0.35 0.40 0.50 rg",
    label("Review copy generated by MCPEmails. The original email remains in your inbox.", 56, 70, 10),
  ].join("\n") + "\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
  ];
  let pdf = "%PDF-1.4\n";
  const refs = ["0000000000 65535 f "];
  objects.forEach((obj, i) => {
    refs.push(String(pdf.length).padStart(10, "0") + " 00000 n ");
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const start = pdf.length;
  pdf += `xref\n0 ${refs.length}\n${
    refs.join("\n")
  }\ntrailer\n<< /Size ${refs.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return encoder.encode(pdf);
}

export async function bodyInvoice(source: BodySource) {
  const { text, subject, html } = source;
  const sender = source.sender.trim().toLowerCase();
  if (
    !text || text.length > 30_000 || source.reply || !couldBeBodyInvoice(subject) ||
    quoted.test(text) || quotedTextLine(text) >= 0 || quotedHtmlStart(html) >= 0 ||
    (html && /<blockquote\b|gmail_quote|divRplyFwdMsg|yahoo_quoted/i.test(html)) ||
    sender.length > 72 || !/^[a-z0-9_.+%-]+@[a-z0-9.-]+\.[a-z]{2,63}$/i.test(sender)
  ) return null;
  const fields = classifyInvoice({ subject, filename: "", text, company: "", verified: false });
  if (
    !fields || !fields.number || !fields.amount || !fields.issueDate || !fields.currency ||
    !/^[a-z0-9][a-z0-9./_-]{1,59}$/i.test(fields.number) ||
    fields.kind === "unknown" || documentKind(subject) !== fields.kind ||
    documentKind(text.slice(0, 1000)) !== fields.kind
  ) return null;
  const kind = fields.kind === "invoice"
    ? "Invoice"
    : fields.kind === "receipt"
    ? "Receipt"
    : fields.kind === "refund"
    ? "Refund"
    : "Credit note";
  const issueDate = fields.issueDate.replace(/[年月]/g, "-");
  const bytes = summaryPdf(kind + " summary", sender, fields.number, issueDate, fields.amount + " " + fields.currency);
  return {
    fields: { ...fields, confident: false, reason: "email_body" },
    file: {
      bytes,
      contentType: "application/pdf",
      filename: "invoice-summary.pdf",
      hash: await sha256Hex(bytes),
    },
  };
}
