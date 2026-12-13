import {
  classifyInvoice,
  type InvoiceCandidate,
  type InvoiceDestination,
  invoiceFilename,
  invoiceMedia,
  type InvoiceScan,
  type InvoiceSource,
  likelyDocument,
} from "./invoice-classifier.ts";
import { sha256Hex } from "./cloud-save.ts";
import { SEND_MAX_BYTES } from "./file-limits.ts";

export type ScanMessage = {
  id: string;
  date: string;
  subject: string;
  sender: string;
  hasAttachments: boolean;
};

export type InvoiceFile = {
  bytes: Uint8Array;
  filename: string;
  contentType: string;
  hash: string;
};

type Manifest = { index: number; filename: string; mime_type: string; size_bytes: number };
export type InvoiceMailbox = {
  approvalRequired: boolean;
  email: string;
  search(since: number, until: number, limit: number, offset: number): Promise<{ messages: ScanMessage[]; more: boolean }>;
  attachments(id: string): Promise<{ manifest: Manifest[]; load(index: number): Promise<string | null> }>;
  verified(message: ScanMessage): Promise<boolean>;
  decode(base64: string): Uint8Array;
  extract(file: InvoiceFile): Promise<{ text: string; outcome: string; truncated: boolean; warnings: string[] }>;
  deliver(file: InvoiceFile, destination: InvoiceDestination, manual: boolean): Promise<void>;
};

const supported = (m: Manifest) =>
  /\.(pdf|jpe?g|png)$/i.test(m.filename) || /^(application\/pdf|image\/(jpeg|png))$/i.test(m.mime_type);
const PAGE_SIZE = 50;
const MAX_FILES = 6;

async function loadFile(entry: Manifest, data: string, mailbox: InvoiceMailbox) {
  const bytes = mailbox.decode(data);
  if (bytes.length > SEND_MAX_BYTES) return null;
  const media = invoiceMedia(bytes);
  if (!media) return null;
  return {
    filename: invoiceFilename(entry.filename, media.extension),
    contentType: media.contentType,
    hash: await sha256Hex(bytes),
    bytes,
  };
}

// A message id may point at a different message after a mailbox reset, and
// providers may reorder their attachments. Never send or display changed bytes.
export async function readInvoiceFile(
  mailbox: InvoiceMailbox,
  source: Pick<InvoiceSource, "messageId" | "attachmentId" | "hash">,
) {
  if (!source?.messageId || !/^\d{1,6}$/.test(source.attachmentId) || !/^[0-9a-f]{64}$/.test(source.hash)) return null;
  const attachments = await mailbox.attachments(source.messageId);
  const entry = attachments.manifest.find((m) => m.index === Number(source.attachmentId));
  if (!entry || !supported(entry) || entry.size_bytes > SEND_MAX_BYTES) return null;
  const data = await attachments.load(entry.index);
  if (!data) return null;
  const file = await loadFile(entry, data, mailbox);
  return file && file.hash === source.hash ? file : null;
}

type Page = { items: InvoiceCandidate[]; cursor: string | null };
export async function scanInvoicePage(mailbox: InvoiceMailbox, scan: InvoiceScan): Promise<Page> {
  const since = Date.parse(scan.since);
  const until = Date.parse(scan.until);
  const cursor = /^(\d{1,8}):(\d{1,6})$/.exec(scan.cursor || "0:0");
  if (!cursor || !Number.isFinite(since) || !Number.isFinite(until) || until < since || typeof scan.company !== "string") {
    throw new Error("invalid_scan");
  }
  const offset = Number(cursor[1]);
  const started = performance.now();
  const { messages, more } = await mailbox.search(since, until, PAGE_SIZE, offset);
  if (!messages.length && more) throw new Error("incomplete_search");
  const items: InvoiceCandidate[] = [];
  let bytesRead = 0;
  let files = 0;
  for (const [index, message] of messages.entries()) {
    const sender = message.sender.toLowerCase().trim();
    const timestamp = Date.parse(message.date);
    if (!Number.isFinite(timestamp) || timestamp < since || timestamp > until || sender === mailbox.email.toLowerCase()) {
      continue;
    }
    // Always advance at least one message. Cut a page before another costly
    // provider request, including messages with only unsupported attachments.
    if (index && (files >= MAX_FILES || performance.now() - started > 24_000)) {
      return { items, cursor: (offset + index) + ":0" };
    }
    const common = { sender, date: new Date(timestamp).toISOString(), messageId: message.id };
    const evidence = { subject: message.subject, company: scan.company, approvalRequired: mailbox.approvalRequired };
    const attachments = message.hasAttachments ? await mailbox.attachments(message.id) : null;
    const eligible = attachments?.manifest.filter(supported) ?? [];
    if (!attachments || !eligible.length) {
      // A link is never followed. No URL, subject or message body is retained.
      if (likelyDocument(message.subject)) {
        const result = classifyInvoice({ ...evidence, text: "", filename: "", verified: false, obstacle: "portal" });
        if (result) {
          items.push({
            ...common,
            ...result,
            attachmentId: "",
            filename: "",
            contentType: "",
            hash: await sha256Hex(new TextEncoder().encode("portal:" + mailbox.email + ":" + message.id)),
          });
        }
      }
      continue;
    }
    let verified: boolean | undefined;
    for (const [position, entry] of eligible.entries()) {
      if (index === 0 && position < Number(cursor[2])) continue;
      if (files >= MAX_FILES || (files > 0 && performance.now() - started > 24_000)) {
        return { items, cursor: (offset + index) + ":" + position };
      }
      if (entry.mime_type.startsWith("image/") && !likelyDocument(entry.filename + " " + message.subject)) continue;
      if (entry.size_bytes > SEND_MAX_BYTES) {
        const result = classifyInvoice({
          ...evidence,
          filename: entry.filename,
          text: "",
          verified: false,
          obstacle: "too_large",
        });
        if (result) {
          items.push({
            ...common,
            ...result,
            attachmentId: "",
            filename: invoiceFilename(entry.filename, "file"),
            contentType: "",
            hash: await sha256Hex(new TextEncoder().encode("large:" + mailbox.email + ":" + message.id + ":" + entry.index)),
          });
        }
        continue;
      }
      if (bytesRead > 0 && bytesRead + entry.size_bytes > SEND_MAX_BYTES) {
        return { items, cursor: (offset + index) + ":" + position };
      }
      files++;
      const data = await attachments.load(entry.index);
      if (!data) continue;
      const file = await loadFile(entry, data, mailbox);
      if (!file) continue;
      bytesRead += file.bytes.length;
      const pdf = file.contentType === "application/pdf";
      const extraction = pdf ? await mailbox.extract(file) : null;
      const obstacle = !extraction
        ? "image"
        : extraction.warnings.some((w) => /password.protected/i.test(w))
        ? "locked"
        : extraction.outcome === "failed"
        ? "unreadable"
        : !extraction.text.trim()
        ? "image"
        : extraction.truncated || extraction.warnings.length || extraction.text.length > 60_000
        ? "incomplete"
        : undefined;
      const analysis = { ...evidence, filename: file.filename, text: extraction?.text ?? "", obstacle } as const;
      let result = classifyInvoice({ ...analysis, verified: false });
      if (!result) continue;
      if (result.reason === "unverified_sender") {
        verified ??= await mailbox.verified(message).catch(() => false);
        if (verified) result = classifyInvoice({ ...analysis, verified: true })!;
      }
      items.push({
        ...common,
        ...result,
        attachmentId: String(entry.index),
        filename: file.filename,
        contentType: file.contentType,
        hash: file.hash,
      });
    }
  }
  return { items, cursor: more ? (offset + messages.length) + ":0" : null };
}

// This path is deliberately separate from MCP tool dispatch. The bearer is
// checked by the caller before reading JSON or resolving any mailbox.
export async function performInvoiceOperation(mailbox: InvoiceMailbox, body: Record<string, unknown>) {
  const headers = { "Cache-Control": "no-store" };
  if (body.operation === "scan") return Response.json(await scanInvoicePage(mailbox, body.scan as InvoiceScan), { headers });
  if (body.operation !== "read" && body.operation !== "deliver") return new Response(null, { status: 400 });
  if (body.operation === "deliver" && body.manual !== true && mailbox.approvalRequired) {
    return new Response(null, { status: 403 });
  }
  const file = await readInvoiceFile(mailbox, body.source as InvoiceSource);
  if (!file) return new Response(null, { status: 409 });
  if (body.operation === "read") {
    return new Response(file.bytes.slice(), {
      headers: { ...headers, "Content-Type": file.contentType, "X-Content-Type-Options": "nosniff" },
    });
  }
  const destination = body.destination as InvoiceDestination;
  if (
    !destination || !["email", "google_drive", "onedrive"].includes(destination.type) ||
    typeof destination.value !== "string"
  ) {
    return new Response(null, { status: 400 });
  }
  await mailbox.deliver(file, destination, body.manual === true);
  return new Response(null, { status: 204 });
}
