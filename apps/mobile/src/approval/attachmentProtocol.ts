export type AttachmentInfo = { id: string; name: string; mime: string; size: number };
export type Upload = { name: string; mime: string; bytes: Uint8Array };
export type EditAttachment = AttachmentInfo | Upload;
/** What the files of an email can be together. */
export const maxBytes = 5 * 1024 * 1024;
/** The same as soon as one of them is new. New files travel in one request, and Vercel refuses one of 4.5 MB. */
export const maxWithNew = 4_000_000;
export const maxFiles = 10;
/** The start of the id of a file that only this phone has, until the server has the edit it was added in. */
export const onPhone = 'local:';
export const isNew = (file: EditAttachment) => !('id' in file) || file.id.startsWith(onPhone);
/** The name of one file of a request, for the phone (files/loader.ts). The server's id is its place in one version of the
 * request. One that came from this phone has the same id in all of them. */
export const fileOf = (version: object, id: string | number) => String(id).startsWith(onPhone) ? String(id) : JSON.stringify(version) + '/' + id;

export function safeName(name: string) {
  return !!name && name === name.trim() && !name.startsWith('.') && name.length <= 255 && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069/:\\]/.test(name) &&
    !/\.(exe|dll|com|bat|cmd|msi|js|vbs|sh|ps1|app|apk|ipa|mobileconfig|html?|svg|lnk|url)$/i.test(name);
}

export function encodedSize(value: string) {
  if (!value || value.length % 4 || value.length > Math.ceil(maxBytes / 3) * 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return -1;
  return value.length * 3 / 4 - (value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0);
}

export function validFiles(value: unknown, allowUploads = false): boolean {
  if (!Array.isArray(value) || value.length > maxFiles) return false;
  const names = new Set<string>();
  const ids = new Set<string>();
  let total = 0;
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || typeof entry.name !== 'string' || !safeName(entry.name) ||
        typeof entry.mime !== 'string' || !/^[\w.+-]{1,64}\/[\w.+-]{1,120}$/.test(entry.mime) ||
        /javascript|ecmascript|svg|html|x-executable|x-sh|x-msdownload/i.test(entry.mime) ||
        names.has(entry.name.normalize('NFC').toLowerCase())) return false;
    names.add(entry.name.normalize('NFC').toLowerCase());
    if ('id' in entry) {
      if (Object.keys(entry).length !== 4 || typeof entry.id !== 'string' || !entry.id || entry.id.length > 100 ||
          ids.has(entry.id) || !Number.isSafeInteger(entry.size) || entry.size <= 0) return false;
      ids.add(entry.id);
      total += entry.size;
    } else {
      if (!allowUploads || Object.keys(entry).length !== 3 || !(entry.bytes instanceof Uint8Array) || !entry.bytes.length) return false;
      total += entry.bytes.length;
    }
  }
  return total <= (value.some(isNew) ? maxWithNew : maxBytes);
}

/** A file of a server from before files came as they are. */
export function previewMatches(meta: AttachmentInfo, file: unknown): file is { name: string; mime: string; base64: string } {
  return validFiles([meta]) && !!file && typeof file === 'object' && Object.keys(file).length === 3 &&
    'name' in file && file.name === meta.name && 'mime' in file && file.mime === meta.mime &&
    'base64' in file && typeof file.base64 === 'string' && encodedSize(file.base64) === meta.size;
}

export function filesConfirmed(saved: AttachmentInfo[] = [], edited: EditAttachment[] = []) {
  return saved.length === edited.length && saved.every((file, i) => {
    const item = edited[i];
    return file.name === item.name && file.mime === item.mime &&
      file.size === ('size' in item ? item.size : item.bytes.length);
  });
}
