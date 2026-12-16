import { NextResponse, type NextRequest } from 'next/server';
import { isJsonRequest, isSameOrigin } from '@/lib/http/same-origin';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { mailboxConsent } from '@/lib/stripe/mailbox-consent';
import { stripe } from '@/lib/stripe/client';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

export async function POST(request: NextRequest) {
  const refuse = (status: number) => NextResponse.json({ error: 'approval_unavailable' }, { status });
  if (!isSameOrigin(request) || !isJsonRequest(request)) return refuse(403);
  const body = await request.json().catch(() => null);
  const { workspaceId, memberId, token } = body ?? {};
  if (typeof workspaceId !== 'string' || typeof memberId !== 'string' ||
      !uuid.test(workspaceId) || !uuid.test(memberId) ||
      (token !== undefined && typeof token !== 'string')) return refuse(400);
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return refuse(401);
  const db = createServiceRoleClient();
  const { data: workspace } = await db.from('workspaces').select('owner_id')
    .eq('id', workspaceId).is('deleted_at', null).maybeSingle();
  if (workspace?.owner_id !== user.id || memberId === user.id) return refuse(403);
  const { data: member } = await db.from('workspace_members').select('role')
    .eq('workspace_id', workspaceId).eq('user_id', memberId).maybeSingle();
  if (member?.role !== 'member' && member?.role !== 'admin') return refuse(403);

  const gate = await mailboxConsent({
    db, workspaceId, userId: user.id, forMember: memberId, target: 'member',
    language: request.headers.get('Accept-Language'), token, stripe,
  });
  if (gate.error !== undefined) return refuse(409);
  if (gate.quote) return NextResponse.json({ quote: gate.quote });
  if (!gate.approval) return NextResponse.json({ included: true });
  // Metadata only. No invoice or quantity change until a successful connect.
  try {
    const sub = await stripe.subscriptions.update(gate.approval.subscription, {
      metadata: { mailbox_member_approval: token },
    });
    if (sub.metadata.mailbox_member_approval !== token) return refuse(502);
    return NextResponse.json({ expires: (gate.approval.date + 600) * 1000 });
  } catch {
    return refuse(502);
  }
}
