// Builders for extract/ tests: small zip and compound files made in memory,
// so the suite needs no binary fixtures in the repository.

const enc = new TextEncoder();

async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream("deflate-raw");
  const w = cs.writable.getWriter();
  w.write(data as unknown as BufferSource).catch(() => {});
  w.close().catch(() => {});
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}

/** A zip with deflated entries. `size` overrides the declared size (to fake a bomb). */
export async function makeZip(files: Array<{ name: string; data: string | Uint8Array; store?: boolean; declaredSize?: number }>): Promise<Uint8Array> {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const raw = typeof f.data === "string" ? enc.encode(f.data) : f.data;
    const body = f.store ? raw : await deflateRaw(raw);
    const name = enc.encode(f.name);
    const size = f.declaredSize ?? raw.length;
    const local = new Uint8Array(30 + name.length + body.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, f.store ? 0 : 8, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    local.set(body, 30 + name.length);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, f.store ? 0 : 8, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const cdSize = centrals.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  return concat([...locals, ...centrals, eocd]);
}

export function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export interface CfbNode {
  name: string;
  data?: Uint8Array; // stream when set, storage otherwise
  children?: CfbNode[];
}

/**
 * A version 3 compound file. Every stream is stored in regular sectors (the
 * mini-stream cutoff is set to 1), which readers that follow the header
 * accept; it keeps this builder short.
 */
export function makeCfb(rootChildren: CfbNode[]): Uint8Array {
  const S = 512;
  type Flat = { node: CfbNode; type: number; left: number; right: number; child: number; start: number; size: number };
  const flat: Flat[] = [{ node: { name: "Root Entry" }, type: 5, left: -1, right: -1, child: -1, start: 0xfffffffe, size: 0 }];
  // Siblings as a right-leaning chain: valid, if unbalanced.
  function add(children: CfbNode[]): number {
    let first = -1;
    let prev = -1;
    for (const c of children) {
      const id = flat.length;
      flat.push({ node: c, type: c.data ? 2 : 1, left: -1, right: -1, child: -1, start: 0, size: c.data?.length ?? 0 });
      if (prev >= 0) flat[prev].right = id;
      else first = id;
      prev = id;
      if (!c.data && c.children) flat[id].child = add(c.children);
    }
    return first;
  }
  flat[0].child = add(rootChildren);
  const dirSectors = Math.ceil((flat.length * 128) / S);
  // Layout: sector 0 = FAT, 1..dirSectors = directory, then streams.
  let next = 1 + dirSectors;
  const fat: number[] = [0xfffffffd];
  for (let i = 0; i < dirSectors; i++) fat.push(i === dirSectors - 1 ? 0xfffffffe : 2 + i);
  const streamSectors: Uint8Array[] = [];
  for (const f of flat) {
    if (f.type !== 2) continue;
    const n = Math.max(1, Math.ceil(f.size / S));
    f.start = next;
    for (let i = 0; i < n; i++) {
      fat.push(i === n - 1 ? 0xfffffffe : next + i + 1);
      const sec = new Uint8Array(S);
      sec.set(f.node.data!.subarray(i * S, (i + 1) * S));
      streamSectors.push(sec);
    }
    next += n;
  }
  if (fat.length > S / 4) throw new Error("fixture too large for one FAT sector");
  const header = new Uint8Array(S);
  const hv = new DataView(header.buffer);
  header.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  hv.setUint16(0x18, 0x3e, true);
  hv.setUint16(0x1a, 3, true);
  hv.setUint16(0x1c, 0xfffe, true);
  hv.setUint16(0x1e, 9, true);
  hv.setUint16(0x20, 6, true);
  hv.setUint32(0x2c, 1, true);
  hv.setUint32(0x30, 1, true);
  hv.setUint32(0x38, 1, true);
  hv.setUint32(0x3c, 0xfffffffe, true);
  hv.setUint32(0x44, 0xfffffffe, true);
  hv.setUint32(0x4c, 0, true);
  for (let i = 1; i < 109; i++) hv.setUint32(0x4c + i * 4, 0xffffffff, true);
  const fatSec = new Uint8Array(S);
  const fv = new DataView(fatSec.buffer);
  for (let i = 0; i < S / 4; i++) fv.setUint32(i * 4, i < fat.length ? fat[i] : 0xffffffff, true);
  const dir = new Uint8Array(dirSectors * S);
  const dv = new DataView(dir.buffer);
  flat.forEach((f, i) => {
    const o = i * 128;
    for (let k = 0; k < f.node.name.length; k++) dv.setUint16(o + k * 2, f.node.name.charCodeAt(k), true);
    dv.setUint16(o + 64, (f.node.name.length + 1) * 2, true);
    dir[o + 66] = f.type;
    dv.setUint32(o + 68, f.left < 0 ? 0xffffffff : f.left, true);
    dv.setUint32(o + 72, f.right < 0 ? 0xffffffff : f.right, true);
    dv.setUint32(o + 76, f.child < 0 ? 0xffffffff : f.child, true);
    dv.setUint32(o + 116, f.start, true);
    dv.setUint32(o + 120, f.size, true);
  });
  for (let i = flat.length; i < dirSectors * 4; i++) {
    dv.setUint32(i * 128 + 68, 0xffffffff, true);
    dv.setUint32(i * 128 + 72, 0xffffffff, true);
    dv.setUint32(i * 128 + 76, 0xffffffff, true);
  }
  return concat([header, fatSec, dir, ...streamSectors]);
}

export function utf16le(s: string): Uint8Array {
  const out = new Uint8Array(s.length * 2);
  for (let i = 0; i < s.length; i++) {
    out[i * 2] = s.charCodeAt(i) & 0xff;
    out[i * 2 + 1] = s.charCodeAt(i) >> 8;
  }
  return out;
}

/** A one-page PDF whose text is a hex string in a Helvetica font, no xref table. */
export function makePdf(hexText: string): Uint8Array {
  const content = `BT /F1 18 Tf 72 720 Td <${hexText}> Tj ET`;
  const pdf = [
    "%PDF-1.4",
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj",
    `4 0 obj << /Length ${content.length} >> stream\n${content}\nendstream endobj`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >> endobj",
    "trailer << /Root 1 0 R >>",
    "%%EOF",
  ].join("\n");
  return enc.encode(pdf);
}
