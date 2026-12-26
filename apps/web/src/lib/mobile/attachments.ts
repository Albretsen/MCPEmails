import { neutralizeText } from '@/lib/textSafety';
import { MobileError, type MobileContext } from './auth';
import { fileRef } from './files';

export type StoredFile = { filename: string; mime_type: string; data: string };
export type FileInfo = { id: string; name: string; mime: string; size: number };

const limit = 5 * 1024 * 1024;
const unsafe = /\.(?:apks|xapk|jar|scr|aab|exe|dll|com|bat|cmd|msi|js|vbs|sh|ps1|app|apk|ipa|mobileconfig|html?|svg|lnk|url)$/i;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function file(name: unknown, mime: unknown, raw: unknown): StoredFile {
  if (typeof name !== 'string' || !name || name.length > 255 || name !== name.trim() ||
      name.startsWith('.') || /[\\/:\r\n\t]/.test(name) || unsafe.test(name) || neutralizeText(name) !== name ||
      typeof mime !== 'string' || !/^[\w.+-]{1,64}\/[\w.+-]{1,120}$/.test(mime) ||
      /(?:javascript|ecmascript|svg|html|x-executable|x-sh|x-msdownload)/i.test(mime) ||
      typeof raw !== 'string' || !raw || raw.length > Math.ceil(limit / 3) * 4 ||
      Buffer.from(raw, 'base64').toString('base64') !== raw) throw new MobileError(400);
  return { filename: name, mime_type: mime, data: raw };
}

export function metadata(files: StoredFile[]): FileInfo[] {
  return files.map(({ filename: name, mime_type: mime, data }, index) => ({
    id: String(index), name, mime, size: Buffer.byteLength(data, 'base64'),
  }));
}

// An index only has meaning inside the exact pending revision, never as a
// storage key. A client cannot name an object in another mailbox or workspace.
export function filesFor(input: unknown, prior?: StoredFile[]): StoredFile[] {
  if (input === undefined) return prior ?? [];
  if (!Array.isArray(input) || input.length > 10) throw new MobileError(400);
  const seen = new Set<string>();
  const old = metadata(prior ?? []);
  let total = 0;
  return input.map(entry => {
    if (!record(entry)) throw new MobileError(400);
    let value: StoredFile;
    if (!prior) {
      value = file(entry.filename, entry.mime_type, entry.data);
    } else if ('id' in entry) {
      const meta = old.find(m => m.id === entry.id);
      if (!meta || Object.keys(entry).length !== 4 || meta.size !== entry.size ||
          meta.name !== entry.name || meta.mime !== entry.mime) throw new MobileError(400);
      value = prior[Number(meta.id)];
    } else {
      if (Object.keys(entry).length !== 3) throw new MobileError(400);
      value = file(entry.name, entry.mime, entry.base64);
    }
    const key = value.filename.normalize('NFC').toLowerCase();
    total += Buffer.byteLength(value.data, 'base64');
    if (total > limit || seen.has(key)) throw new MobileError(400);
    seen.add(key);
    return value;
  });
}

export async function readAttachment(ctx: MobileContext, body: unknown) {
  // A file of something in Activity. One of a request that waits is named by the exact revision.
  if (record(body) && 'kind' in body) return (await import('./activity')).activityFile(ctx, body);
  const { loadRevision } = await import('./approvals');
  // One that is only named beside the draft has no id there, just its place.
  if (record(body) && 'position' in body) {
    const { position, name, ...key } = body;
    const wanted = fileRef({ position, name });
    if (Object.keys(key).length !== 4) throw new MobileError(400);
    const { item, source } = await loadRevision(ctx, key);
    const stored = Array.isArray(source.attachments) && item.files?.[wanted.position]?.name === wanted.name ? source.attachments[wanted.position] : null;
    if (typeof stored?.data !== 'string') throw new MobileError(404);
    return { name: wanted.name, mime: 'application/octet-stream', base64: stored.data as string };
  }
  if (!record(body) || Object.keys(body).length !== 5 || typeof body.attachmentId !== 'string')
    throw new MobileError(400);
  const { files } = await loadRevision(ctx, body);
  const meta = metadata(files).find(m => m.id === body.attachmentId);
  if (!meta) throw new MobileError(404);
  return { name: meta.name, mime: meta.mime, base64: files[Number(meta.id)].data };
}
