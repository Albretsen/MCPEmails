import { limitedStagingFeatures } from '@/lib/env/app-env';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { isJsonRequest, isSameOrigin } from '@/lib/http/same-origin';
import { canManageWorkspace, fetchWorkspaceRole } from '@/lib/workspace/roles';
import { recordWorkspaceAuditEvent } from '@/lib/workspace/audit-events';
import {
  deleteSlackWebhook,
  isSlackWebhookUrl,
  maskSlackWebhook,
  postToSlack,
  readSlackWebhook,
  saveSlackWebhook,
} from '@/lib/approvals/slack';

/**
 * The active workspace's Slack incoming webhook for held sends
 * (workspace_slack_settings, migration 20261201190000; MCPE-12).
 *
 *   GET     any member: { connected, webhook (masked), canEdit }
 *   PUT     owner or admin, same origin, JSON: { webhookUrl }
 *           Only https://hooks.slack.com/services/... is accepted. A test
 *           message is posted first; a URL Slack refuses is not saved.
 *   DELETE  owner or admin, same origin: disconnect.
 *
 * The URL is a secret (anyone holding it can post to the channel): it is
 * written with the service role, never returned, and never logged. Every change
 * lands in workspace_audit_events as slack_approvals_changed.
 */

async function caller() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const workspaceId = await resolveActiveWorkspaceId(supabase, user.id);
  if (!workspaceId) return null;
  const role = await fetchWorkspaceRole(supabase, workspaceId, user.id);
  return role ? { user, workspaceId, role } : null;
}

const TEST_MESSAGE = {
  text: 'MCPEmails is connected. Sends held for approval from company-wide mailboxes will appear in this channel, with buttons to approve or reject them in MCPEmails.',
};

async function audit(service: ReturnType<typeof createServiceRoleClient>, workspaceId: string, userId: string, connected: boolean) {
  const logged = await recordWorkspaceAuditEvent(service, {
    workspaceId,
    actorUserId: userId,
    kind: 'slack_approvals_changed',
    target: null,
    details: { connected },
  });
  if (!logged) {
    console.error('[approvals/slack] AUDIT ROW LOST for a Slack change', { workspace_id: workspaceId, actor_user_id: userId });
  }
}

export async function GET(): Promise<NextResponse> {
  const c = await caller();
  if (!c) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  let url: string | null;
  try {
    url = await readSlackWebhook(createServiceRoleClient(), c.workspaceId);
  } catch (error) {
    console.error('[approvals/slack] read failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Could not load the Slack setting.' }, { status: 500 });
  }
  const canEdit = canManageWorkspace(c.role);
  return NextResponse.json({
    connected: url !== null,
    // Only an owner or admin sees even the workspace part of the URL.
    webhook: url !== null && canEdit ? maskSlackWebhook(url) : null,
    canEdit,
  });
}

export async function PUT(request: NextRequest): Promise<NextResponse> {
  if (limitedStagingFeatures()) return NextResponse.json({ error: 'Slack approvals are disabled on EU staging.' }, { status: 403 });
  if (!isSameOrigin(request) || !isJsonRequest(request)) {
    return NextResponse.json({ error: 'Bad request.' }, { status: 403 });
  }
  const c = await caller();
  if (!c) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  if (!canManageWorkspace(c.role)) {
    return NextResponse.json(
      { error: 'Only workspace owners and admins can connect Slack.', error_code: 'insufficient_role' },
      { status: 403 },
    );
  }
  const body = await request.json().catch(() => null);
  const raw = body && typeof body === 'object' ? (body as Record<string, unknown>).webhookUrl : undefined;
  const webhookUrl = typeof raw === 'string' ? raw.trim() : '';
  if (!isSlackWebhookUrl(webhookUrl)) {
    return NextResponse.json(
      { error: 'Paste a Slack incoming webhook URL. It starts with https://hooks.slack.com/services/', error_code: 'invalid_webhook' },
      { status: 400 },
    );
  }

  const posted = await postToSlack(webhookUrl, TEST_MESSAGE);
  if (!posted.ok) {
    return NextResponse.json(
      { error: 'Slack did not accept a test message on that URL. Check it and try again.', error_code: 'slack_rejected' },
      { status: 400 },
    );
  }

  const service = createServiceRoleClient();
  try {
    await saveSlackWebhook(service, c.workspaceId, webhookUrl, c.user.id);
  } catch (error) {
    console.error('[approvals/slack] save failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Could not save the Slack setting.' }, { status: 500 });
  }
  await audit(service, c.workspaceId, c.user.id, true);
  return NextResponse.json({ connected: true, webhook: maskSlackWebhook(webhookUrl), canEdit: true });
}

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: 'Bad request.' }, { status: 403 });
  }
  const c = await caller();
  if (!c) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  if (!canManageWorkspace(c.role)) {
    return NextResponse.json(
      { error: 'Only workspace owners and admins can disconnect Slack.', error_code: 'insufficient_role' },
      { status: 403 },
    );
  }
  const service = createServiceRoleClient();
  let removed: boolean;
  try {
    removed = await deleteSlackWebhook(service, c.workspaceId);
  } catch (error) {
    console.error('[approvals/slack] delete failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Could not disconnect Slack.' }, { status: 500 });
  }
  if (removed) await audit(service, c.workspaceId, c.user.id, false);
  return NextResponse.json({ connected: false, webhook: null, canEdit: true });
}
