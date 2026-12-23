import { NextRequest, NextResponse } from 'next/server';
import { canDecide } from '@/lib/approvals/decide';
import { isUuid } from '@/lib/automations/rules';
import { isJsonRequest, isSameOrigin } from '@/lib/http/same-origin';
import { noApprovalWriteError, shownAutomation } from '@/lib/approvals/no-approval';
import { confirmNoApprovalAutomation } from '@/lib/approvals/no-approval-store';
import { noApprovalContext } from '../../shared';

/**
 * POST /api/no-approval-rules/[id]/confirm  { automation_id, shown }
 *
 * A person says yes again to an automation, after a change voided its coverage.
 * `shown` is the automation as the dialog had it. Owner or admin, signed in.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request) || !isJsonRequest(request)) {
    return NextResponse.json({ error: 'Bad request.' }, { status: 403 });
  }
  const c = await noApprovalContext();
  if (!c) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  if (!canDecide(c.role)) {
    return NextResponse.json({ error: 'Only workspace owners and admins can change no-approval rules.', code: 'forbidden' }, { status: 403 });
  }
  const { id } = await params;
  const body = await request.json().catch(() => null);
  const automationId = body?.automation_id;
  if (!isUuid(id) || typeof automationId !== 'string' || !isUuid(automationId)) {
    return NextResponse.json({ error: 'That rule could not be found.', code: 'not_found' }, { status: 404 });
  }
  const shown = shownAutomation(body?.shown);
  if (!shown) return NextResponse.json({ error: 'Could not confirm.', code: 'automation_changed' }, { status: 400 });
  const { data, error } = await confirmNoApprovalAutomation(c.auth, c.workspaceId, id, automationId, shown);
  if (error) {
    const refused = noApprovalWriteError(error);
    return NextResponse.json({ error: 'Could not confirm.', code: refused.code }, { status: refused.status });
  }
  if (!data) return NextResponse.json({ error: 'That rule could not be found.', code: 'not_found' }, { status: 404 });
  return NextResponse.json({ confirmed: true });
}
