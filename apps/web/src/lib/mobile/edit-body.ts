/**
 * An edit of a request with its new files as they are. In base64 they are a third larger, and Vercel refuses a body of
 * 4.5 MB or more before anything here sees it.
 *
 * The length of the JSON in four bytes, the highest first, then the JSON, then the files one after the other. In the
 * JSON a new file has its `size` in place of its bytes. The app writes it in apps/mobile/src/auth/packed.ts.
 */
export const editType = 'application/vnd.mcpemails.edit';
// The longest text with fifty addresses is well below this.
const jsonLimit = 256 * 1024;
export const editLimit = 4 + jsonLimit + 5 * 1024 * 1024;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The same edit as builds 11 and 14 send it, for the same checks. Undefined when anything in it doesn't add up. */
export function unpackEdit(bytes: Buffer): unknown {
  if (bytes.length < 4) return;
  const length = bytes.readUInt32BE(0);
  let at = 4 + length;
  if (length > jsonLimit || at > bytes.length) return;
  let body: unknown;
  try { body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(4, at))); } catch { return; }
  if (!record(body) || !record(body.draft) || !Array.isArray(body.draft.attachments)) return;
  const attachments: unknown[] = [];
  for (const file of body.draft.attachments) {
    if (!record(file)) return;
    // One that the request already has.
    if ('id' in file) { attachments.push(file); continue; }
    const { name, mime, size } = file;
    if (Object.keys(file).length !== 3 || typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1 ||
        size > bytes.length - at) return;
    attachments.push({ name, mime, base64: bytes.toString('base64', at, at + size) });
    at += size;
  }
  return at === bytes.length ? { ...body, draft: { ...body.draft, attachments } } : undefined;
}
