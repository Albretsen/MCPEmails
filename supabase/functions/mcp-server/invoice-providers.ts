import type { InvoiceFile, ScanMessage } from "./invoice-collection.ts";

// Invoice jobs persist their encrypted cursor between worker invocations. Keep
// the provider's own page token instead of repeatedly walking from page one.
// A budget stop within a page reuses its token and local message/file offset.
type Get = (path: string) => Promise<Response>;
type Page = { messages: ScanMessage[]; more: boolean; nextToken?: string };
async function json<T>(response: Response): Promise<T> {
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error("incomplete_search");
  }
  return await response.json();
}
function page(messages: ScanMessage[], offset: number, token?: string, nextToken?: string): Page {
  if (offset > messages.length || (nextToken && nextToken === token)) throw new Error("incomplete_search");
  return { messages: messages.slice(offset), more: Boolean(nextToken), nextToken };
}

type GmailSummary = {
  id: string;
  internalDate: string;
  sizeEstimate?: number;
  payload: {
    mimeType?: string;
    filename?: string;
    headers?: { name: string; value: string }[];
    parts?: { filename?: string; mimeType?: string }[];
  };
};
export async function gmailInvoicePage(
  get: Get,
  parse: (from: string) => { name: string; email: string },
  since: number,
  until: number,
  limit: number,
  offset: number,
  token?: string,
): Promise<Page> {
  const params = new URLSearchParams({
    q: `after:${Math.floor(since / 1000) - 1} before:${Math.floor(until / 1000) + 1}`,
    labelIds: "INBOX",
    maxResults: String(Math.min(limit, 20)),
  });
  if (token) params.set("pageToken", token);
  const listing = await json<{ messages?: { id: string }[]; nextPageToken?: string }>(await get("?" + params));
  const refs = listing.messages ?? [];
  if (offset > refs.length) throw new Error("incomplete_search");
  // metadata mode can omit MIME parts entirely. Request the structure with
  // partial fields, excluding all body data, attachment bytes and snippets.
  const query = new URLSearchParams({
    format: "full",
    fields: "id,internalDate,sizeEstimate,payload(headers,mimeType,filename,parts(filename,mimeType))",
  });
  const messages = await Promise.all(
    refs.slice(offset).map(async ({ id }) => {
      if (!id) throw new Error("incomplete_search");
      const m = await json<GmailSummary>(await get("/" + encodeURIComponent(id) + "?" + query));
      if (m.id !== id || !m.internalDate || !m.payload) throw new Error("incomplete_search");
      const header = (key: string) => m.payload.headers?.find((h) => h.name.toLowerCase() === key)?.value ?? "";
      const from = parse(header("from"));
      return {
        id,
        sender: from.email,
        supplier: from.name,
        date: new Date(Number(m.internalDate)).toISOString(),
        subject: header("subject"),
        wireBytes: m.sizeEstimate,
        hasAttachments: Boolean(
          m.payload.filename || m.payload.mimeType === "multipart/mixed" ||
            m.payload.parts?.some((part) => part.filename || part.mimeType?.startsWith("multipart/")),
        ),
      };
    }),
  );
  return page(messages, 0, token, listing.nextPageToken);
}

type GraphSummary = {
  id: string;
  receivedDateTime: string;
  subject?: string;
  hasAttachments: boolean;
  from?: { emailAddress?: { name?: string; address?: string } };
};
function graphInboxLink(link: string, target?: string) {
  // Never attach a bearer to a continuation for another host or resource.
  const url = new URL(link);
  const path = decodeURIComponent(url.pathname);
  const root = target ? "/v1.0/users/" + target : "/v1.0/me";
  if (
    !path.toLowerCase().startsWith(root.toLowerCase() + "/") ||
    url.origin !== "https://graph.microsoft.com" || url.username || url.password ||
    !/^\/mailFolders(?:\/inbox|\('inbox'\))\/messages$/i.test(path.slice(root.length))
  ) throw new Error("invalid_cursor");
  return link;
}
export async function outlookInvoicePage(
  get: Get,
  since: number,
  until: number,
  limit: number,
  offset: number,
  token?: string,
  target?: string,
): Promise<Page> {
  const query = new URLSearchParams({
    $select: "id,from,subject,receivedDateTime,hasAttachments",
    $orderby: "receivedDateTime desc",
    $filter: `receivedDateTime ge ${new Date(since).toISOString()} and receivedDateTime lt ${
      new Date(until + 1).toISOString()
    }`,
    $top: String(limit),
  });
  const path = token ? graphInboxLink(token, target) : "/me/mailFolders/inbox/messages?" + query;
  const data = await json<{ value: GraphSummary[]; "@odata.nextLink"?: string }>(await get(path));
  const next = data["@odata.nextLink"];
  const messages = data.value.map((m) => {
    if (!m.id || !Number.isFinite(Date.parse(m.receivedDateTime))) throw new Error("incomplete_search");
    return {
      id: m.id,
      date: m.receivedDateTime,
      subject: m.subject ?? "",
      sender: m.from?.emailAddress?.address ?? "",
      supplier: m.from?.emailAddress?.name,
      hasAttachments: m.hasAttachments,
    };
  });
  return page(messages, offset, token, next ? graphInboxLink(next, target) : undefined);
}

export function invoiceEmail(
  file: InvoiceFile,
  address: string,
  own: string,
  valid: (value: string) => boolean,
  encode: (bytes: Uint8Array) => string,
) {
  if (!valid(address) || address.toLowerCase() === own.trim().toLowerCase() || /[\s,;<>]/.test(address)) {
    throw new Error("invalid_destination");
  }
  return {
    to: [address],
    cc: [],
    bcc: [],
    subject: "MCPEmails document " + file.hash.slice(0, 12),
    textBody: "The requested document is attached.",
    attachments: [{ filename: file.filename, mime_type: file.contentType, data: encode(file.bytes) }],
  };
}

type GmailPart = {
  mimeType?: string;
  filename?: string;
  parts?: GmailPart[];
};
// An attached email has a different sender from the verified envelope. Keep
// the original attachment indexes even when skipping that email's children.
export function gmailInvoiceIndexes(root: GmailPart) {
  const indexes = new Set<number>();
  let index = 0;
  function walk(part: GmailPart, nested = false) {
    const embedded = nested || /^message\//i.test(part.mimeType ?? "");
    if (part.filename) {
      if (!embedded && !part.parts?.length) indexes.add(index);
      index++;
    }
    for (const child of part.parts ?? []) walk(child, embedded);
  }
  walk(root);
  return indexes;
}
