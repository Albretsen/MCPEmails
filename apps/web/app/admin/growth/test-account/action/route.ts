import { panelOperator, runPanel } from '@/lib/mobile/panel';
import { operations } from '../access.ts';

const origin = 'https://staging.mcpemails.com';
const limit = 4096;

async function parse(request: Request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let json = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      void reader.cancel().catch(() => {});
      throw new RangeError();
    }
    json += decoder.decode(value, { stream: true });
  }
  return JSON.parse(json + decoder.decode());
}

export async function POST(request: Request) {
  const h = request.headers;
  if (h.get('origin') !== origin || (h.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin' ||
      !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(h.get('content-type') ?? '')) {
    return new Response(null, { status: 403 });
  }
  const operator = await panelOperator();
  if (Number(h.get('content-length')) > limit) return new Response(null, { status: 413 });
  let body;
  try {
    body = await parse(request);
  } catch (error) {
    return new Response(null, { status: error instanceof RangeError ? 413 : 400 });
  }
  if (!operations.includes(body?.operation) || Object.keys(body).some(key => key !== 'operation' && key !== 'data'))
    return new Response(null, { status: 400 });
  try {
    const snapshot = await runPanel(operator, body.operation, body.data ?? {});
    return Response.json(snapshot, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return new Response(null, { status: body.operation === 'snapshot' ? 503 : 422 });
  }
}
