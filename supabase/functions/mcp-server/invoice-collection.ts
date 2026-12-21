import { bodyInvoice, type BodySource, couldBeBodyInvoice, hasInvoicePortal } from "./invoice-body.ts";
import { neutralizeText } from "./text-safety.ts";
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
  supplier?: string;
  wireBytes?: number;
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
  search(
    since: number,
    until: number,
    limit: number,
    offset: number,
    token?: string,
  ): Promise<{ messages: ScanMessage[]; more: boolean; nextToken?: string }>;
  readBody(id: string): Promise<BodySource>;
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
const MAX_SOURCE_MESSAGES = 5;
// IMAP reads the whole MIME envelope before decoding individual files.
// Allow a 15 MiB base64 document with wrapping, headers and a text body.
const MAX_WIRE_BYTES = 22 * 1024 * 1024;

// FETCH responses can arrive in a different order from the UID SEARCH slice.
// Resume offsets must always refer to the same newest-first sequence, even
// when a page ends mid-message. Reject a partial fetch instead of skipping it.
export function invoiceUidOrder<T extends { uid: number }>(page: number[], rows: T[]): T[] {
  const byUid = new Map(rows.map((row) => [row.uid, row]));
  return page.map((uid) => {
    const row = byUid.get(uid);
    if (!row) throw new Error("incomplete_search");
    return row;
  });
}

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
  if (!source?.messageId || !/^[0-9a-f]{64}$/.test(source.hash)) return null;
  if (source.attachmentId === "body") {
    const result = await bodyInvoice(await mailbox.readBody(source.messageId));
    return result?.file.hash === source.hash ? result.file : null;
  }
  if (!/^\d{1,6}$/.test(source.attachmentId)) return null;
  const attachments = await mailbox.attachments(source.messageId);
  const entry = attachments.manifest.find((m) => m.index === Number(source.attachmentId));
  if (!entry || !supported(entry) || entry.size_bytes > SEND_MAX_BYTES) return null;
  const data = await attachments.load(entry.index);
  if (!data) return null;
  const file = await loadFile(entry, data, mailbox);
  return file && file.hash === source.hash ? file : null;
}

// Count only completed rows, including filtered messages. A message split
// across attachment pages counts once, after processing the last attachment.
type Page = { items: InvoiceCandidate[]; cursor: string | null; scannedMessages: number; dismissedPortalIds: string[] };
export async function scanInvoicePage(mailbox: InvoiceMailbox, scan: InvoiceScan): Promise<Page> {
  const since = Date.parse(scan.since);
  const until = Date.parse(scan.until);
  const cursor = /^(\d{1,8}):(\d{1,6})(?::(.{1,8192}))?$/.exec(scan.cursor || "0:0");
  if (
    !cursor || !Number.isFinite(since) || !Number.isFinite(until) || until < since || typeof scan.company !== "string"
  ) {
    throw new Error("invalid_scan");
  }
  const offset = Number(cursor[1]);
  const started = performance.now();
  const token = cursor[3];
  const resume = (index: number, position = 0) => (offset + index) + ":" + position + (token ? ":" + token : "");
  const { messages, more, nextToken } = await mailbox.search(since, until, PAGE_SIZE, offset, token);
  if (!messages.length && more && !nextToken) throw new Error("incomplete_search");
  const items: InvoiceCandidate[] = [];
  const dismissedPortalIds: string[] = [];
  const page = (scannedMessages: number, cursor: string | null): Page => ({
    items,
    scannedMessages,
    dismissedPortalIds,
    cursor,
  });
  let bytesRead = 0;
  let files = 0;
  let sources = 0;
  let wireBytes = 0;
  for (const [index, message] of messages.entries()) {
    const sender = message.sender.toLowerCase().trim();
    const timestamp = Date.parse(message.date);
    if (
      !Number.isFinite(timestamp) || timestamp < since || timestamp > until || sender === mailbox.email.toLowerCase()
    ) {
      continue;
    }
    // Always advance at least one message. Cut a page before another costly
    // provider request, including messages with only unsupported attachments.
    if (index && (sources >= MAX_SOURCE_MESSAGES || files >= MAX_FILES || performance.now() - started > 16_000)) {
      return page(index, resume(index));
    }
    const supplier = neutralizeText(message.supplier ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    const common = {
      sender,
      ...(supplier ? { supplier } : {}),
      date: new Date(timestamp).toISOString(),
      messageId: message.id,
    };
    const evidence = {
      subject: message.subject,
      company: scan.company,
      companyAliases: scan.companyAliases,
      approvalRequired: mailbox.approvalRequired,
    };
    // Unsupported attachments and standalone billing messages can still
    // require an entire IMAP message fetch. Count them towards the budget.
    if (message.hasAttachments || couldBeBodyInvoice(message.subject)) {
      const size = message.wireBytes ?? 0;
      if (size > MAX_WIRE_BYTES) {
        const fields = classifyInvoice({ ...evidence, filename: "", text: "", verified: false, obstacle: "too_large" });
        if (fields) {
          items.push({
            ...common,
            ...fields,
            attachmentId: "",
            filename: "",
            contentType: "",
            hash: await sha256Hex(new TextEncoder().encode("oversize:" + mailbox.email + ":" + message.id)),
          });
        }
        continue;
      }
      if (wireBytes + size > MAX_WIRE_BYTES) return page(index, resume(index));
      wireBytes += size;
      sources++;
    }
    const attachments = message.hasAttachments ? await mailbox.attachments(message.id) : null;
    const eligible = attachments?.manifest.filter((entry) => {
      if (!supported(entry)) return false;
      if (!entry.mime_type.startsWith("image/") && !/\.(?:png|jpe?g)$/i.test(entry.filename)) return true;
      if (/logo|signature|banner|avatar|spacer|pixel|favicon|social[-_ ]?icon/i.test(entry.filename)) return false;
      return likelyDocument(entry.filename) || entry.size_bytes >= (likelyDocument(message.subject) ? 16 : 80) * 1024;
    }) ?? [];
    if (!attachments || !eligible.length) {
      // A link is never followed. No URL, subject or message body is retained.
      if (couldBeBodyInvoice(message.subject)) {
        const body = await mailbox.readBody(message.id);
        if (body.sender.trim().toLowerCase() !== sender || body.reply) continue;
        const summary = await bodyInvoice(body);
        if (summary) {
          const { filename, contentType, hash } = summary.file;
          items.push({ ...common, ...summary.fields, attachmentId: "body", filename, contentType, hash });
          continue;
        }
        const portal = hasInvoicePortal(body);
        if (portal === false && body.subject.trim() === message.subject.trim()) dismissedPortalIds.push(message.id);
        if (!portal) continue;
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
        return page(index, resume(index, position));
      }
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
            hash: await sha256Hex(
              new TextEncoder().encode("large:" + mailbox.email + ":" + message.id + ":" + entry.index),
            ),
          });
        }
        continue;
      }
      if (bytesRead > 0 && bytesRead + entry.size_bytes > SEND_MAX_BYTES) {
        return page(index, resume(index, position));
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
      // The web OCR step discards unknown scans when it cannot recover invoice evidence.
      const analysis = {
        ...evidence,
        filename: file.filename,
        text: extraction?.text ?? "",
        obstacle,
        allowUnlabelledImage: pdf || file.bytes.length >= 80 * 1024,
      } as const;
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
  return page(messages.length, nextToken ? "0:0:" + nextToken : more ? resume(messages.length) : null);
}

// This path is deliberately separate from MCP tool dispatch. The bearer is
// checked by the caller before reading JSON or resolving any mailbox.
export async function performInvoiceOperation(mailbox: InvoiceMailbox, body: Record<string, unknown>) {
  const headers = { "Cache-Control": "no-store" };
  if (body.operation === "scan") {
    return Response.json(await scanInvoicePage(mailbox, body.scan as InvoiceScan), { headers });
  }
  if (body.operation !== "read" && body.operation !== "deliver") return new Response(null, { status: 400 });
  if (
    body.operation === "deliver" && body.manual !== true &&
    (mailbox.approvalRequired || (body.source as InvoiceSource)?.attachmentId === "body")
  ) {
    return new Response(null, { status: 403 });
  }
  const file = await readInvoiceFile(mailbox, body.source as InvoiceSource);
  if (!file) return new Response(null, { status: 409 });
  if (body.operation === "read") {
    return new Response(file.bytes.slice(), {
      headers: { ...headers, "Content-Type": file.contentType, "X-Content-Type-Options": "nosniff" },
    });
  }
  // Standalone images always require review, even if an upstream caller
  // incorrectly submits an automatic delivery for a known attachment hash.
  if (body.manual !== true && file.contentType !== "application/pdf") return new Response(null, { status: 403 });
  const destination = body.destination as InvoiceDestination;
  if (
    !destination || !["email", "google_drive", "onedrive"].includes(destination.type) ||
    typeof destination.value !== "string" || !destination.value.trim() || destination.value !== destination.value.trim()
  ) {
    return new Response(null, { status: 400 });
  }
  await mailbox.deliver(file, destination, body.manual === true);
  return new Response(null, { status: 204 });
}
