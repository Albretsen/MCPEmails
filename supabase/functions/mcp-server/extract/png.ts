// ---------------------------------------------------------------------------
// A minimal PNG encoder (8-bit grey, RGB or RGBA, filter 0) with an integer
// box downscale, for returning scanned PDF pages as images a model can see.
// zlib compression is the runtime's native CompressionStream.
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(parts: Uint8Array[]): number {
  let c = 0xffffffff;
  for (const p of parts) for (let i = 0; i < p.length; i++) c = CRC_TABLE[(c ^ p[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  const typeBytes = new TextEncoder().encode(type);
  out.set(typeBytes, 4);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32([typeBytes, data]));
  return out;
}

async function zlib(data: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream("deflate");
  const w = cs.writable.getWriter();
  w.write(data as unknown as BufferSource).catch(() => {});
  w.close().catch(() => {});
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}

/**
 * Downscale by an integer factor so the longest side is at most maxSide, and
 * reduce to 1 (grey), 3 (RGB) or 4 (RGBA) channels.
 */
export function downscale(
  data: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  channels: number,
  maxSide: number,
): { data: Uint8Array; width: number; height: number; channels: number } {
  const f = Math.max(1, Math.ceil(Math.max(width, height) / maxSide));
  const w = Math.max(1, Math.floor(width / f));
  const h = Math.max(1, Math.floor(height / f));
  const out = new Uint8Array(w * h * channels);
  const area = f * f;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < channels; c++) {
        let sum = 0;
        for (let dy = 0; dy < f; dy++) {
          const row = (y * f + dy) * width;
          for (let dx = 0; dx < f; dx++) sum += data[(row + x * f + dx) * channels + c];
        }
        out[(y * w + x) * channels + c] = Math.round(sum / area);
      }
    }
  }
  return { data: out, width: w, height: h, channels };
}

export async function encodePng(data: Uint8Array, width: number, height: number, channels: number): Promise<Uint8Array> {
  const colorType = channels === 1 ? 0 : channels === 3 ? 2 : channels === 4 ? 6 : -1;
  if (colorType < 0) throw new Error(`Unsupported channel count ${channels}.`);
  const stride = width * channels;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    raw.set(data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  const idat = await zlib(raw);
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", new Uint8Array(0)),
  ];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

/** True when every pixel is grey (R=G=B), so a 1-channel PNG loses nothing. */
export function isGrey(data: Uint8Array | Uint8ClampedArray, channels: number): boolean {
  if (channels < 3) return true;
  for (let i = 0; i < data.length; i += channels * 7) {
    if (data[i] !== data[i + 1] || data[i] !== data[i + 2]) return false;
  }
  return true;
}

export function toGrey(data: Uint8Array | Uint8ClampedArray, channels: number): Uint8Array {
  const n = Math.floor(data.length / channels);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = data[i * channels];
  return out;
}
