import { NextRequest, NextResponse } from 'next/server';
import { canDecide } from '@/lib/approvals/decide';
import { isJsonRequest, isSameOrigin } from '@/lib/http/same-origin';
import { noApprovalWriteError, validateNoApprovalInput } from '@/lib/approvals/no-approval';
import { readNoApprovalOverview, saveNoApprovalRule } from '@/lib/approvals/no-approval-store';
import { noApprovalContext } from './shared';

/**
 * GET  /api/no-approval-rules  the rules, today's counts, which automations run without approval.
 * POST /api/no-approval-rules  create one (owner or admin, signed in).
 *
 * No API key reaches this route: it reads a session and nothing else, and the
 * write itself runs as that session (see ./shared.ts).
 */

export async function GET() {
  const c = await noApprovalContext();
  if (!c) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  const [read, { data: coverage, error: coverageError }] = await Promise.all([
    readNoApprovalOverview(c.db, c.workspaceId, c.user.id),
    c.db.rpc('no_approval_workspace_coverage', { p_workspace_id: c.workspaceId }),
  ]);
  if (!read || coverageError) {
    return NextResponse.json({ error: 'Failed to load no-approval rules.' }, { status: 500 });
  }
  return NextResponse.json({
    overview: read.overview,
    coverage: ((coverage ?? []) as Array<{ triage_rule_id?: string | null }>)
      .filter((row) => typeof row.triage_rule_id === 'string' && read.automationIds.has(row.triage_rule_id)),
  });
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request) || !isJsonRequest(request)) {
    return NextResponse.json({ error: 'Bad request.' }, { status: 403 });
  }
  const c = await noApprovalContext();
  if (!c) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  if (!canDecide(c.role)) {
    return NextResponse.json({ error: 'Only workspace owners and admins can change no-approval rules.', code: 'forbidden' }, { status: 403 });
  }
  const input = validateNoApprovalInput(await request.json().catch(() => null));
  if (!input.ok) return NextResponse.json({ error: 'Check the rule and try again.', code: input.code }, { status: 400 });
  const { data, error } = await saveNoApprovalRule(c.auth, c.workspaceId, null, input.value);
  if (error) {
    const refused = noApprovalWriteError(error);
    return NextResponse.json({ error: 'Could not save this rule.', code: refused.code }, { status: refused.status });
  }
  return NextResponse.json({ id: data }, { status: 201 });
}
