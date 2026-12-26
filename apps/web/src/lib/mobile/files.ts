import { MobileError } from './auth';

/** A file in a list the person sees: its place there, and the name they saw. */
export type FileRef = { position: number; name: string };

export function fileRef(value: unknown): FileRef {
  const { position, name, ...rest } = (value ?? {}) as Partial<FileRef>;
  if (!Number.isSafeInteger(position) || position! < 0 || typeof name !== 'string' || !name || name.length > 1000 ||
      Object.keys(rest).length) throw new MobileError(400);
  return { position: position!, name };
}

function pieces(content: Buffer) {
  let at = 0;
  return new ReadableStream<Uint8Array>({ pull(stream) {
    if (at >= content.length) return stream.close();
    stream.enqueue(content.subarray(at, at += 65_536));
  } });
}

/**
 * A file goes to the phone as it is, in pieces. As JSON it would be a third larger,
 * and Vercel refuses an answer of more than 4.5 MB that is not streamed.
 */
export function fileAnswer(content: Response | Buffer) {
  const stored = !(content instanceof Response);
  // The length of a compressed answer is not that of what comes out here.
  const size = stored ? String(content.length) : content.headers.get('content-encoding') ? null : content.headers.get('content-length');
  return new Response(stored ? pieces(content) : content.body, { headers: {
    'x-mcpemails-mobile': 'settings-v1', 'Cache-Control': 'private, no-store', Vary: 'Authorization', 'X-Content-Type-Options': 'nosniff',
    'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment', ...(size ? { 'Content-Length': size } : {}) } });
}
