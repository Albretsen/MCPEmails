import { limitedStagingFeatures } from '../env/app-env.ts';
/**
 * Slack for held sends (MCPE-12): a workspace's incoming webhook, set by an
 * owner or admin on the Approvals page (workspace_slack_settings, migration
 * 20261201190000).
 *
 * WHY AN INCOMING WEBHOOK, NOT A SLACK APP. A webhook is one URL the customer
 * makes in their own Slack in a minute, and it needs nothing registered on our
 * side. Its buttons are plain links to the confirm page, so the decision is
 * still made there, signed in, by someone allowed to decide. Slack's own
 * interactive buttons would need a published Slack app, a signing secret and a
 * mapping from Slack users to MCPEmails users; a webhook's message cannot be
 * acted on in Slack itself, which is the point: a channel is not a person.
 *
 * WHAT GOES TO SLACK. Only sends from company-wide mailboxes: a private
 * mailbox's held sends go to its owner alone (MCPE-4), never to a channel.
 */

/** Only Slack's own webhook host. Mirrors the CHECK on workspace_slack_settings. */
const WEBHOOK_RE = /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9_/-]{10,200}$/;

export function isSlackWebhookUrl(value: unknown): value is string {
  return typeof value === 'string' && WEBHOOK_RE.test(value.trim());
}

/** What the settings page shows of a saved URL: never the secret part. */
export function maskSlackWebhook(url: string): string {
  const parts = url.replace(/^https:\/\/hooks\.slack\.com\/services\//, '').split('/');
  return `hooks.slack.com/services/${parts[0] ?? ''}/…`;
}

export interface SlackRequestFacts {
  inbox: string;
  operation: string;
  to: string[];
  cc: string[];
  bccCount: number;
  subject: string;
  body: string | null;
  deadline: string | null;
  approveUrl: string;
  rejectUrl: string;
}

const SLACK_BODY_CHARS = 2500;

/** Slack mrkdwn treats &, < and > specially; nothing from a message may form a link or a mention. */
export function slackEscape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function clipBody(body: string): string {
  const flat = body.replace(/\r\n/g, '\n').trim();
  return flat.length > SLACK_BODY_CHARS ? `${flat.slice(0, SLACK_BODY_CHARS)}…` : flat;
}

/** Block Kit for one held send. English, like the other server-sent notices. */
export function slackRequestMessage(facts: SlackRequestFacts): Record<string, unknown> {
  const recipients = [
    facts.to.length ? `*To:* ${slackEscape(facts.to.join(', '))}` : '*To:* (resolved when sent)',
    facts.cc.length ? `*Cc:* ${slackEscape(facts.cc.join(', '))}` : null,
    facts.bccCount > 0 ? `*Bcc:* ${facts.bccCount}` : null,
  ].filter(Boolean).join('\n');
  const subject = facts.subject ? slackEscape(facts.subject) : '(no subject)';
  const body = facts.body ? clipBody(facts.body) : null;
  const deadline = facts.deadline ? `Decide by ${facts.deadline}, or it expires and nothing is sent.` : null;
  const text = `A send from ${facts.inbox} waits for approval: ${facts.subject || '(no subject)'}`;
  return {
    // The notification and screen-reader text.
    text: slackEscape(text),
    blocks: [
      {
        type: 'section',
        text: { type: 'mrkdwn', text: `*A send from ${slackEscape(facts.inbox)} waits for approval*` },
      },
      {
        type: 'section',
        text: { type: 'mrkdwn', text: `${recipients}\n*Subject:* ${subject}` },
      },
      ...(body
        ? [{
            type: 'section',
            // Plain text, so nothing in the message renders as formatting or a link.
            text: { type: 'plain_text', text: body, emoji: false },
          }]
        : []),
      ...(deadline ? [{ type: 'context', elements: [{ type: 'mrkdwn', text: deadline }] }] : []),
      {
        type: 'actions',
        elements: [
          { type: 'button', style: 'primary', text: { type: 'plain_text', text: 'Approve' }, url: facts.approveUrl, action_id: 'approve' },
          { type: 'button', style: 'danger', text: { type: 'plain_text', text: 'Reject' }, url: facts.rejectUrl, action_id: 'reject' },
        ],
      },
      {
        type: 'context',
        elements: [{ type: 'mrkdwn', text: 'Both buttons open MCPEmails. Sign in as an owner or admin to decide.' }],
      },
    ],
  };
}

export type SlackPoster = (url: string, message: Record<string, unknown>) => Promise<{ ok: true } | { ok: false; reason: string }>;

/** Posts to a validated webhook. Never throws; never logs the URL. */
export const postToSlack: SlackPoster = async (url, message) => {
  if (limitedStagingFeatures()) return { ok: false, reason: 'staging_disabled' };
  if (!isSlackWebhookUrl(url)) return { ok: false, reason: 'bad_webhook' };
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) return { ok: true };
    // Slack answers a deleted webhook with 404 or 410 and "no_service".
    return { ok: false, reason: `slack_${response.status}` };
  } catch {
    return { ok: false, reason: 'slack_unreachable' };
  }
};

/* eslint-disable @typescript-eslint/no-explicit-any */
// workspace_slack_settings is service-role only. `db` is the service-role client.

export async function readSlackWebhook(db: any, workspaceId: string): Promise<string | null> {
  const { data, error } = await db
    .from('workspace_slack_settings')
    .select('webhook_url')
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return typeof data?.webhook_url === 'string' ? data.webhook_url : null;
}

export async function saveSlackWebhook(db: any, workspaceId: string, webhookUrl: string, userId: string): Promise<void> {
  const { error } = await db
    .from('workspace_slack_settings')
    .upsert(
      { workspace_id: workspaceId, webhook_url: webhookUrl, created_by: userId, updated_at: new Date().toISOString() },
      { onConflict: 'workspace_id' },
    );
  if (error) throw new Error(error.message);
}

/** True when a webhook was there to remove. */
export async function deleteSlackWebhook(db: any, workspaceId: string): Promise<boolean> {
  const { data, error } = await db
    .from('workspace_slack_settings')
    .delete()
    .eq('workspace_id', workspaceId)
    .select('workspace_id');
  if (error) throw new Error(error.message);
  return Array.isArray(data) && data.length > 0;
}
