'use client';

import { useLocale, useTranslations } from 'next-intl';
import { intlLocale } from '@/i18n/intl-locale.mjs';
import { SkeletonTableRows, StableBlock, useDashboardData } from './data/dashboardData';

/**
 * Security page, owners and admins only: team changes
 * (workspace_audit_events via GET /api/security/audit-log?source=events) and
 * the CSV export links for both lists. Minimal: one list, newest first, the
 * latest 25, and the export for everything else.
 */

export const AUDIT_EVENT_KINDS = [
  'invite_sent',
  'invite_cancelled',
  'invite_accepted',
  'member_removed',
  'member_left',
  'role_changed',
  'inbox_visibility_changed',
  'recipient_rule_changed',
  'approval_window_changed',
  'ownership_transferred',
  'inbox_access_changed',
  'inbox_made_personal',
  'fanout_limit_changed',
  'approval_decided',
  'slack_approvals_changed',
  'mail_settings_changed',
  'calendar_connected',
  'calendar_reconnected',
  'calendar_permissions_changed',
  'calendar_disconnected',
  'calendar_approved',
  'calendar_rejected',
  'address_book_connected',
  'contact_approved',
  'contact_rejected',
  'contact_created',
  'contact_updated',
  'contact_deleted',
  'address_book_disconnected',
  'calendar_event_created',
  'calendar_event_updated',
  'calendar_event_rescheduled',
  'calendar_event_cancelled',
  'calendar_rsvp_saved',
  'newsletter_connected',
  'newsletter_reconnected',
  'newsletter_disconnected',
  'newsletter_settings_changed',
  'newsletter_access_changed',
  'newsletter_list_confirmed',
  'newsletter_approved',
  'newsletter_rejected',
  'newsletter_time_changed',
  'newsletter_cancelled',
  'newsletter_removal_approved',
  'newsletter_removal_rejected',
];

const INBOX_KINDS = ['inbox_visibility_changed', 'inbox_access_changed', 'inbox_made_personal'];

/** "Name (email)", the email alone, or a former member. */
export function personLabel(person, t) {
  if (!person) return t('security.personUnknown');
  if (person.name && person.email) return `${person.name} (${person.email})`;
  return person.email || person.name || t('security.personFormer');
}

/** The target of an event, in words. */
export function eventTargetLabel(event, t) {
  const d = event?.details ?? {};
  if (INBOX_KINDS.includes(event?.kind)) return typeof d.inbox === 'string' ? d.inbox : '';
  if (event?.kind === 'recipient_rule_changed') {
    if (!Array.isArray(d.to) || d.to.length === 0) return t('security.events.anyRecipient');
    const more = typeof d.to_more === 'number' && d.to_more > 0 ? ` +${d.to_more}` : '';
    return d.to.join(', ') + more;
  }
  if (event?.kind === 'fanout_limit_changed' && typeof d.from === 'number' && typeof d.to === 'number') {
    return `${d.from} → ${d.to}`;
  }
  if (event?.kind === 'approval_window_changed' && typeof d.from_hours === 'number' && typeof d.to_hours === 'number') {
    return `${d.from_hours} h → ${d.to_hours} h`;
  }
  if (event?.kind === 'approval_decided') {
    const decision = d.decision === 'approve' || d.decision === 'reject' ? t(`security.events.decision.${d.decision}`) : '';
    const viaKey = typeof d.via === 'string' ? `approvals.review.via.${d.via}` : null;
    const via = viaKey && t.has(viaKey) ? t(viaKey) : '';
    return [decision, via].filter(Boolean).join(' · ');
  }
  if (event?.kind === 'slack_approvals_changed') {
    return t(d.connected ? 'security.events.slackConnected' : 'security.events.slackDisconnected');
  }
  if (event?.kind === 'mail_settings_changed') {
    // details { instructions?: 'set'|'cleared', signature?: 'set'|'cleared' }: which field, never its text.
    const instructions = typeof d.instructions === 'string';
    const signature = typeof d.signature === 'string';
    if (instructions && signature) return t('security.events.mailSettings.both');
    if (instructions) return t('security.events.mailSettings.instructions');
    if (signature) return t('security.events.mailSettings.signature');
    return '';
  }
  if (event?.targetPerson) return personLabel(event.targetPerson, t);
  return typeof event?.target === 'string' ? event.target : '';
}

export function AuditExportLink({ source }) {
  const t = useTranslations('dashboard');
  return (
    <a
      className="btn btn-secondary btn-sm"
      href={`/api/security/audit-log?format=csv&source=${source}`}
      download
      style={{ marginLeft: 'auto' }}
    >
      {t('security.exportCsv')}
    </a>
  );
}

export function AuditTeamChanges() {
  const t = useTranslations('dashboard');
  const locale = useLocale();
  // Other members' changes land here too: 'live', so the last copy shows at
  // once and refreshes while the page is open. Read-only, so nothing waits on
  // `isFresh`.
  const audit = useDashboardData('/api/security/audit-log?source=events&pageSize=25', { tier: 'live' });
  const events = audit.data !== undefined ? (Array.isArray(audit.data?.events) ? audit.data.events : []) : null;
  const error = !audit.error
    ? null
    : audit.error.status
      ? (typeof audit.error.body?.error === 'string' ? audit.error.body.error : t('security.errLoadAudit'))
      : t('security.networkError');

  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div className="card-h">
        <div>
          <div className="title">{t('security.events.title')}</div>
          <div className="sub">{t('security.events.sub')}</div>
        </div>
        <AuditExportLink source="events" />
      </div>
      {error && (
        <div role="alert" style={{ padding: '12px 20px', font: '13px var(--font-sans)', color: 'var(--red-700)' }}>{error}</div>
      )}
      {/* The card, its title and export link never wait; while the first copy
          loads, the table head shows over shimmer rows in a block that keeps
          the height the list last had. Never the empty line before data. */}
      <StableBlock
        id="security-team-audit"
        loading={events === null && !error}
        skeleton={(
          <div className="tbl-wrap" data-testid="security-team-audit-skeleton">
            <table className="tbl">
              <TeamChangesHead t={t} />
              <SkeletonTableRows columns={[120, '70%', '60%', '50%']} rows={3} />
            </table>
          </div>
        )}
      >
      {events && events.length === 0 && (
        <div style={{ padding: '12px 20px', font: '13px var(--font-sans)', color: 'var(--fg-3)' }}>{t('security.events.empty')}</div>
      )}
      {events && events.length > 0 && (
        <div className="tbl-wrap">
          <table className="tbl">
            <TeamChangesHead t={t} />
            <tbody>
              {events.map((e) => (
                <tr key={e.id}>
                  <td style={{ whiteSpace: 'nowrap', font: '12px var(--font-mono)', color: 'var(--fg-3)' }} suppressHydrationWarning>
                    {new Date(e.createdAt).toLocaleString(intlLocale(locale))}
                  </td>
                  <td style={{ font: '13px var(--font-sans)', color: 'var(--fg-2)' }}>{personLabel(e.actor, t)}</td>
                  <td style={{ font: '13px var(--font-sans)', color: 'var(--fg-1)' }}>
                    {AUDIT_EVENT_KINDS.includes(e.kind) ? t(`security.events.kinds.${e.kind}`) : e.kind}
                  </td>
                  <td style={{ font: '13px var(--font-sans)', color: 'var(--fg-2)' }}>{eventTargetLabel(e, t)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </StableBlock>
    </div>
  );
}

function TeamChangesHead({ t }) {
  return (
    <thead>
      <tr>
        <th>{t('security.events.colWhen')}</th>
        <th>{t('security.colPerson')}</th>
        <th>{t('security.events.colEvent')}</th>
        <th>{t('security.events.colTarget')}</th>
      </tr>
    </thead>
  );
}
