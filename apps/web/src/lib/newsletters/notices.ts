/**
 * The emails about a newsletter that waits for approval, and the one Slack
 * message. Called once a minute by app/api/internal/newsletters/dispatch, one
 * notice at a time: runDispatch claims each so nobody gets it twice.
 *
 *   asked      owners and admins; Slack too, when the workspace connected it
 *              for approvals
 *   reminder   owners and admins
 *   expired    owners and admins: nothing was sent. When the platform could not
 *              be asked (checked: false), only that we did not schedule it
 *   scheduled  owners and admins except whoever approved it
 *   not_sent   whoever approved and whoever asked: it is not scheduled any more
 *   stopped    the same two: stopped after its send time, some may have it
 *
 * A request to take somebody off a list gets "asked" only. Whoever opted out of
 * approval notices gets nothing, and only current members are written to.
 *
 * WHAT IS IN THEM: list, number of people, time, subject and who asked. Never
 * the newsletter's text, never an address of anyone on a list, and no approve
 * button: the one link opens the page, where approving needs a sign-in.
 *
 * English only, like the other server-sent account notices.
 */
import { shell, p } from '@/lib/email/billing-lifecycle';
import { unsubscribeUrl } from '@/lib/email/lifecycle';
import { APPROVAL_NOTICES_CATEGORY, NOTICE_LOOP_GUARD_HEADER } from '@/lib/approvals/notice-shared';
import type { RequestSender, RequestStore } from '@/lib/approvals/request-notices';
import { slackEscape, type SlackPoster } from '@/lib/approvals/slack';
import { createResend } from '@/lib/email/resend';
import { clock, number, when } from '../../../components/newsletters/format.mjs';
import type { Notice } from '../../../../../supabase/functions/mcp-server/newsletters/core.ts';
import { CANCEL_BEFORE_MS } from '../../../../../supabase/functions/mcp-server/newsletters/contract.ts';

export type NoticeStore = Pick<RequestStore, 'approvers' | 'slackWebhook'>;

export interface NoticeChannels {
  store: NoticeStore;
  send: RequestSender;
  slack: SlackPoster;
  /** `https://mcpemails.com`, without a slash at the end. */
  appUrl: string;
}

const SUPPORT_ADDRESS = 'support@mcpemails.com';
const DEFAULT_FROM = 'MCPEmails <hello@mcpemails.com>';

export const resendSender: RequestSender = async (email) => {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, reason: 'no_api_key' };
  try {
    const { data, error } = await createResend(key).emails.send(
      {
        from: process.env.BILLING_EMAIL_FROM ?? DEFAULT_FROM,
        replyTo: SUPPORT_ADDRESS,
        to: email.to,
        subject: email.subject,
        html: email.html,
        text: email.text,
        headers: {
          [NOTICE_LOOP_GUARD_HEADER]: 'notice',
          'List-Unsubscribe': `<${email.unsubscribe}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      },
      { idempotencyKey: email.idempotencyKey },
    );
    if (error) return { ok: false, reason: 'resend_refused' };
    return { ok: true, id: data?.id ?? null };
  } catch {
    return { ok: false, reason: 'resend_unreachable' };
  }
};

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function oneLine(value: string, max = 120): string {
  const flat = value.replace(/[\r\n\t]+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

export interface ComposedNotice {
  subject: string;
  title: string;
  lead: string;
  rows: Array<[string, string]>;
  after: string | null;
  button: string;
  url: string;
}

export function composeNotice(notice: Notice, appUrl: string): ComposedNotice {
  const url = `${appUrl}/approvals/${notice.requestId}`;
  const list = oneLine(notice.listName || 'your list', 80);
  const platform = notice.platformName;
  const who = oneLine(notice.appName || 'Your AI app', 80);
  const at = (iso: string) => when(iso, notice.timeZone, 'en-GB');
  const time = notice.sendAt ? at(notice.sendAt) : '';
  const closes = at(notice.decideBy);

  if (notice.request === 'unsubscribe') {
    return {
      subject: `Approve a removal from ${list}`,
      title: 'Somebody asked to leave a list',
      lead: `${who} found somebody who asked to be taken off a list. ${platform} changes nothing until an owner or admin approves.`,
      rows: [['List', list], ['Platform', platform], ['Asked by', who], ['Approve by', closes]],
      after: 'If nobody approves by then, nothing changes.',
      button: 'Review request',
      url,
    };
  }

  const rows: Array<[string, string]> = [['List', list]];
  if (notice.people !== null) rows.push(['People', number(notice.people)]);
  // Only a time that still stands is called "Send".
  const planned = notice.kind === 'not_sent' || notice.kind === 'stopped' || (notice.kind === 'expired' && !notice.checked);
  if (time) rows.push([planned ? 'Planned for' : 'Send', time]);
  if (notice.subject) rows.push(['Subject', oneLine(notice.subject, 160)]);
  rows.push(['Asked by', who]);
  const tail = time ? `${list}, ${time}` : list;
  const base = { rows, url };

  switch (notice.kind) {
    case 'expired':
      if (!notice.checked) {
        return {
          ...base,
          subject: `Not approved in time: newsletter to ${tail}`,
          title: 'Not approved in time',
          lead: `Nobody approved this newsletter in time, so MCPEmails did not schedule it. The draft stays in ${platform}.`,
          after: `${platform} did not answer when we asked, so look there to see where it stands.`,
          button: 'Open newsletter',
        };
      }
      return {
        ...base,
        subject: `Nothing was sent: newsletter to ${tail}`,
        title: 'Nothing was sent',
        lead: `Nobody approved this newsletter in time, so nothing was sent. The draft stays in ${platform}.`,
        after: 'You can still pick a new time on the page.',
        button: 'Open newsletter',
      };
    case 'not_sent':
      return {
        ...base,
        subject: `Not sent: newsletter to ${tail}`,
        title: 'A newsletter was not sent',
        lead: `This newsletter was approved, but it was not sent. It is not scheduled in ${platform} any more. If it is still there, it is a draft again, and you can open it and schedule it again.`,
        after: 'If somebody stopped it there on purpose, you do not need to do anything.',
        button: 'Open newsletter',
      };
    case 'stopped':
      return {
        ...base,
        subject: `Stopped on its way out: newsletter to ${tail}`,
        title: 'A newsletter was stopped after its send time',
        lead: `This newsletter was stopped after its send time, so some people may already have it. ${platform} shows who got it.`,
        after: null,
        button: 'Open newsletter',
      };
    case 'scheduled': {
      const stop = notice.sendAt ? new Date(Date.parse(notice.sendAt) - CANCEL_BEFORE_MS).toISOString() : null;
      return {
        ...base,
        subject: `Scheduled: newsletter to ${tail}`,
        title: 'A newsletter is scheduled',
        lead: `${platform} has confirmed the time for this newsletter.`,
        after: stop ? `You can cancel until ${clock(stop, notice.timeZone)}, in the same time zone.` : null,
        button: 'See or cancel',
      };
    }
    default: {
      const reminder = notice.kind === 'reminder';
      return {
        ...base,
        rows: [...rows, ['Approve by', closes]],
        subject: `${reminder ? 'Still waiting' : 'Approve a newsletter'}: ${tail}`,
        title: reminder ? 'A newsletter is still waiting for approval' : 'A newsletter is waiting for approval',
        lead: `${who} prepared a newsletter. ${platform} sends it only after an owner or admin approves it.`,
        after: 'If nobody approves by then, nothing is sent and the draft stays.',
        button: 'Review newsletter',
      };
    }
  }
}

function emailFor(composed: ComposedNotice, unsubscribeToken: string, own: boolean) {
  const unsubscribe = unsubscribeUrl(unsubscribeToken, APPROVAL_NOTICES_CATEGORY);
  const why = own ? 'you asked for or approved this newsletter' : 'you are an owner or admin of this workspace';
  const footer = `You get this because ${why}. Replies go to MCPEmails support.`;
  const stop = 'This also stops the emails about other sends that wait for approval.';
  const facts = `<table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin:0 0 20px;">${composed.rows
    .map(([label, value]) => `<tr><td style="padding:10px 14px 0;font-size:13px;color:#64748b;vertical-align:top;white-space:nowrap;">${escapeHtml(label)}</td><td style="padding:10px 14px 0;font-size:14px;color:#0f172a;word-break:break-word;">${escapeHtml(value)}</td></tr>`)
    .join('')}<tr><td colspan="2" style="padding:0 0 10px;"></td></tr></table>`;
  return {
    subject: composed.subject,
    unsubscribe,
    text: [
      composed.lead, '',
      ...composed.rows.map(([label, value]) => `${label}: ${value}`), '',
      `${composed.button}: ${composed.url}`,
      ...(composed.after ? ['', composed.after] : []),
      '', footer, `Stop these emails: ${unsubscribe} (${stop})`, '', 'MCPEmails',
    ].join('\n'),
    html: shell({
      title: composed.title,
      html: p(composed.lead) + facts,
      ctaUrl: escapeHtml(composed.url),
      ctaLabel: composed.button,
      afterCta: composed.after ? p(composed.after) : '',
      footerNote: `${escapeHtml(footer)} <a href="${escapeHtml(unsubscribe)}" style="color:#64748b;text-decoration:underline;">Stop these emails</a>. ${escapeHtml(stop)}`,
    }),
  };
}

function slackFor(composed: ComposedNotice): Record<string, unknown> {
  const facts = composed.rows.map(([label, value]) => `*${label}:* ${slackEscape(value)}`).join('\n');
  return {
    text: slackEscape(composed.subject),
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: `*${slackEscape(composed.title)}*\n${facts}` } },
      { type: 'actions', elements: [{ type: 'button', style: 'primary', text: { type: 'plain_text', text: composed.button }, url: composed.url, action_id: 'review' }] },
      { type: 'context', elements: [{ type: 'mrkdwn', text: 'Sign in to MCPEmails as an owner or admin to decide.' }] },
    ],
  };
}

/** Throws after trying everybody when anything could not be delivered, so the run counts it. */
export async function deliverNotice(notice: Notice, channels: NoticeChannels): Promise<void> {
  if (notice.request === 'unsubscribe' && notice.kind !== 'asked') return;
  const composed = composeNotice(notice, channels.appUrl);
  // Something somebody set in motion did not happen as said: that is for those two.
  const own = notice.kind === 'not_sent' || notice.kind === 'stopped';
  const everyone = await channels.store.approvers(notice.workspaceId, own
    ? { userIds: [...new Set([notice.decidedBy, notice.askedBy].filter((id): id is string => !!id))] }
    : { roles: ['owner', 'admin'] });
  const people = notice.kind === 'scheduled' ? everyone.filter((person) => person.userId !== notice.decidedBy) : everyone;

  let failure: string | null = null;
  for (const person of people) {
    const result = await channels.send({
      to: person.email,
      ...emailFor(composed, person.unsubscribeToken, own),
      idempotencyKey: `newsletter-${notice.kind}-${notice.requestId}-${person.userId}`,
    });
    if (!result.ok) failure = result.reason;
  }

  if (notice.kind === 'asked') {
    const webhook = await channels.store.slackWebhook(notice.workspaceId);
    if (webhook) {
      const result = await channels.slack(webhook, slackFor(composed));
      if (!result.ok) failure = result.reason;
    }
  }
  if (failure) throw new Error(failure);
}
