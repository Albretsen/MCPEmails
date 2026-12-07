// ---------------------------------------------------------------------------
// Compound File Binary (OLE2) reader, and the two formats on top of it that
// mail attachments use most: Outlook .msg and Word 97-2003 .doc. Every sector
// chain is bounded and loop-checked, so a crafted file cannot spin.
// ---------------------------------------------------------------------------

const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const END_OF_CHAIN = 0xfffffffe;
const FREE = 0xffffffff;

export function isCfb(bytes: Uint8Array): boolean {
  if (bytes.length < 512) return false;
  for (let i = 0; i < 8; i++) if (bytes[i] !== SIGNATURE[i]) return false;
  return true;
}

export class CfbError extends Error {}

export interface CfbEntry {
  name: string;
  type: number; // 1 storage, 2 stream, 5 root
  start: number;
  size: number;
  /** Full path, "/"-joined, root excluded. */
  path: string;
  children: CfbEntry[];
}

export class Cfb {
  readonly root: CfbEntry;
  private readonly sectorSize: number;
  private readonly fat: Uint32Array;
  private miniFat: Uint32Array = new Uint32Array(0);
  private miniStream: Uint8Array = new Uint8Array(0);
  private readonly cutoff: number;
  private readonly byPath = new Map<string, CfbEntry>();

  constructor(private readonly bytes: Uint8Array) {
    if (!isCfb(bytes)) throw new CfbError("Not a compound file.");
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const shift = dv.getUint16(0x1e, true);
    if (shift !== 9 && shift !== 12) throw new CfbError("Unsupported sector size.");
    this.sectorSize = 1 << shift;
    this.cutoff = dv.getUint32(0x38, true) || 4096;
    const numFat = dv.getUint32(0x2c, true);
    const firstDir = dv.getUint32(0x30, true);
    const firstMiniFat = dv.getUint32(0x3c, true);
    let difatSector = dv.getUint32(0x44, true);
    const maxSectors = Math.ceil(bytes.length / this.sectorSize) + 1;
    if (numFat > maxSectors) throw new CfbError("FAT larger than the file.");

    // FAT sector ids: 109 in the header, the rest in the DIFAT chain.
    const fatSectors: number[] = [];
    for (let i = 0; i < 109 && fatSectors.length < numFat; i++) fatSectors.push(dv.getUint32(0x4c + i * 4, true));
    const perDifat = this.sectorSize / 4 - 1;
    let guard = 0;
    while (fatSectors.length < numFat && difatSector !== END_OF_CHAIN && difatSector !== FREE && guard++ < maxSectors) {
      const off = this.offset(difatSector);
      for (let i = 0; i < perDifat && fatSectors.length < numFat; i++) fatSectors.push(dv.getUint32(off + i * 4, true));
      difatSector = dv.getUint32(off + perDifat * 4, true);
    }
    const perSector = this.sectorSize / 4;
    this.fat = new Uint32Array(fatSectors.length * perSector);
    fatSectors.forEach((sid, k) => {
      const off = this.offset(sid);
      for (let i = 0; i < perSector; i++) this.fat[k * perSector + i] = off + i * 4 + 4 <= bytes.length ? dv.getUint32(off + i * 4, true) : FREE;
    });

    const dir = this.chain(firstDir, Infinity);
    const entries: Array<CfbEntry & { left: number; right: number; child: number }> = [];
    const ddv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
    for (let off = 0; off + 128 <= dir.length && entries.length < 50_000; off += 128) {
      const nameLen = Math.min(64, ddv.getUint16(off + 64, true));
      let name = "";
      for (let i = 0; i + 1 < nameLen - 1; i += 2) name += String.fromCharCode(ddv.getUint16(off + i, true));
      entries.push({
        name,
        type: dir[off + 66],
        left: ddv.getUint32(off + 68, true),
        right: ddv.getUint32(off + 72, true),
        child: ddv.getUint32(off + 76, true),
        start: ddv.getUint32(off + 116, true),
        size: ddv.getUint32(off + 120, true),
        path: "",
        children: [],
      });
    }
    if (entries.length === 0 || entries[0].type !== 5) throw new CfbError("No root entry.");
    this.root = entries[0];
    // Walk the sibling trees iteratively; `seen` stops cycles.
    const seen = new Set<number>([0]);
    const stack: Array<{ parent: CfbEntry; id: number }> = [{ parent: this.root, id: entries[0].child }];
    while (stack.length) {
      const { parent, id } = stack.pop()!;
      if (id >= entries.length || seen.has(id)) continue;
      seen.add(id);
      const e = entries[id];
      e.path = parent === this.root ? e.name : `${parent.path}/${e.name}`;
      parent.children.push(e);
      this.byPath.set(e.path, e);
      stack.push({ parent, id: e.left }, { parent, id: e.right });
      if (e.type === 1) stack.push({ parent: e, id: e.child });
    }
    if (firstMiniFat !== END_OF_CHAIN && firstMiniFat !== FREE) {
      const mf = this.chain(firstMiniFat, Infinity);
      this.miniFat = new Uint32Array(mf.buffer.slice(mf.byteOffset, mf.byteOffset + (mf.length & ~3)));
      this.miniStream = this.chain(this.root.start, this.root.size);
    }
  }

  private offset(sid: number): number {
    return (sid + 1) * this.sectorSize;
  }

  private chain(start: number, size: number): Uint8Array {
    const out: Uint8Array[] = [];
    let total = 0;
    let sid = start;
    const seen = new Set<number>();
    while (sid !== END_OF_CHAIN && sid !== FREE && sid < this.fat.length && !seen.has(sid) && total < size) {
      seen.add(sid);
      const off = this.offset(sid);
      if (off >= this.bytes.length) break;
      const piece = this.bytes.subarray(off, Math.min(off + this.sectorSize, this.bytes.length));
      out.push(piece);
      total += piece.length;
      sid = this.fat[sid];
    }
    return concat(out, Number.isFinite(size) ? Math.min(size, total) : total);
  }

  private miniChain(start: number, size: number): Uint8Array {
    const out: Uint8Array[] = [];
    let total = 0;
    let sid = start;
    const seen = new Set<number>();
    while (sid !== END_OF_CHAIN && sid !== FREE && sid < this.miniFat.length && !seen.has(sid) && total < size) {
      seen.add(sid);
      const off = sid * 64;
      if (off >= this.miniStream.length) break;
      const piece = this.miniStream.subarray(off, Math.min(off + 64, this.miniStream.length));
      out.push(piece);
      total += piece.length;
      sid = this.miniFat[sid];
    }
    return concat(out, Math.min(size, total));
  }

  get(path: string): CfbEntry | undefined {
    return this.byPath.get(path);
  }

  read(entry: CfbEntry | string): Uint8Array | null {
    const e = typeof entry === "string" ? this.byPath.get(entry) : entry;
    if (!e || e.type !== 2) return null;
    if (e.size > this.bytes.length * 2 + 4096) return null;
    return e.size < this.cutoff ? this.miniChain(e.start, e.size) : this.chain(e.start, e.size);
  }
}

function concat(parts: Uint8Array[], length: number): Uint8Array {
  const out = new Uint8Array(length);
  let off = 0;
  for (const p of parts) {
    if (off >= length) break;
    const take = Math.min(p.length, length - off);
    out.set(p.subarray(0, take), off);
    off += take;
  }
  return out;
}

export type CfbKind = "msg" | "doc" | "xls" | "ppt" | "encrypted-office" | "unknown";

export function cfbKind(cfb: Cfb): CfbKind {
  const names = new Set(cfb.root.children.map((c) => c.name));
  if (names.has("EncryptionInfo") && names.has("EncryptedPackage")) return "encrypted-office";
  if (names.has("WordDocument")) return "doc";
  if (names.has("Workbook") || names.has("Book")) return "xls";
  if (names.has("PowerPoint Document")) return "ppt";
  if ([...names].some((n) => n.startsWith("__substg1.0_"))) return "msg";
  return "unknown";
}

// ── Outlook .msg ──────────────────────────────────────────────────────────

const utf16 = new TextDecoder("utf-16le");
const cp1252 = new TextDecoder("windows-1252");

function msgString(cfb: Cfb, storage: string, propId: string): string | null {
  const prefix = storage ? `${storage}/` : "";
  const uni = cfb.read(`${prefix}__substg1.0_${propId}001F`);
  if (uni) return utf16.decode(uni).replace(/\0+$/, "");
  const ansi = cfb.read(`${prefix}__substg1.0_${propId}001E`);
  if (ansi) return cp1252.decode(ansi).replace(/\0+$/, "");
  return null;
}

function msgFiletime(cfb: Cfb, propIds: number[]): string | null {
  const props = cfb.read("__properties_version1.0");
  if (!props) return null;
  const dv = new DataView(props.buffer, props.byteOffset, props.byteLength);
  for (let off = 32; off + 16 <= props.length; off += 16) {
    const tag = dv.getUint32(off, true);
    if ((tag & 0xffff) !== 0x0040 || !propIds.includes(tag >>> 16)) continue;
    const ft = dv.getBigUint64(off + 8, true);
    const ms = Number(ft / 10000n) - 11_644_473_600_000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString().replace(".000Z", "Z");
  }
  return null;
}

export interface MsgAttachment {
  filename: string;
  mimeType: string;
  data: Uint8Array | null;
  embeddedMessage: boolean;
}

export interface ParsedMsg {
  headers: Array<[string, string]>;
  body: string;
  htmlBody: string | null;
  attachments: MsgAttachment[];
}

export function parseMsg(cfb: Cfb): ParsedMsg {
  const headers: Array<[string, string]> = [];
  const add = (label: string, v: string | null) => {
    if (v && v.trim()) headers.push([label, v.trim()]);
  };
  const senderName = msgString(cfb, "", "0C1A");
  const senderAddr = msgString(cfb, "", "5D01") ?? msgString(cfb, "", "0C1F");
  add("From", senderName && senderAddr && !senderAddr.startsWith("/") ? `${senderName} <${senderAddr}>` : (senderName ?? senderAddr));
  add("To", msgString(cfb, "", "0E04"));
  add("Cc", msgString(cfb, "", "0E03"));
  add("Date", msgFiletime(cfb, [0x0039, 0x0e06]));
  add("Subject", msgString(cfb, "", "0037"));
  const body = msgString(cfb, "", "1000") ?? "";
  let htmlBody: string | null = null;
  const htmlBin = cfb.read("__substg1.0_10130102");
  if (htmlBin) htmlBody = new TextDecoder("utf-8").decode(htmlBin);
  else htmlBody = msgString(cfb, "", "1013");
  const attachments: MsgAttachment[] = [];
  for (const child of cfb.root.children) {
    if (child.type !== 1 || !child.name.startsWith("__attach_version1.0_")) continue;
    const filename = msgString(cfb, child.path, "3707") ?? msgString(cfb, child.path, "3704") ?? msgString(cfb, child.path, "3001") ?? "attachment";
    const mimeType = msgString(cfb, child.path, "370E") ?? "application/octet-stream";
    const embedded = cfb.get(`${child.path}/__substg1.0_3701000D`) !== undefined;
    attachments.push({ filename, mimeType, data: embedded ? null : cfb.read(`${child.path}/__substg1.0_37010102`), embeddedMessage: embedded });
  }
  return { headers, body, htmlBody, attachments };
}

// ── Word 97-2003 .doc ─────────────────────────────────────────────────────

export function docText(cfb: Cfb): { text: string; encrypted: boolean } {
  const wd = cfb.read("WordDocument");
  if (!wd || wd.length < 0x1aa) throw new CfbError("WordDocument stream missing.");
  const dv = new DataView(wd.buffer, wd.byteOffset, wd.byteLength);
  if (dv.getUint16(0, true) !== 0xa5ec) throw new CfbError("Not a Word 97+ document.");
  const flags = dv.getUint16(0x0a, true);
  if (flags & 0x0100) return { text: "", encrypted: true };
  const table = cfb.read(flags & 0x0200 ? "1Table" : "0Table");
  if (!table) throw new CfbError("Table stream missing.");
  const ccpText = dv.getUint32(0x4c, true);
  const fcClx = dv.getUint32(0x1a2, true);
  const lcbClx = dv.getUint32(0x1a6, true);
  if (fcClx + lcbClx > table.length) throw new CfbError("Piece table out of range.");
  const tdv = new DataView(table.buffer, table.byteOffset, table.byteLength);
  let p = fcClx;
  const end = fcClx + lcbClx;
  while (p < end && table[p] === 0x01) p += 3 + tdv.getInt16(p + 1, true);
  if (table[p] !== 0x02) throw new CfbError("Piece table not found.");
  const lcb = tdv.getUint32(p + 1, true);
  const plc = p + 5;
  const n = Math.floor((lcb - 4) / 12);
  const out: string[] = [];
  let cpDone = 0;
  for (let i = 0; i < n && cpDone < ccpText; i++) {
    const cpStart = tdv.getUint32(plc + i * 4, true);
    const cpEnd = tdv.getUint32(plc + (i + 1) * 4, true);
    const pcd = plc + (n + 1) * 4 + i * 8;
    const fcRaw = tdv.getUint32(pcd + 2, true);
    const compressed = (fcRaw & 0x40000000) !== 0;
    const fc = fcRaw & 0x3fffffff;
    const count = Math.min(cpEnd - cpStart, ccpText - cpDone);
    if (count <= 0) continue;
    if (compressed) {
      const off = fc / 2;
      out.push(cp1252.decode(wd.subarray(off, Math.min(wd.length, off + count))));
    } else {
      out.push(utf16.decode(wd.subarray(fc, Math.min(wd.length, fc + count * 2))));
    }
    cpDone += count;
  }
  return { text: cleanWordChars(out.join("")), encrypted: false };
}

/** Word's in-band marks to text: paragraphs, cells, and field codes dropped. */
function cleanWordChars(s: string): string {
  let out = "";
  let fieldDepth = 0;
  const inInstr: boolean[] = [];
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (c === 0x13) {
      fieldDepth++;
      inInstr.push(true);
      continue;
    }
    if (c === 0x14) {
      if (inInstr.length) inInstr[inInstr.length - 1] = false;
      continue;
    }
    if (c === 0x15) {
      fieldDepth = Math.max(0, fieldDepth - 1);
      inInstr.pop();
      continue;
    }
    if (inInstr.length && inInstr[inInstr.length - 1]) continue;
    if (c === 0x0d || c === 0x0b) out += "\n";
    else if (c === 0x0c) out += "\n\n";
    else if (c === 0x07) out += " | ";
    else if (c === 0x09) out += "\t";
    else if (c < 0x20) continue;
    else out += ch;
  }
  return out;
}
