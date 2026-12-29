'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { DashboardPhone } from './DashboardPhone';
import { intlLocale } from '@/i18n/intl-locale.mjs';
import { Btn, Icon } from '../Primitives';
import { OriginalMessage } from '../approvals/OriginalMessage';
import { LocalTime, useScheduledSend } from '../approvals/ApprovalTime';
import { deliveryInFlight, deliveryReasonText, formatTimeLeft, useNow } from '../approvals/approvalDisplay';
import { hasSenderWarning } from '@/lib/approvals/no-approval';
import { useEscapeKey } from './useEscapeKey';
import { useToast } from './Toast';
import { StableBlock, useDashboardData } from './data/dashboardData';
import {
  MAX_FANOUT_RECIPIENT_LIMIT,
  MIN_FANOUT_RECIPIENT_LIMIT,
} from '@/lib/approvals/fanout-limit';

/** How often the page looks again while a send is on its way, and for how long. */
const POLL_MS = 4000;
const POLL_MAX = 45;

function approvalLabel(item, t) {
  return item.inboxes?.display_name ?? item.inboxes?.email_address ?? t('approvals.panel.unknownInbox');
}

function recipientsOf(item) {
  return Array.isArray(item.summary?.to) ? item.summary.to.filter(Boolean) : [];
}

function recipientLabel(item, t) {
  const recipients = recipientsOf(item);
  return recipients.length ? recipients.join(', ') : t('approvals.panel.noRecipient');
}

function requestErrorMessage(error, fallback) {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** The server's own words for a failed cached GET (DashboardFetchError.body). */
function loadErrorMessage(error, fallback) {
  return typeof error?.body?.error === 'string' && error.body.error ? error.body.error : fallback;
}

function isPastDeadline(item, nowMs) {
  return Boolean(item.expires_at) && Date.parse(item.expires_at) <= nowMs;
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
/** A decision the server refused because the request is over: expired or decided. */
class ClosedError extends Error {}

/**
 * Waiting forwards grouped by the rule that queued them, from the live list on this
 * page. A forward with a sender warning is left for one-by-one review (`held`), and
 * "Approve all" covers the rest (`rows`), only when each of those goes to one address
 * with nobody copied. The server checks the same things again. Redacted rows carry
 * no rule link, so they never join a group.
 */
function ruleGroups(items) {
  const groups = new Map();
  for (const item of items) {
    if (item.redacted || item.kind !== 'rule_forward' || !item.rule_id || item.rule_deleted) continue;
    const group = groups.get(item.rule_id) ?? { ruleId: item.rule_id, ruleName: item.rule_name, rows: [], held: [] };
    (hasSenderWarning(item.no_approval_wait_reason) ? group.held : group.rows).push(item);
    groups.set(item.rule_id, group);
  }
  return [...groups.values()].filter((group) => group.rows.length + group.held.length > 1).map((group) => {
    const addresses = new Set();
    let single = true;
    for (const row of group.rows) {
      const to = recipientsOf(row);
      if (to.length !== 1 || (row.summary?.cc ?? []).length > 0 || Number(row.summary?.bcc_count ?? 0) > 0) single = false;
      to.forEach((address) => addresses.add(String(address).trim().toLowerCase()));
    }
    return { ...group, address: single && addresses.size === 1 ? [...addresses][0] : null };
  });
}

/**
 * Pending email send decisions. The list only shows the small review summary
 * supplied by the API. The original of a forward is read live, for one row, when a
 * person opens it.
 */
export function ApprovalsPanel({ taskView = false, reviewEnabled = false, phoneInboxes = [], userRole, ruleFilter = null, onClearRuleFilter }) {
  const t = useTranslations('dashboard');
  const { toast } = useToast();
  // The queue is live: held sends arrive, expire and get decided by others
  // (the review card, the review link, a colleague). The cached copy shows at
  // once; its buttons wait for this visit's refresh (`isFresh`).
  const queue = useDashboardData('/api/approvals', { tier: 'live' });
  const items = Array.isArray(queue.data?.approvals) ? queue.data.approvals : [];
  const decided = Array.isArray(queue.data?.decided) ? queue.data.decided : [];
  const loading = queue.isLoading;
  const loadError = queue.error ? loadErrorMessage(queue.error, t('approvals.panel.loadFailed')) : '';
  const [actionError, setActionError] = useState('');
  const error = actionError || loadError;
  const [decisionItem, setDecisionItem] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [again, setAgain] = useState(null);
  const [approveAll, setApproveAll] = useState(null);
  // A workspace admin can act on a redacted row on the web, but the phone
  // only receives requests for mailboxes the person can actually open.
  const onPhone = item => !item.redacted && !!item.inbox_id && phoneInboxes.some(box => box.id === item.inbox_id);
  const [finishedReview, setFinishedReview] = useState(null);
  // The role rule; each row also carries `can_decide` from the API, which adds
  // the owner of a private inbox deciding their own sends (lib/approvals/access.ts).
  const canDecide = userRole === 'owner' || userRole === 'admin';
  const rowCanDecide = (item) => (typeof item.can_decide === 'boolean' ? item.can_decide : canDecide);
  // The settings rows read these too (SWR shares the request); the panel only
  // needs to know when both have a first copy.
  const settingsQuery = useDashboardData('/api/approvals/settings');
  const slackQuery = useDashboardData('/api/approvals/slack');
  const settingsLoading = settingsQuery.isLoading || slackQuery.isLoading;
  const now = useNow();
  const polls = useRef(0);
  const { mutate } = queue;

  /** Refetch the queue; resolves to the pending rows (or null without a copy). */
  const reload = async () => {
    setActionError('');
    const fresh = await queue.mutate();
    return Array.isArray(fresh?.approvals) ? fresh.approvals : null;
  };

  // A send on its way: look again until it has an outcome.
  const inFlight = decided.some((row) => deliveryInFlight(row.delivery));
  useEffect(() => {
    if (!inFlight) { polls.current = 0; return undefined; }
    if (polls.current >= POLL_MAX) return undefined;
    const timer = window.setTimeout(() => {
      polls.current += 1;
      void mutate();
    }, POLL_MS);
    return () => window.clearTimeout(timer);
  }, [inFlight, queue.data, mutate]);

  // A row whose deadline passed while the page was open moves to the decided list.
  const lapsed = items.some((item) => isPastDeadline(item, now));
  useEffect(() => {
    if (!lapsed) return undefined;
    const timer = window.setTimeout(() => { void mutate(); }, 0);
    return () => window.clearTimeout(timer);
  }, [lapsed, mutate]);

  // The open dialog can not stay open on a request that can no longer be approved.
  const decisionLapsed = Boolean(decisionItem) && isPastDeadline(decisionItem.item, now);
  useEffect(() => {
    if (!decisionLapsed) return undefined;
    const timer = window.setTimeout(() => {
      setDecisionItem(null);
      toast({ message: t('approvals.panel.expiredWhileOpen'), variant: 'error' });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [decisionLapsed, toast, t]);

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
      if (!response.ok && payload.code === 'expired') throw new ClosedError(t('approvals.panel.expiredWhileOpen'));
      if (!response.ok && payload.code === 'not_pending') throw new ClosedError(t('approvals.panel.decidedElsewhere'));
      if (!response.ok) throw new Error(payload.error || t('approvals.panel.decisionFailed'));
      // Out of the cached queue at once, so coming back never shows it
      // pending; the refetch then lists it under "Recently decided" with its
      // provenance, rather than it just vanishing.
      const decidedId = decisionItem.item.id;
      setFinishedReview(visible.length === 1 && onPhone(decisionItem.item));
      void queue.mutate(
        (current) => (current && Array.isArray(current.approvals)
          ? { ...current, approvals: current.approvals.filter((item) => item.id !== decidedId) }
          : current),
        { revalidate: true },
      );
      toast({
        message: decisionItem.decision === 'approve'
          ? t(Date.parse(details?.send_at) > Date.now() ? 'approvals.review.done.scheduledTitle' : 'approvals.panel.approvedToast')
          : t('approvals.panel.rejectedToast'),
        variant: 'success',
      });
      setDecisionItem(null);
    } catch (decisionError) {
      if (decisionError instanceof ClosedError) {
        // Nothing to retry: it is over. Close, say why, and show where it went.
        setDecisionItem(null);
        toast({ message: decisionError.message, variant: 'error' });
        void queue.mutate();
        return;
      }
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
      const message = requestErrorMessage(decisionError, t('approvals.panel.decisionFailed'));
      toast({ message, variant: 'error' });
      setActionError(message);
    } finally {
      setSubmitting(false);
    }
  };

  const visible = items.filter((item) => !isPastDeadline(item, now));
  const shown = ruleFilter ? visible.filter((item) => item.rule_id === ruleFilter) : visible;
  const shownDecided = ruleFilter ? decided.filter((row) => row.rule_id === ruleFilter) : decided;
  const filterRuleName = ruleFilter
    ? (shown.find((item) => item.rule_name) ?? shownDecided.find((row) => row.rule_name))?.rule_name ?? null
    : null;
  const groups = canDecide ? ruleGroups(shown) : [];
  // Use the whole queue, even in a filtered view. An empty queue on arrival
  // is not a completed review, and another person's decision never triggers it.
  const caughtUp = canDecide && !taskView && !error && queue.isFresh && visible.length === 0;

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
          <Btn size="sm" variant="secondary" icon="refresh" onClick={() => { void reload(); }} disabled={loading || queue.isRefreshing}>{t('approvals.panel.tryAgain')}</Btn>
        </div>
      ) : null}

      {ruleFilter ? (
        <div className="alert" role="status" style={{ marginBottom: 16, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <span style={{ overflowWrap: 'anywhere' }}>
            {filterRuleName ? t('approvals.panel.filterShowing', { rule: filterRuleName }) : t('approvals.panel.filterShowingUnnamed')}
          </span>
          <Btn size="sm" variant="secondary" onClick={onClearRuleFilter}>{t('approvals.panel.filterClear')}</Btn>
        </div>
      ) : null}

      {/* Everything that depends on the queue (the list, the viewer note that
          needs its rows, the decided history) sits in one block that keeps
          the height it last had while the first copy loads, so nothing pops
          in above content already on screen. */}
      <StableBlock id="approvals-queue" loading={loading} skeleton={<ApprovalQueueSkeleton t={t} />}>
        {/* No copy and a failed load: only the error above, never the empty
            state, which would claim there is nothing to decide. */}
        {queue.data ? <div className="card approvals-card">
          {ruleFilter && shown.length === 0 ? (
            <div className="empty"><p>{t('approvals.panel.filterEmpty')}</p></div>
          ) : visible.length === 0 ? (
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
              <Link className="btn btn-secondary btn-sm approvals-empty-action" href={taskView ? "/dashboard/inboxes?view=task" : "/dashboard/inboxes"}>
                <Icon name="settings" size={13} className="btn-ico" />
                {t('approvals.panel.configureInbox')}
              </Link>
            </div>
          ) : (
            <>
              {groups.map((group) => (
                <div className="approvals-rule-bar" key={group.ruleId}>
                  <span>
                    {group.rows.length === 0
                      ? t('approvals.panel.ruleGroupAllHeld', { rule: group.ruleName ?? '', count: group.held.length })
                      : group.address
                        ? t('approvals.panel.ruleGroup', { rule: group.ruleName ?? '', count: group.rows.length, address: group.address })
                        : t('approvals.panel.ruleGroupMixed', { rule: group.ruleName ?? '', count: group.rows.length })}
                    {group.rows.length > 0 && group.held.length > 0 ? ` · ${t('approvals.panel.ruleGroupHeld', { count: group.held.length })}` : ''}
                  </span>
                  {group.address ? (
                    <Btn size="sm" variant="secondary" disabled={!queue.isFresh} onClick={() => setApproveAll({ group, outcomes: null })}>
                      {t('approvals.panel.approveAll')}
                    </Btn>
                  ) : null}
                </div>
              ))}
              <table className="data-table approvals-table">
                <thead>
                  <tr>
                    <th>{t('approvals.panel.colRequest')}</th>
                    <th>{t('approvals.panel.colRecipient')}</th>
                    <th>{t('approvals.panel.colSubject')}</th>
                    <th>{t('approvals.panel.colTimeLeft')}</th>
                    <th aria-label={t('approvals.panel.colDecision')} />
                  </tr>
                </thead>
                <tbody>{shown.map((item) => (
                  <tr key={item.id}>
                    <td data-label={t('approvals.panel.colRequest')}>
                      <RequestSource item={item} t={t} />
                      {item.send_at ? <div className="approvals-cell-sub">{t('approvals.review.sendAt')} <LocalTime iso={item.send_at} fallback={t('approvals.review.unknownTime')} /></div> : null}
                    </td>
                    <td data-label={t('approvals.panel.colRecipient')} className="approvals-wrap">
                      {item.redacted && !recipientsOf(item).length ? <span className="sub">{t('approvals.panel.privateHidden')}</span> : recipientLabel(item, t)}
                    </td>
                    <td data-label={t('approvals.panel.colSubject')}>
                      <span className="approvals-wrap">
                        {item.redacted ? <span className="sub">{t('approvals.panel.privateHidden')}</span> : item.summary?.subject || t('approvals.panel.noSubject')}
                      </span>
                      <span className="approvals-cell-sub">{approvalLabel(item, t)}</span>
                      {item.no_approval_wait_reason && t.has(`automations.noApproval.reason.${item.no_approval_wait_reason}`) ? (
                        <span className="approvals-cell-sub">{t(`automations.noApproval.reason.${item.no_approval_wait_reason}`)}</span>
                      ) : null}
                    </td>
                    <td data-label={t('approvals.panel.colTimeLeft')} className="approvals-time-left">
                      {formatTimeLeft(t, item.expires_at, now) ?? '—'}
                    </td>
                    <td data-label="" className="right">
                      {rowCanDecide(item) ? (
                        <div className="approvals-actions">
                          {/* Off until this visit's refresh lands: a cached row may
                              already have been decided elsewhere. */}
                          <Btn size="sm" variant="secondary" disabled={!queue.isFresh} onClick={() => setDecisionItem({ item, decision: 'reject' })}>{t('approvals.panel.reject')}</Btn>
                          <Btn size="sm" variant="primary" disabled={!queue.isFresh} onClick={() => setDecisionItem({ item, decision: 'approve' })}>{t('approvals.panel.reviewApprove')}</Btn>
                        </div>
                      ) : <span className="sub">{t('approvals.panel.ownerRequired')}</span>}
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            </>
          )}
        </div> : null}

        {/* Needs the rows (an inbox's private owner may decide their own
            sends), so it sits under the list rather than popping in above it. */}
        {queue.data && !canDecide && !items.some(rowCanDecide) && !error ? (
          <div className="alert approvals-viewer-note" role="status">
            {t('approvals.panel.memberNotice')}
          </div>
        ) : null}

        {caughtUp && finishedReview && !approveAll && <DashboardPhone placement="review" />}

        {shownDecided.length ? <DecidedTable rows={shownDecided} canDecide={canDecide} onForwardAgain={setAgain} t={t} /> : null}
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
          {caughtUp && finishedReview === null && reviewEnabled && !ruleFilter && <DashboardPhone placement="notifications" />}
        </StableBlock>
      </section>

      {decisionItem ? <DecisionDialog key={`${decisionItem.item.id}:${decisionItem.nonce ?? 0}`} item={decisionItem.item} decision={decisionItem.decision} changed={decisionItem.changed === true} submitting={submitting} now={now} onCancel={() => !submitting && setDecisionItem(null)} onConfirm={decide} t={t} /> : null}
      {again ? <ForwardAgainDialog row={again} onClose={() => setAgain(null)} onDone={() => { setAgain(null); void queue.mutate(); }} t={t} toast={toast} /> : null}
      {approveAll ? <ApproveAllDialog state={approveAll} setState={setApproveAll} onDone={(approved) => {
        setFinishedReview(approved === visible.length && approved === approveAll.group.rows.length && approveAll.group.rows.every(onPhone));
        void queue.mutate();
      }} t={t} /> : null}
    </div>
  );
}

function RequestSource({ item, t }) {
  const operationKey = `approvals.review.operations.${item.operation}`;
  const operation = t.has(operationKey) ? t(operationKey) : item.operation;
  // A redacted row (a mailbox the viewer cannot read) carries no rule link.
  if (item.kind === 'rule_forward') {
    return (
      <span className="approvals-source">
        {item.rule_name ?? t('approvals.panel.unnamedRule')}
        <span className="approvals-source-kind">
          {operation}{item.rule_deleted ? ` · ${t('approvals.panel.ruleDeleted')}` : ''}
        </span>
      </span>
    );
  }
  if (item.redacted) {
    return <span className="approvals-source"><span className="approvals-source-kind">{operation}</span></span>;
  }
  return (
    <span className="approvals-source">
      {t('approvals.panel.sourceAi')}
      <span className="approvals-source-kind">{operation}</span>
    </span>
  );
}

/** A row's outcome: the decision, then what became of the send. */
function Outcome({ row, t }) {
  const statusKey = {
    approved: 'approvals.panel.statusApproved',
    rejected: 'approvals.panel.statusRejected',
    expired: 'approvals.panel.statusExpired',
    cancelled: 'approvals.panel.statusCancelled',
  }[row.status];
  const delivery = row.delivery;
  const label = delivery ? t(`approvals.delivery.${delivery.state}`) : statusKey ? t(statusKey) : row.status;
  const reason = deliveryReasonText(t, delivery);
  return (
    <>
      <span className={`approvals-outcome${delivery?.state === 'failed' ? ' approvals-outcome-failed' : ''}`}>{label}</span>
      {reason ? <span className="approvals-outcome-reason">{reason}</span> : null}
    </>
  );
}

/**
 * Recently decided sends, with the surface each decision was made on.
 *
 * Provenance matters here because there are several places a decision can come
 * from, and they carry different weight. A reject can happen in the card; an
 * approve can only ever have come from a signed-in browser session
 * (docs/mcp-apps/contract.md §6). `decider` says who: a person, nobody (it expired
 * or was cancelled), or something automatic. Only a person's decision names a
 * surface, so an expired row never reads as decided by someone.
 */
function DecidedTable({ rows, canDecide, onForwardAgain, t }) {
  const locale = useLocale();
  return (
    <div className="approvals-decided">
      <div className="approvals-decided-title">{t('approvals.panel.decidedTitle')}</div>
      <div className="card">
        <table className="data-table approvals-table">
          <thead>
            <tr>
              <th>{t('approvals.panel.colRequest')}</th>
              <th>{t('approvals.panel.colSubject')}</th>
              <th>{t('approvals.panel.colOutcome')}</th>
              <th>{t('approvals.panel.colWhere')}</th>
              <th>{t('approvals.panel.colDecided')}</th>
              <th aria-label={t('approvals.panel.colDecision')} />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const viaKey = row.decided_via ? `approvals.review.via.${row.decided_via}` : null;
              const closedAt = row.decided_at ?? row.expires_at;
              return (
                <tr key={row.id}>
                  <td data-label={t('approvals.panel.colRequest')}><RequestSource item={row} t={t} /></td>
                  <td data-label={t('approvals.panel.colSubject')}>
                    <span className="approvals-wrap">
                      {row.redacted ? <span className="sub">{t('approvals.panel.privateHidden')}</span> : row.summary?.subject || t('approvals.panel.noSubject')}
                    </span>
                    <span className="approvals-cell-sub">{approvalLabel(row, t)}</span>
                  </td>
                  <td data-label={t('approvals.panel.colOutcome')}><Outcome row={row} t={t} /></td>
                  <td data-label={t('approvals.panel.colWhere')}>
                    {row.decided_via === 'no_approval_rule' ? (
                      <span className="approvals-via">
                        <Icon name="zap" size={12} />
                        {row.no_approval_rule_name
                          ? t('approvals.panel.sentWithoutApproval', { rule: row.no_approval_rule_name })
                          : t('approvals.panel.sentWithoutApprovalUnnamed')}
                      </span>
                    ) : row.decider === 'automatic' ? (
                      <span className="approvals-via"><Icon name="zap" size={12} />{t('approvals.panel.decidedAutomatically')}</span>
                    ) : row.decider === 'person' && viaKey && t.has(viaKey) ? (
                      <span className="approvals-via">
                        <Icon name={row.decided_via === 'dashboard' ? 'activity' : 'zap'} size={12} />
                        {t(viaKey)}
                      </span>
                    ) : row.status === 'expired' ? (
                      <span className="sub">{t('approvals.panel.nobodyDecided')}</span>
                    ) : (
                      <span className="sub">—</span>
                    )}
                  </td>
                  <td data-label={t('approvals.panel.colDecided')}>{closedAt ? new Date(closedAt).toLocaleString(intlLocale(locale)) : '—'}</td>
                  <td data-label="" className="right">
                    {canDecide && row.can_forward_again ? (
                      <div className="approvals-actions">
                        <Btn size="sm" variant="secondary" onClick={() => onForwardAgain(row)}>{t('approvals.panel.forwardAgain')}</Btn>
                      </div>
                    ) : canDecide && (row.status === 'expired' || row.delivery?.state === 'failed') && row.kind === 'rule_forward' && row.rule_deleted ? (
                      <span className="sub">{t('approvals.panel.forwardAgainRuleDeleted')}</span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ForwardAgainDialog({ row, onClose, onDone, t, toast }) {
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState('');
  const address = recipientLabel(row, t);
  useEscapeKey(() => { if (!working) onClose(); });
  const submit = async () => {
    setWorking(true);
    setFailure('');
    try {
      const response = await fetch(`/api/approvals/${row.id}/forward-again`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const key = `approvals.panel.forwardAgainErrors.${payload.code}`;
        setFailure(t.has(key) ? t(key) : t('approvals.panel.forwardAgainErrors.generic'));
        return;
      }
      toast({ message: t('approvals.panel.forwardAgainDone'), variant: 'success' });
      onDone();
    } catch {
      setFailure(t('approvals.panel.forwardAgainErrors.generic'));
    } finally {
      setWorking(false);
    }
  };
  return (
    <div className="scrim" onClick={() => !working && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="forward-again-title" onClick={(event) => event.stopPropagation()} style={{ width: 460 }}>
        <div className="modal-h">
          <h2 id="forward-again-title" style={{ margin: 0 }}>{t('approvals.panel.forwardAgainTitle')}</h2>
          <div className="sub" style={{ marginTop: 4 }}>{t(row.delivery?.state === 'failed' ? 'approvals.panel.forwardAgainBodyFailed' : 'approvals.panel.forwardAgainBody')}</div>
        </div>
        <div className="modal-body">
          {failure ? <div className="alert alert-error" role="alert">{failure}</div> : null}
          <dl style={{ margin: 0, display: 'grid', gap: 10 }}>
            <div><dt className="sub">{t('approvals.panel.colRecipient')}</dt><dd style={{ margin: '2px 0 0', overflowWrap: 'anywhere' }}>{address}</dd></div>
            <div><dt className="sub">{t('approvals.panel.colSubject')}</dt><dd style={{ margin: '2px 0 0', overflowWrap: 'anywhere' }}>{row.summary?.subject || t('approvals.panel.noSubject')}</dd></div>
          </dl>
        </div>
        <div className="modal-foot">
          <Btn variant="secondary" onClick={onClose} disabled={working}>{t('approvals.panel.cancel')}</Btn>
          <Btn variant="primary" onClick={submit} disabled={working}>{working ? t('approvals.panel.saving') : t('approvals.panel.forwardAgainConfirm')}</Btn>
        </div>
      </div>
    </div>
  );
}

function ApproveAllDialog({ state, setState, onDone, t }) {
  const { group, outcomes } = state;
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState('');
  const close = () => { if (!working) setState(null); };
  useEscapeKey(close);
  const subjectOf = (id) => group.rows.find((row) => row.id === id)?.summary?.subject || t('approvals.panel.noSubject');

  const submit = async () => {
    setWorking(true);
    setFailure('');
    try {
      const response = await fetch('/api/approvals/approve-rule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rule_id: group.ruleId,
          address: group.address,
          // Exactly the rows this dialog counted, at the versions the page holds.
          items: group.rows.map((row) => ({ id: row.id, revision: row.revision })),
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const key = `approvals.panel.approveAllErrors.${payload.code}`;
        setFailure(t.has(key) ? t(key) : t('approvals.panel.approveAllErrors.generic'));
        onDone();
        return;
      }
      const results = payload.outcomes ?? [];
      setState({ group, outcomes: results });
      onDone(results.filter(row => row.outcome === 'approved').length);
    } catch {
      setFailure(t('approvals.panel.approveAllErrors.generic'));
    } finally {
      setWorking(false);
    }
  };

  const approvedCount = (outcomes ?? []).filter((row) => row.outcome === 'approved').length;
  return (
    <div className="scrim" onClick={close}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="approve-all-title" onClick={(event) => event.stopPropagation()} style={{ width: 500 }}>
        <div className="modal-h">
          <h2 id="approve-all-title" style={{ margin: 0 }}>
            {outcomes
              ? t('approvals.panel.approveAllDone', { approved: approvedCount, total: outcomes.length })
              : t('approvals.panel.approveAllTitle', { count: group.rows.length })}
          </h2>
          {outcomes ? null : (
            <div className="sub" style={{ marginTop: 4, overflowWrap: 'anywhere' }}>
              {t('approvals.panel.approveAllBody', { count: group.rows.length, rule: group.ruleName ?? '', address: group.address })}
            </div>
          )}
        </div>
        <div className="modal-body">
          {failure ? <div className="alert alert-error" role="alert">{failure}</div> : null}
          {outcomes ? (
            <ul className="approvals-result-list">
              {outcomes.map((row) => (
                <li key={row.id}>
                  <span>{subjectOf(row.id)}</span>
                  <span>{t(`approvals.panel.approveAllOutcome.${row.outcome}`)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <>
              {group.held.length > 0 ? (
                <div className="alert" role="status">{t('approvals.panel.approveAllHeld', { count: group.held.length })}</div>
              ) : null}
              <p className="sub" style={{ margin: 0 }}>{t('approvals.panel.approveAllPacing')}</p>
            </>
          )}
        </div>
        <div className="modal-foot">
          {outcomes ? (
            <Btn variant="primary" onClick={close}>{t('approvals.panel.close')}</Btn>
          ) : (
            <>
              <Btn variant="secondary" onClick={close} disabled={working}>{t('approvals.panel.cancel')}</Btn>
              <Btn variant="primary" onClick={submit} disabled={working || failure !== ''}>
                {working ? t('approvals.panel.saving') : t('approvals.panel.approveAllConfirm', { count: group.rows.length })}
              </Btn>
            </>
          )}
        </div>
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
function ApprovalQueueSkeleton({ t }) {
  return (
    <div className="card approvals-card">
      <div className="approvals-empty" role="status" aria-label={t('approvals.panel.loading')}>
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
 * approved at all. For a forward it also reads the original live. The queue
 * itself decrypts nothing. Approve waits for those details; Reject never does,
 * since rejecting is safe whatever the request says.
 */
function DecisionDialog({ item, decision, changed, submitting, now, onCancel, onConfirm, t }) {
  const approving = decision === 'approve';
  const [details, setDetails] = useState(null);
  const [detailsFailed, setDetailsFailed] = useState(false);
  useEscapeKey(onCancel);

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

  const scheduled = useScheduledSend(details?.send_at);
  const bcc = Array.isArray(details?.bcc) ? details.bcc.filter(Boolean) : [];
  const bccCount = Math.max(
    typeof details?.bcc_count === 'number' ? details.bcc_count
      : typeof item.summary?.bcc_count === 'number' ? item.summary.bcc_count : 0,
    bcc.length,
  );
  const recipients = details
    ? (details.to?.length ? details.to.join(', ') : t('approvals.panel.noRecipient'))
    : recipientLabel(item, t);
  const subject = details ? details.subject : item.summary?.subject;
  const notApprovable = details?.approvable === false;
  const confirmDisabled = submitting || (approving && (!details || notApprovable));
  const timeLeft = formatTimeLeft(t, item.expires_at, now);
  // A redacted row's original is content the viewer may not read.
  const isForward = item.operation === 'email_forward' && !item.redacted;

  return (
    <div className="scrim" onClick={onCancel}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="approval-decision-title" onClick={(event) => event.stopPropagation()} style={{ width: 500 }}>
        <div className="modal-h">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <h2 id="approval-decision-title" style={{ margin: 0 }}>{t(!approving ? 'approvals.panel.rejectTitle' : scheduled ? 'approvals.review.scheduleTitle' : 'approvals.panel.approveTitle')}</h2>
              <div className="sub" style={{ marginTop: 4 }}>{!approving ? t('approvals.panel.rejectSub') : details && !details.redacted && !notApprovable ? t(scheduled ? 'approvals.review.scheduleSub' : 'approvals.panel.approveSub') : null}</div>
            </div>
            <button type="button" onClick={onCancel} disabled={submitting} aria-label={t('approvals.panel.close')} style={{ background: 'transparent', border: 0, color: 'var(--fg-3)', cursor: submitting ? 'not-allowed' : 'pointer', padding: 4 }}><Icon name="x" size={16} /></button>
          </div>
        </div>
        <div className="modal-body">
          {hasSenderWarning(item.no_approval_wait_reason) ? (
            <div className="alert alert-error" role="alert">
              {t(`approvals.senderWarning.${item.no_approval_wait_reason}`)}
            </div>
          ) : null}
          {changed ? (
            <div className="alert" role="alert">
              {t('approvals.panel.changedNotice')}
            </div>
          ) : null}
          {detailsFailed ? (
            <div className="alert alert-error" role="alert">
              {t('approvals.panel.detailsFailed')}
            </div>
          ) : null}
          {approving && notApprovable ? (
            <div className="alert" role="status">
              {t('approvals.review.bodyStoredWithProvider')}
            </div>
          ) : null}
          <dl style={{ margin: 0, display: 'grid', gap: 10 }}>
            <div><dt className="sub">{t('approvals.panel.fieldRequest')}</dt><dd style={{ margin: '2px 0 0' }}><RequestSource item={item} t={t} /></dd></div>
            <div><dt className="sub">{t('approvals.panel.fieldInbox')}</dt><dd style={{ margin: '2px 0 0', overflowWrap: 'anywhere' }}>{approvalLabel(item, t)}</dd></div>
            <div><dt className="sub">{t('approvals.panel.fieldRecipients')}</dt><dd style={{ margin: '2px 0 0', overflowWrap: 'anywhere' }}>{recipients}</dd></div>
            {details?.cc?.length ? (
              <div><dt className="sub">{t('approvals.review.cc')}</dt><dd style={{ margin: '2px 0 0', overflowWrap: 'anywhere' }}>{details.cc.join(', ')}</dd></div>
            ) : null}
            {details?.send_at ? (
              <div>
                <dt className="sub">{t('approvals.review.sendAt')}</dt>
                <dd style={{ margin: '2px 0 0' }}>
                  <LocalTime iso={details.send_at} fallback={t('approvals.review.unknownTime')} />
                  {approving && !scheduled ? <div>{t('approvals.review.timePassed')}</div> : null}
                </dd>
              </div>
            ) : null}
            {bccCount > 0 ? (
              <div>
                <dt className="sub">{t('approvals.review.bcc')}</dt>
                <dd style={{ margin: '2px 0 0', overflowWrap: 'anywhere' }}>
                  {bcc.length ? bcc.join(', ') : t('approvals.review.bccCount', { count: bccCount })}
                </dd>
              </div>
            ) : null}
            <div><dt className="sub">{t('approvals.panel.fieldSubject')}</dt><dd style={{ margin: '2px 0 0', overflowWrap: 'anywhere' }}>{subject || t('approvals.panel.noSubject')}</dd></div>
            {timeLeft ? <div><dt className="sub">{t('approvals.panel.colTimeLeft')}</dt><dd style={{ margin: '2px 0 0' }}>{timeLeft}</dd></div> : null}
          </dl>
          {isForward ? <OriginalMessage approvalId={item.id} /> : null}
          <p className="sub" style={{ margin: 0 }}>
            <Link href={`/approvals/${item.id}`}>{t('approvals.panel.openReview')}</Link>
          </p>
        </div>
        <div className="modal-foot">
          <Btn variant="secondary" onClick={onCancel} disabled={submitting}>{t('approvals.panel.cancel')}</Btn>
          <Btn variant={approving ? 'primary' : 'danger'} onClick={() => onConfirm(details)} disabled={confirmDisabled}>
            {submitting ? t('approvals.panel.saving') : approving && !details && !detailsFailed ? t('approvals.panel.loadingDetails') : approving ? t(scheduled ? 'approvals.review.schedule' : 'approvals.panel.approveAndSend') : t('approvals.panel.rejectConfirm')}
          </Btn>
        </div>
      </div>
    </div>
  );
}
