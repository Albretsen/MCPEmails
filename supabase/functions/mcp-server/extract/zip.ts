// ---------------------------------------------------------------------------
// Minimal ZIP reader (central directory), for docx/xlsx/pptx/odf/epub and
// plain .zip attachments. Stored and deflate entries only; inflation uses the
// runtime's native DecompressionStream and stops at a byte cap, so a zip bomb
// costs at most the cap. ZIP64 and encrypted entries are listed, not read.
// ---------------------------------------------------------------------------

import { type InflateBudget, LIMITS } from "./types.ts";

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  encrypted: boolean;
  isDirectory: boolean;
  /** Offset of the local file header. */
  localOffset: number;
}

export class ZipError extends Error {}

/** Thrown when a read would pass the per-entry or shared inflation budget. */
export class InflateLimitError extends Error {}

const utf8 = new TextDecoder("utf-8", { fatal: false });

function u16(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8);
}
function u32(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

export function isZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b &&
    (bytes[2] === 3 || bytes[2] === 5 || bytes[2] === 7) && (bytes[3] === 4 || bytes[3] === 6 || bytes[3] === 8);
}

export class ZipArchive {
  readonly entries: ZipEntry[] = [];
  private byName = new Map<string, ZipEntry>();

  constructor(private readonly bytes: Uint8Array) {
    // End of central directory: last 22..65557 bytes.
    const min = Math.max(0, bytes.length - 65_557);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= min; i--) {
      if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 5 && bytes[i + 3] === 6) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new ZipError("No ZIP central directory found.");
    const count = u16(bytes, eocd + 10);
    let p = u32(bytes, eocd + 16);
    // Hard cap on entries parsed, whatever the directory claims.
    const maxEntries = Math.min(count === 0xffff ? 65_535 : count, 20_000);
    for (let n = 0; n < maxEntries; n++) {
      if (p + 46 > bytes.length || u32(bytes, p) !== 0x02014b50) break;
      const flags = u16(bytes, p + 8);
      const method = u16(bytes, p + 10);
      const compressedSize = u32(bytes, p + 20);
      const size = u32(bytes, p + 24);
      const nameLen = u16(bytes, p + 28);
      const extraLen = u16(bytes, p + 30);
      const commentLen = u16(bytes, p + 32);
      const localOffset = u32(bytes, p + 42);
      const name = utf8.decode(bytes.subarray(p + 46, p + 46 + nameLen));
      const entry: ZipEntry = {
        name,
        method,
        compressedSize,
        size,
        encrypted: (flags & 1) === 1,
        isDirectory: name.endsWith("/"),
        localOffset,
      };
      this.entries.push(entry);
      if (!this.byName.has(name)) this.byName.set(name, entry);
      p += 46 + nameLen + extraLen + commentLen;
    }
    if (this.entries.length === 0 && count > 0) throw new ZipError("ZIP central directory is unreadable.");
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  get(name: string): ZipEntry | undefined {
    return this.byName.get(name) ?? this.byName.get(name.replace(/^\//, ""));
  }

  /** Entry bytes, inflated, or throws InflateLimitError / ZipError. */
  async read(entryOrName: ZipEntry | string, budget?: InflateBudget, cap: number = LIMITS.maxInflatedEntry): Promise<Uint8Array> {
    const entry = typeof entryOrName === "string" ? this.get(entryOrName) : entryOrName;
    if (!entry) throw new ZipError(`Missing entry ${String(entryOrName)}.`);
    if (entry.encrypted) throw new ZipError(`${entry.name} is encrypted.`);
    const b = this.bytes;
    const lo = entry.localOffset;
    if (lo + 30 > b.length || u32(b, lo) !== 0x04034b50) throw new ZipError(`Bad local header for ${entry.name}.`);
    const start = lo + 30 + u16(b, lo + 26) + u16(b, lo + 28);
    const end = Math.min(b.length, start + entry.compressedSize);
    const raw = b.subarray(start, end);
    const limit = Math.min(cap, budget ? budget.remaining : cap);
    if (entry.size > limit) throw new InflateLimitError(`${entry.name} expands to ${entry.size} bytes.`);
    if (entry.compressedSize > 0 && entry.size / entry.compressedSize > LIMITS.maxRatio && entry.size > 1_000_000) {
      throw new InflateLimitError(`${entry.name} has a compression ratio typical of a zip bomb.`);
    }
    let out: Uint8Array;
    if (entry.method === 0) out = raw.slice();
    else if (entry.method === 8) out = await inflateRaw(raw, limit);
    else throw new ZipError(`${entry.name} uses compression method ${entry.method}, which is not supported.`);
    if (budget) budget.remaining -= out.length;
    return out;
  }

  async readText(name: string, budget?: InflateBudget): Promise<string | null> {
    const e = this.get(name);
    if (!e) return null;
    return utf8.decode(await this.read(e, budget));
  }
}

/**
 * Inflate raw deflate data with an output cap. The size in the directory can
 * lie, so the cap is enforced on the bytes actually produced.
 */
export async function inflateRaw(data: Uint8Array, cap: number): Promise<Uint8Array> {
  return await decompress(data, "deflate-raw", cap);
}

export async function decompress(data: Uint8Array, format: "deflate-raw" | "deflate" | "gzip", cap: number): Promise<Uint8Array> {
  const ds = new DecompressionStream(format);
  const writer = ds.writable.getWriter();
  // Errors surface on the reader; the write promise is left to settle.
  writer.write(data as unknown as BufferSource).catch(() => {});
  writer.close().catch(() => {});
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > cap) {
        await reader.cancel().catch(() => {});
        throw new InflateLimitError(`Decompressed data passed ${cap} bytes.`);
      }
      chunks.push(value);
    }
  } catch (err) {
    if (err instanceof InflateLimitError) throw err;
    // Truncated or trailing-garbage streams: keep what inflated.
    if (total === 0) throw new ZipError(`Could not decompress: ${(err as Error).message}`);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}
