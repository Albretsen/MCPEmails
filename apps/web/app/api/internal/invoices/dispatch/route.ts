import { timingSafeEqual } from 'node:crypto';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { runCollector } from '@/lib/invoices/worker';
import { time } from '@/lib/invoices/store';

export const maxDuration = 300;
export async function POST(request: Request) {
  const secret = Buffer.from(process.env.DISPATCH_SECRET ?? '');
  const input = Buffer.from(request.headers.get('x-dispatch-secret') ?? '');
  if (!secret.length || secret.length !== input.length || !timingSafeEqual(secret, input))
    return new Response(null, { status: 403 });
  const db = createServiceRoleClient();
  const { data, error } = await db
    .from('invoice_collectors')
    .select('workspace_id')
    .lte('next_run', time())
    .lte('lease_until', time())
    .order('next_run')
    .limit(12);
  if (error) return new Response(null, { status: 503 });
  const end = Date.now() + 165000;
  const queue = [...data];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (queue.length && Date.now() < end) {
        const row = queue.shift();
        if (row) await runCollector(db, row.workspace_id, end - Date.now());
      }
    }),
  );
  return Response.json({ processed: data.length - queue.length });
}
