'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Btn, Icon } from '../Primitives';
import { useToast } from './Toast';
import { StableBlock, useDashboardData } from './data/dashboardData';
import {
  MAX_FANOUT_RECIPIENT_LIMIT,
  MIN_FANOUT_RECIPIENT_LIMIT,
} from '@/lib/approvals/fanout-limit';

function approvalLabel(item) {
  return item.inboxes?.display_name ?? item.inboxes?.email_address ?? 'Inbox';
}

function recipientLabel(item) {
  const recipients = Array.isArray(item.summary?.to) ? item.summary.to.filter(Boolean) : [];
  return recipients.length ? recipients.join(', ') : 'No recipient supplied';
}

function requestErrorMessage(error, fallback = 'Could not load approvals.') {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** The server's own words for a failed cached GET (DashboardFetchError.body). */
function loadErrorMessage(error, fallback) {
  return typeof error?.body?.error === 'string' && error.body.error ? error.body.error : fallback;
}

/** The approval windows a workspace can pick, in hours. Mirrors src/lib/approvals/window.ts. */
const WINDOW_HOURS = [24, 72, 168, 336];

function windowLabel(t, hours) {
  return hours % 24 === 0
    ? t('approvals.window.days', { count: hours / 24 })
    : t('approvals.window.hours', { count: hours });
}

/** A decision the server refused because the request changed after it was shown. */
class ChangedError extends Error {}

/**
 * Pending email send decisions. The page intentionally only shows the small
 * review summary supplied by the API, never an email body or attachment.
 */
export function ApprovalsPanel({ userRole }) {
  const t = useTranslations('dashboard');
  const { toast } = useToast();
  // The queue is live: held sends arrive, expire and get decided by others
  // (the review card, the review link, a colleague). The cached copy shows at
  // once; its buttons wait for this visit's refresh (`isFresh`).
  const queue = useDashboardData('/api/approvals', { tier: 'live' });
  const items = Array.isArray(queue.data?.approvals) ? queue.data.approvals : [];
  const decided = Array.isArray(queue.data?.decided) ? queue.data.decided : [];
  const loading = queue.isLoading;
  const loadError = queue.error ? loadErrorMessage(queue.error, 'Could not load approvals.') : '';
  const [actionError, setActionError] = useState('');
  const error = actionError || loadError;
  const [decisionItem, setDecisionItem] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  // The role rule; each row also carries `can_decide` from the API, which adds
  // the owner of a private inbox deciding their own sends (lib/approvals/access.ts).
  const canDecide = userRole === 'owner' || userRole === 'admin';
  const rowCanDecide = (item) => (typeof item.can_decide === 'boolean' ? item.can_decide : canDecide);
  // The settings rows read these too (SWR shares the request); the panel only
  // needs to know when both have a first copy.
  const settingsQuery = useDashboardData('/api/approvals/settings');
  const slackQuery = useDashboardData('/api/approvals/slack');
  const settingsLoading = settingsQuery.isLoading || slackQuery.isLoading;

  /** Refetch the queue; resolves to the pending rows (or null without a copy). */
  const reload = async () => {
    setActionError('');
    const fresh = await queue.mutate();
    return Array.isArray(fresh?.approvals) ? fresh.approvals : null;
  };

  const decide = async (details) => {
    if (!decisionItem || submitting) return;
    setSubmitting(true);
    try {
      const response = await fetch('/api/approvals', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        // The revision this dialog shows. An approve of any other version is
        // refused as `changed` (src/lib/approvals/decide.ts).
        body: JSON.stringify({
          id: decisionItem.item.id,
          decision: decisionItem.decision,
          revision: details?.revision ?? null,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok && payload.code === 'changed') throw new ChangedError(payload.error);
      if (!response.ok) throw new Error(payload.error || 'Could not record this decision.');
      // Out of the cached queue at once, so coming back never shows it
      // pending; the refetch then lists it under "Recently decided" with its
      // provenance, rather than it just vanishing.
      const decidedId = decisionItem.item.id;
      void queue.mutate(
        (current) => (current && Array.isArray(current.approvals)
          ? { ...current, approvals: current.approvals.filter((item) => item.id !== decidedId) }
          : current),
        { revalidate: true },
      );
      toast({
        message: decisionItem.decision === 'approve'
          ? t('approvals.panel.approvedToast')
          : 'Email request rejected.',
        variant: 'success',
      });
      setDecisionItem(null);
    } catch (decisionError) {
      if (decisionError instanceof ChangedError) {
        // Not a failure to retry blindly: the request now says something else.
        // Reload it and keep the dialog open on the CURRENT version, so the
        // person confirms what will actually be sent.
        const fresh = await reload();
        const current = fresh?.find((item) => item.id === decisionItem.item.id) ?? null;
        if (current) {
          // A new `nonce` remounts the dialog, which reloads its details.
          setDecisionItem({
            item: current,
            decision: decisionItem.decision,
            changed: true,
            nonce: (decisionItem.nonce ?? 0) + 1,
          });
        } else {
          setDecisionItem(null);
          toast({ message: t('approvals.panel.changedGone'), variant: 'error' });
        }
        return;
      }
      const message = requestErrorMessage(decisionError);
      toast({ message, variant: 'error' });
      setActionError(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page">
      <div className="page-header">
        <div className="grow">
          <div className="page-title">{t('approvals.panel.title')}</div>
        </div>
      </div>

      {error ? (
        <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
          <span>{error}</span>
          <Btn size="sm" variant="secondary" icon="refresh" onClick={() => { void reload(); }} disabled={loading || queue.isRefreshing}>Try again</Btn>
        </div>
      ) : null}

      {/* Everything that depends on the queue (the list, the viewer note that
          needs its rows, the decided history) sits in one block that keeps
          the height it last had while the first copy loads, so nothing pops
          in above content already on screen. */}
      <StableBlock id="approvals-queue" loading={loading} skeleton={<ApprovalQueueSkeleton />}>
        {/* No copy and a failed load: only the error above, never the empty
            state, which would claim there is nothing to decide. */}
        {queue.data ? <div className="card approvals-card" style={{ overflowX: 'auto' }}>
          {items.length === 0 ? (
            <div className="approvals-empty">
              <div className="approvals-empty-icon" aria-hidden="true"><Icon name="shield" size={18} /></div>
              <div className="approvals-empty-copy">
                <h2>{t('approvals.panel.emptyTitle')}</h2>
                <ol className="approvals-empty-steps" aria-label={t('approvals.panel.guideTitle')}>
                  <li><span>1</span>{t('approvals.panel.guide1')}</li>
                  <li><span>2</span>{t('approvals.panel.guide2')}</li>
                  <li><span>3</span>{t('approvals.panel.guide3')}</li>
                </ol>
              </div>
              <Link className="btn btn-secondary btn-sm approvals-empty-action" href="/dashboard/inboxes">
                <Icon name="settings" size={13} className="btn-ico" />
                {t('approvals.panel.configureInbox')}
              </Link>
            </div>
          ) : (
            <table className="data-table">
              <thead><tr><th>Inbox</th><th>Recipients</th><th>Subject</th><th>Requested</th><th>Expires</th><th aria-label="Decision" /></tr></thead>
              <tbody>{items.map((item) => (
                <tr key={item.id}>
                  <td>{approvalLabel(item)}</td>
                  <td>{item.redacted ? <span className="sub">{t('approvals.panel.privateHidden')}</span> : recipientLabel(item)}</td>
                  <td>{item.redacted ? <span className="sub">{t('approvals.panel.privateHidden')}</span> : item.summary?.subject || '(no subject)'}</td>
                  <td>{item.created_at ? new Date(item.created_at).toLocaleString() : 'Unknown time'}</td>
                  <td>{item.expires_at ? new Date(item.expires_at).toLocaleString() : '—'}</td>
                  <td className="right">
                    {rowCanDecide(item) ? (
                      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                        {/* Off until this visit's refresh lands: a cached row may
                            already have been decided elsewhere. */}
                        <Btn size="sm" variant="secondary" disabled={!queue.isFresh} onClick={() => setDecisionItem({ item, decision: 'reject' })}>Reject</Btn>
                        <Btn size="sm" variant="primary" disabled={!queue.isFresh} onClick={() => setDecisionItem({ item, decision: 'approve' })}>Review & approve</Btn>
                      </div>
                    ) : <span className="sub">Owner or admin required</span>}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div> : null}

        {/* Needs the rows (an inbox's private owner may decide their own
            sends), so it sits under the list rather than popping in above it. */}
        {queue.data && !canDecide && !items.some(rowCanDecide) && !error ? (
          <div className="alert approvals-viewer-note" role="status">
            You can review pending sends, but only a workspace owner or admin can approve or reject them.
          </div>
        ) : null}

        {decided.length ? <DecidedTable rows={decided} t={t} /> : null}
      </StableBlock>

      <section className="approvals-settings" aria-labelledby="approvals-settings-title">
        <div className="approvals-settings-head">
          <h2 id="approvals-settings-title" className="approvals-decided-title">{t('approvals.panel.settingsTitle')}</h2>
          {!canDecide ? <span className="approvals-settings-note">{t('approvals.panel.settingsReadOnly')}</span> : null}
        </div>
        {/* The three rows fill in together, at the height they last had. */}
        <StableBlock id="approvals-settings" loading={settingsLoading} skeleton={<SettingsListSkeleton />}>
          <div className="card approvals-settings-list">
            <ApprovalWindowSetting />
            <FanoutLimitSetting />
            <SlackApprovalsSetting />
          </div>
        </StableBlock>
      </section>

      {decisionItem ? <DecisionDialog key={`${decisionItem.item.id}:${decisionItem.nonce ?? 0}`} item={decisionItem.item} decision={decisionItem.decision} changed={decisionItem.changed === true} submitting={submitting} onCancel={() => !submitting && setDecisionItem(null)} onConfirm={decide} t={t} /> : null}
    </div>
  );
}

/**
 * Recently decided sends, with the surface each decision was made on.
 *
 * Provenance matters here because there are three places a decision can come
 * from — the review card in the AI conversation, the authenticated review link
 * that card opens, and this dashboard — and they carry different weight. A
 * reject can happen in the card; an approve can only ever have come from a
 * signed-in browser session (docs/mcp-apps/contract.md §6). Showing where each
 * decision happened makes that visible instead of merely documented.
 *
 * `decided_via` is populated by a migration that may land after this code; the
 * column simply renders as a dash until then.
 */
function DecidedTable({ rows, t }) {
  const statusKey = {
    approved: 'approvals.panel.statusApproved',
    rejected: 'approvals.panel.statusRejected',
    expired: 'approvals.panel.statusExpired',
    cancelled: 'approvals.panel.statusCancelled',
  };
  return (
    <div className="approvals-decided">
      <div className="approvals-decided-title">{t('approvals.panel.decidedTitle')}</div>
      <div className="card" style={{ overflowX: 'auto' }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Inbox</th>
              <th>Subject</th>
              <th>{t('approvals.panel.colOutcome')}</th>
              <th>{t('approvals.panel.colWhere')}</th>
              <th>{t('approvals.panel.colDecided')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const viaKey = row.decided_via ? `approvals.review.via.${row.decided_via}` : null;
              return (
                <tr key={row.id}>
                  <td>{approvalLabel(row)}</td>
                  <td>{row.redacted ? <span className="sub">{t('approvals.panel.privateHidden')}</span> : row.summary?.subject || '(no subject)'}</td>
                  <td title={row.status === 'expired' ? 'Not decided within the approval window. Nothing was sent.' : undefined}>
                    {statusKey[row.status] ? t(statusKey[row.status]) : row.status}
                  </td>
                  <td>
                    {viaKey && t.has(viaKey) ? (
                      <span className="approvals-via">
                        <Icon name={row.decided_via === 'dashboard' ? 'activity' : 'zap'} size={12} />
                        {t(viaKey)}
                      </span>
                    ) : (
                      <span className="sub">—</span>
                    )}
                  </td>
                  <td>{row.decided_at ? new Date(row.decided_at).toLocaleString() : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The "?" next to a setting: its help article, where the longer explanation lives. */
function SettingHelp({ article, t }) {
  return (
    <Link
      className="approvals-setting-help"
      href={`/dashboard/help#article-${article}`}
      aria-label={t('approvals.panel.settingHelp')}
      title={t('approvals.panel.settingHelp')}
    >?</Link>
  );
}

/**
 * How long a held send stays decidable in this workspace
 * (GET/PUT /api/approvals/settings). Owners and admins change it; everyone
 * else sees it. A new window applies to sends held after the change.
 */
function ApprovalWindowSetting() {
  const t = useTranslations('dashboard');
  const { toast } = useToast();
  const settings = useDashboardData('/api/approvals/settings');
  // The value being saved, shown over the cached one until the PUT answers.
  const [pending, setPending] = useState(null);
  const [saving, setSaving] = useState(false);
  const state = {
    windowHours: pending ?? settings.data?.windowHours ?? 24,
    canEdit: settings.data?.canEdit === true,
  };

  const change = async (event) => {
    const windowHours = Number(event.target.value);
    setPending(windowHours);
    setSaving(true);
    try {
      const response = await fetch('/api/approvals/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ windowHours }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || t('approvals.window.saveFailed'));
      await settings.mutate((current) => ({ ...current, windowHours: payload.windowHours }), { revalidate: false });
      toast({ message: t('approvals.window.saved', { window: windowLabel(t, payload.windowHours) }), variant: 'success' });
    } catch (saveError) {
      toast({ message: requestErrorMessage(saveError, t('approvals.window.saveFailed')), variant: 'error' });
    } finally {
      setPending(null);
      setSaving(false);
    }
  };

  if (settings.isLoading) return <SettingRowPlaceholder />;
  if (!settings.data) return null;
  return (
    <div className="approvals-setting">
      <label htmlFor="approval-window" className="approvals-setting-label">{t('approvals.window.label')}</label>
      <div className="approvals-setting-control">
        {state.canEdit ? (
          <select id="approval-window" className="input" value={state.windowHours} onChange={change} disabled={saving}>
            {WINDOW_HOURS.map((hours) => (
              <option key={hours} value={hours}>{windowLabel(t, hours)}</option>
            ))}
          </select>
        ) : (
          <span id="approval-window" className="approvals-setting-value" title={t('approvals.panel.settingsReadOnly')}>
            {windowLabel(t, state.windowHours)}
          </span>
        )}
        <SettingHelp article="approve-held-send" t={t} />
      </div>
    </div>
  );
}

/**
 * The fan-out limit of this workspace (GET/PUT /api/approvals/settings,
 * fanoutRecipientLimit): how many recipients one identical message may reach
 * from one inbox in an hour before further copies wait for approval
 * (mcp-server/outbound-brakes.ts). Owners and admins change it; everyone else
 * sees it. Every change is in the Security page's team changes.
 */
function FanoutLimitSetting() {
  const t = useTranslations('dashboard');
  const { toast } = useToast();
  const settings = useDashboardData('/api/approvals/settings');
  const limit = typeof settings.data?.fanoutRecipientLimit === 'number' ? settings.data.fanoutRecipientLimit : null;
  const state = { limit, canEdit: settings.data?.canEdit === true };
  // null until the person types: the field shows the server's value (and a
  // background refresh may update it); once edited, only they change it.
  const [edited, setEdited] = useState(null);
  const draft = edited ?? (limit === null ? '' : String(limit));
  const [saving, setSaving] = useState(false);
  const bounds = { min: MIN_FANOUT_RECIPIENT_LIMIT, max: MAX_FANOUT_RECIPIENT_LIMIT };

  const value = Number(draft);
  const valid = /^\d+$/.test(draft.trim()) && value >= bounds.min && value <= bounds.max;
  const dirty = valid && value !== state.limit;

  const save = async (event) => {
    event.preventDefault();
    if (!valid) {
      toast({ message: t('approvals.fanoutLimit.invalid', bounds), variant: 'error' });
      return;
    }
    if (!dirty) return;
    setSaving(true);
    try {
      const response = await fetch('/api/approvals/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fanoutRecipientLimit: value }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || typeof payload.fanoutRecipientLimit !== 'number') throw new Error('save');
      await settings.mutate((current) => ({ ...current, fanoutRecipientLimit: payload.fanoutRecipientLimit }), { revalidate: false });
      setEdited(null);
      toast({ message: t('approvals.fanoutLimit.saved', { count: payload.fanoutRecipientLimit }), variant: 'success' });
    } catch {
      toast({ message: t('approvals.fanoutLimit.saveFailed'), variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  if (settings.isLoading) return <SettingRowPlaceholder />;
  if (limit === null) return null;
  return (
    <form className="approvals-setting" onSubmit={save}>
      <div className="approvals-setting-label">
        {t('approvals.fanoutLimit.before')}{' '}
        {state.canEdit ? (
          <input
            id="fanout-limit"
            className="input approvals-setting-number"
            type="number"
            inputMode="numeric"
            min={bounds.min}
            max={bounds.max}
            step={1}
            aria-label={t('approvals.fanoutLimit.label')}
            value={draft}
            onChange={(event) => setEdited(event.target.value)}
            disabled={saving}
          />
        ) : (
          <strong id="fanout-limit" title={t('approvals.panel.settingsReadOnly')}>{state.limit}</strong>
        )}
        {' '}{t('approvals.fanoutLimit.after')}
      </div>
      <div className="approvals-setting-control">
        {state.canEdit ? (
          <Btn size="sm" variant="secondary" type="submit" disabled={saving || !dirty}>
            {saving ? t('approvals.fanoutLimit.saving') : t('approvals.fanoutLimit.save')}
          </Btn>
        ) : null}
        <SettingHelp article="recipient-hold" t={t} />
      </div>
    </form>
  );
}

/**
 * Post held sends to a Slack channel (GET/PUT/DELETE /api/approvals/slack,
 * MCPE-12). Owners and admins paste an incoming webhook URL; everyone else sees
 * whether one is connected. The buttons in Slack open MCPEmails, where the
 * decision is made signed in. Sends from private mailboxes never go to Slack.
 */
function SlackApprovalsSetting() {
  const t = useTranslations('dashboard');
  const { toast } = useToast();
  const slack = useDashboardData('/api/approvals/slack');
  const state = {
    connected: slack.data?.connected === true,
    webhook: slack.data?.webhook ?? null,
    canEdit: slack.data?.canEdit === true,
  };
  const [url, setUrl] = useState('');
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const connect = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/approvals/slack', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ webhookUrl: url.trim() }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(payload.error_code === 'invalid_webhook'
          ? t('approvals.slack.invalid')
          : payload.error_code === 'slack_rejected' ? t('approvals.slack.rejected') : t('approvals.slack.saveFailed'));
        return;
      }
      await slack.mutate((current) => ({ ...current, connected: true, webhook: payload.webhook ?? null }), { revalidate: false });
      setUrl('');
      setOpen(false);
      toast({ message: t('approvals.slack.connectedToast'), variant: 'success' });
    } catch {
      setError(t('approvals.slack.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const disconnect = async () => {
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/approvals/slack', { method: 'DELETE' });
      if (!response.ok) throw new Error('failed');
      await slack.mutate((current) => ({ ...current, connected: false, webhook: null }), { revalidate: false });
      toast({ message: t('approvals.slack.disconnectedToast'), variant: 'success' });
    } catch {
      setError(t('approvals.slack.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const cancel = () => { setOpen(false); setUrl(''); setError(''); };

  if (slack.isLoading) return <SettingRowPlaceholder />;
  if (!slack.data) return null;
  return (
    <div className="approvals-setting approvals-setting-slack">
      <span className="approvals-setting-label">{t('approvals.slack.title')}</span>
      <div className="approvals-setting-control">
        {state.connected ? (
          <>
            <span className="approvals-setting-value approvals-setting-webhook">
              {t('approvals.slack.connected')}{state.webhook ? <span className="approvals-setting-muted"> {state.webhook}</span> : null}
            </span>
            {state.canEdit ? (
              <Btn size="sm" variant="secondary" onClick={disconnect} disabled={saving}>{t('approvals.slack.disconnect')}</Btn>
            ) : null}
          </>
        ) : state.canEdit ? (
          open ? null : <Btn size="sm" variant="secondary" onClick={() => setOpen(true)}>{t('approvals.slack.connect')}</Btn>
        ) : (
          <span className="approvals-setting-muted">{t('approvals.slack.notConnected')}</span>
        )}
        <SettingHelp article="approve-from-email-or-slack" t={t} />
      </div>
      {!state.connected && state.canEdit && open ? (
        <div className="approvals-setting-more">
          <form onSubmit={connect} className="approvals-slack-form">
            <input
              id="approvals-slack-url"
              aria-label={t('approvals.slack.urlLabel')}
              className="input"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="https://hooks.slack.com/services/..."
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              autoFocus
            />
            <Btn size="sm" type="submit" disabled={saving || !url.trim()}>
              {saving ? t('approvals.slack.connecting') : t('approvals.slack.connect')}
            </Btn>
            <Btn size="sm" variant="secondary" onClick={cancel} disabled={saving}>{t('approvals.panel.cancel')}</Btn>
          </form>
          <details className="approvals-slack-how">
            <summary>{t('approvals.slack.howTitle')}</summary>
            <ol>
              <li>{t('approvals.slack.how1')}</li>
              <li>{t('approvals.slack.how2')}</li>
              <li>{t('approvals.slack.how3')}</li>
            </ol>
          </details>
        </div>
      ) : null}
      {error ? <div role="alert" className="approvals-setting-error">{error}</div> : null}
    </div>
  );
}

/** One settings row's height while its first copy loads, so the list does not grow. */
function SettingRowPlaceholder() {
  return (
    <div className="approvals-setting" aria-busy="true" aria-hidden="true">
      <span className="sk" style={{ width: '42%', height: 14 }} />
    </div>
  );
}

/** The settings card while its first copies load: three rows of the real height. */
function SettingsListSkeleton() {
  return (
    <div className="card approvals-settings-list">
      <SettingRowPlaceholder />
      <SettingRowPlaceholder />
      <SettingRowPlaceholder />
    </div>
  );
}

/**
 * The queue while its first copy loads. Shaped like the compact all-clear
 * (the usual answer), with the same classes so it has the same height and
 * wraps the same way on a phone. A longer queue reserves its own height
 * through StableBlock's memory instead of guessing rows here.
 */
function ApprovalQueueSkeleton() {
  return (
    <div className="card approvals-card">
      <div className="approvals-empty" role="status" aria-label="Loading pending approvals">
        <span className="sk approvals-empty-sk-icon" aria-hidden="true" />
        {/* The real heading and list elements, so each line is exactly as
            tall as the text it stands in for. */}
        <div className="approvals-empty-copy" aria-hidden="true">
          <h2><i className="sk approvals-empty-sk-bar" style={{ width: '38%', height: 13 }} />{'\u00a0'}</h2>
          <ol className="approvals-empty-steps">
            <li><i className="sk approvals-empty-sk-bar" style={{ width: 132 }} />{'\u00a0'}</li>
            <li><i className="sk approvals-empty-sk-bar" style={{ width: 108 }} />{'\u00a0'}</li>
          </ol>
        </div>
        <span className="sk approvals-empty-action approvals-empty-sk-action" aria-hidden="true" />
      </div>
    </div>
  );
}

/**
 * The decision dialog. On open it loads this one approval's details
 * (`GET /api/approvals/[id]`): the current recipients and subject, the Bcc
 * addresses, the `revision` the decision carries, and whether it can be
 * approved at all. The queue itself decrypts nothing. Approve waits for those
 * details; Reject never does, since rejecting is safe whatever the request
 * says.
 */
function DecisionDialog({ item, decision, changed, submitting, onCancel, onConfirm, t }) {
  const approving = decision === 'approve';
  const [details, setDetails] = useState(null);
  const [detailsFailed, setDetailsFailed] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/approvals/${item.id}`, { cache: 'no-store' })
      .then(async (response) => {
        const payload = await response.json().catch(() => null);
        if (!live) return;
        if (!response.ok || !payload) setDetailsFailed(true);
        else setDetails(payload);
      })
      .catch(() => { if (live) setDetailsFailed(true); });
    return () => { live = false; };
  }, [item.id]);

  const bcc = Array.isArray(details?.bcc) ? details.bcc.filter(Boolean) : [];
  const bccCount = Math.max(
    typeof details?.bcc_count === 'number' ? details.bcc_count
      : typeof item.summary?.bcc_count === 'number' ? item.summary.bcc_count : 0,
    bcc.length,
  );
  const recipients = details
    ? (details.to?.length ? details.to.join(', ') : 'No recipient supplied')
    : recipientLabel(item);
  const subject = details ? details.subject : item.summary?.subject;
  const notApprovable = details?.approvable === false;
  const confirmDisabled = submitting || (approving && (!details || notApprovable));

  return (
    <div className="scrim" onClick={onCancel}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="approval-decision-title" onClick={(event) => event.stopPropagation()} style={{ width: 460 }}>
        <div className="modal-h">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <h2 id="approval-decision-title" style={{ margin: 0 }}>{approving ? 'Approve email send?' : 'Reject email send?'}</h2>
              <div className="sub" style={{ marginTop: 4 }}>{approving ? t('approvals.panel.approveSub') : 'This prepared email will not be sent.'}</div>
            </div>
            <button type="button" onClick={onCancel} disabled={submitting} aria-label="Close" style={{ background: 'transparent', border: 0, color: 'var(--fg-3)', cursor: submitting ? 'not-allowed' : 'pointer', padding: 4 }}><Icon name="x" size={16} /></button>
          </div>
        </div>
        <div className="modal-body">
          {changed ? (
            <div className="alert" role="alert" style={{ marginBottom: 12 }}>
              {t('approvals.panel.changedNotice')}
            </div>
          ) : null}
          {detailsFailed ? (
            <div className="alert alert-error" role="alert" style={{ marginBottom: 12 }}>
              {t('approvals.panel.detailsFailed')}
            </div>
          ) : null}
          {approving && notApprovable ? (
            <div className="alert" role="status" style={{ marginBottom: 12 }}>
              {t('approvals.review.bodyStoredWithProvider')}
            </div>
          ) : null}
          <dl style={{ margin: 0, display: 'grid', gap: 10 }}>
            <div><dt className="sub">Inbox</dt><dd style={{ margin: '2px 0 0' }}>{approvalLabel(item)}</dd></div>
            <div><dt className="sub">Recipients</dt><dd style={{ margin: '2px 0 0', overflowWrap: 'anywhere' }}>{recipients}</dd></div>
            {bccCount > 0 ? (
              <div>
                <dt className="sub">{t('approvals.review.bcc')}</dt>
                <dd style={{ margin: '2px 0 0', overflowWrap: 'anywhere' }}>
                  {bcc.length ? bcc.join(', ') : t('approvals.review.bccCount', { count: bccCount })}
                </dd>
              </div>
            ) : null}
            <div><dt className="sub">Subject</dt><dd style={{ margin: '2px 0 0' }}>{subject || '(no subject)'}</dd></div>
          </dl>
          <p className="sub" style={{ margin: '12px 0 0' }}>
            <Link href={`/approvals/${item.id}`}>{t('approvals.panel.openReview')}</Link>
          </p>
        </div>
        <div className="modal-foot">
          <Btn variant="secondary" onClick={onCancel} disabled={submitting}>Cancel</Btn>
          <Btn variant={approving ? 'primary' : 'danger'} onClick={() => onConfirm(details)} disabled={confirmDisabled}>
            {submitting ? 'Saving…' : approving && !details && !detailsFailed ? t('approvals.panel.loadingDetails') : approving ? t('approvals.panel.approveAndSend') : 'Reject request'}
          </Btn>
        </div>
      </div>
    </div>
  );
}
