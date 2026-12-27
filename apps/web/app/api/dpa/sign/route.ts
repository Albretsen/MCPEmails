import type { NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { checkRateLimit } from '@/lib/rate-limit';
import { isJsonRequest } from '@/lib/http/same-origin';
import { agreementPdf } from '@/lib/dpa/document';
import { acceptance, challenge, current, details, retrieve, standardDocument, type SigningRecord } from '@/lib/dpa/record';
import { approvedDigest as digest, approvedVersion as version, signingMode } from '../../../[locale]/dpa/sign/config.mjs';

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const failure = (status: number) => new Response(null, { status, headers });
const receipt = ({ id, createdAt }: SigningRecord) => ({ id, createdAt });

async function submission(request: NextRequest): Promise<Record<string, unknown> | null> {
  const stream = request.body?.getReader();
  if (!stream) return null;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await stream.read();
      if (done) break;
      size += value.length;
      if (size > 8192) {
        await stream.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    const body = JSON.parse(text + decoder.decode());
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

async function handle(request: NextRequest) {
  try {
    const mode = signingMode();
    const url = new URL(request.url);
    const origin = mode === 'live' ? 'https://mcpemails.com' : 'https://staging.mcpemails.com';
    if (mode === 'off' || url.origin !== origin || request.headers.get('host') !== url.host) return failure(404);
    const signing = request.method === 'POST';
    const download = url.searchParams.get('download') === '1';
    if (signing && (!isJsonRequest(request) || request.headers.get('origin') !== origin)) return failure(403);

    const session = await createClient();
    const { data: { user }, error: authError } = await session.auth.getUser();
    if (authError || !user) return failure(authError?.status && authError.status >= 500 ? 503 : 401);
    if (!user.email || !user.email_confirmed_at || user.is_anonymous || user.app_metadata?.deleted_at) return failure(403);
    const signer = { userId: user.id, email: user.email, preview: mode === 'preview' };
    if ((signing || download) && await checkRateLimit('dpa:' + user.id, 12, 60000)) return failure(429);

    const db = createServiceRoleClient();
    const { data, error } = await db.from('dpa_signatures')
      .select('user_id,id,version,created_at,encrypted_record').eq('user_id', user.id).eq('version', version).maybeSingle();
    if (error) return failure(503);
    const source = await standardDocument();
    if (signing) {
      if (data) return failure(409);
      const body = await submission(request);
      if (!body) return failure(400);
      if (!current(signer, body)) return failure(409);
      const fields = details(body);
      if (!fields) return failure(400);
      try {
        const { row, signed } = acceptance(signer, fields);
        // Do not finalize if the customer's full legal details cannot be printed.
        await agreementPdf(source, signed);
        const result = await db.from('dpa_signatures').insert(row);
        if (result.error) return failure(result.error.code === '23505' ? 409 : 503);
        return Response.json({ agreement: receipt(signed) }, { headers });
      } catch (error) {
        if (error instanceof RangeError) return failure(400);
        throw error;
      }
    }
    const existing = data && retrieve(signer, data);
    if (download) {
      if (!existing) return failure(404);
      const bytes = await agreementPdf(source, existing);
      const label = existing.preview ? 'sample' : 'signed';
      return new Response(new Uint8Array(bytes), {
        headers: { ...headers, 'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="mcpemails-dpa-' + version + '-' + label + '.pdf"' },
      });
    }
    return Response.json({ version, digest, email: user.email,
      challenge: existing ? null : challenge(signer), agreement: existing && receipt(existing) }, { headers });
  } catch {
    // Never forward signing details, database diagnostics or session data to logs.
    return failure(503);
  }
}

export { handle as GET, handle as POST };
