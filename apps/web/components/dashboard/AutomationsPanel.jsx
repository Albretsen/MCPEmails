'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { DashboardPhone } from './DashboardPhone';
import { intlLocale, joinList } from '@/i18n/intl-locale.mjs';
import { APPROVAL_LIST_LIMIT, waitingForRule } from '@/lib/approvals/waiting';
import { Badge, Btn, Icon } from '../Primitives';
import { useEscapeKey } from './useEscapeKey';
import { useToast } from './Toast';
import { StableBlock, useDashboardData } from './data/dashboardData';
import { NoApprovalRules, RunsWithoutApprovalBadge } from './NoApprovalRules';
import { canonicalJson, formCoverage } from '@/lib/approvals/no-approval';
// Health is derived in one place, shared with the server-side validator module,
// so the banner and the row can never disagree about whether a rule is broken.
// `unrunnableFilterFields` is the same idea one level deeper: it re-exports the
// edge function translator's own account of which criteria a provider cannot
// run, so this form, /api/automations and the MCP server give one verdict
// rather than three. See the block above it in lib/automations/rules.ts.
import {
  automationHealth,
  AUTOMATION_ERROR_MESSAGE_KEYS,
  KEY_MISSING_SCOPE_CODE,
  MAX_NAME_LENGTH,
  missingActionScopes,
  searchDialectFor,
  unrunnableFilterFields,
} from '@/lib/automations/rules';
import {
  buildRuleAction,
  buildRuleFilter,
  duplicateRuleDraft,
  editPatch,
  filterConditions,
  hiddenActionFields,
  hiddenFilterFields,
  parseRecipients,
} from '@/lib/automations/rule-form';
import { PREVIEW_ERROR_MESSAGE_KEYS } from '@/lib/automations/preview-errors';

/* AutomationsPanel.jsx: scheduled, unattended triage rules.

   This is the only surface in the product where the server touches a mailbox
   with nobody watching, so the panel is built around three things a user needs
   before they will trust it:

     1. A standing, always-visible statement of what an automation can and
        cannot do (it never deletes mail; forwarding is approval-gated). It sits
        above the list rather than inside the create modal, because it has to be
        true of every rule already running, not just the one being written.
     2. A Preview button in the form that runs the filter against the real
        mailbox and shows the matches BEFORE anything is enabled. Rules are
        always created switched off, so preview is the step between writing a
        filter and letting it act.
     3. A run log per rule, down to what happened to each individual message.

   Run history is a modal, not a route: the dashboard's catch-all 404s on paths
   deeper than one segment, so /dashboard/automations/<id>/runs cannot exist. */

const CADENCE_OPTIONS = [
  { minutes: 15, key: 'm15' },
  { minutes: 30, key: 'm30' },
  { minutes: 60, key: 'h1' },
  { minutes: 180, key: 'h3' },
  { minutes: 360, key: 'h6' },
  { minutes: 720, key: 'h12' },
  { minutes: 1440, key: 'd1' },
];

const ACTION_TYPES = ['move', 'label', 'mark_read', 'forward', 'draft_reply'];

const ACTION_LABEL_KEY = {
  move: 'automations.actionType.move',
  label: 'automations.actionType.label',
  mark_read: 'automations.actionType.markRead',
  forward: 'automations.actionType.forward',
  draft_reply: 'automations.actionType.draftReply',
};

// Status to badge tone. Only the five tones that have CSS exist:
// live | brand | neutral | amber | red.
const RUN_STATUS_TONE = {
  running: 'brand',
  completed: 'live',
  completed_with_errors: 'amber',
  failed: 'red',
  skipped: 'neutral',
};

const RUN_STATUS_KEY = {
  running: 'automations.status.running',
  completed: 'automations.status.completed',
  completed_with_errors: 'automations.status.completedWithErrors',
  failed: 'automations.status.failed',
  skipped: 'automations.status.skipped',
};

const OUTCOME_TONE = {
  applied: 'live',
  queued_for_approval: 'amber',
  failed: 'red',
  skipped_duplicate: 'neutral',
  skipped_loop: 'neutral',
};

const OUTCOME_KEY = {
  applied: 'automations.runs.outcomeApplied',
  queued_for_approval: 'automations.runs.outcomeQueued',
  failed: 'automations.runs.outcomeFailed',
  skipped_duplicate: 'automations.runs.outcomeSkipped',
  skipped_loop: 'automations.runs.outcomeLoop',
};

// What became of a held forward, read from its approval when the log is opened.
const FORWARD_STATE_TONE = { waiting: 'amber', sending: 'amber', sent: 'live', failed: 'red', rejected: 'neutral', expired: 'neutral', closed: 'neutral' };

/** While a run has forwards waiting and did nothing else, it says so rather than Completed. */
function runIsWaiting(run) {
  if (run.status !== 'completed' || (run.queued ?? 0) === 0 || (run.succeeded ?? 0) > 0) return false;
  return (run.forwards?.waiting ?? run.queued) > 0;
}

function runStatusKey(run) {
  return runIsWaiting(run) ? 'automations.status.queued' : (RUN_STATUS_KEY[run.status] ?? null);
}

function runStatusTone(run) {
  return runIsWaiting(run) ? 'amber' : (RUN_STATUS_TONE[run.status] ?? 'neutral');
}

/** Text filter fields the form exposes, in the order they read best. */
const TEXT_FILTERS = [
  { field: 'from', labelKey: 'automations.modal.filterFrom' },
  { field: 'to', labelKey: 'automations.modal.filterTo' },
  { field: 'subject', labelKey: 'automations.modal.filterSubject' },
  { field: 'body', labelKey: 'automations.modal.filterBody' },
];

const BOOLEAN_FILTERS = [
  { field: 'unread', labelKey: 'automations.modal.filterUnread' },
  { field: 'has_attachment', labelKey: 'automations.modal.filterHasAttachment' },
  { field: 'flagged', labelKey: 'automations.modal.filterFlagged' },
];

/**
 * Every NormalizedSearch field, in the user's words.
 *
 * Wider than the form, on purpose. The refusal below names whichever fields the
 * provider cannot run, and a rule written through MCP can carry `cc`, `text`,
 * `since` or `before` even though this form never offers them — telling someone
 * their rule cannot run "because of since" would be no help at all.
 */
const FILTER_FIELD_LABEL_KEY = {
  from: 'automations.modal.filterFrom',
  to: 'automations.modal.filterTo',
  cc: 'automations.modal.filterCc',
  subject: 'automations.modal.filterSubject',
  body: 'automations.modal.filterBody',
  text: 'automations.modal.filterText',
  unread: 'automations.modal.filterUnread',
  has_attachment: 'automations.modal.filterHasAttachment',
  flagged: 'automations.modal.filterFlagged',
  since: 'automations.modal.filterSince',
  before: 'automations.modal.filterBefore',
};

/**
 * The three search dialects, named in the reader's language.
 *
 * "Gmail" and "Outlook" are brands and stay as they are in every locale; only
 * the generic IMAP baseline is prose, and it is the one a Norwegian or Chinese
 * reader would otherwise meet in English.
 */
const SEARCH_DIALECT_LABEL_KEY = {
  gmail: 'automations.modal.dialectGmail',
  outlook: 'automations.modal.dialectOutlook',
  imap: 'automations.modal.dialectImap',
};

/**
 * `"a"`, `"a" and "b"`, `"a", "b" and "c"` — the list style the refusal reads
 * best in.
 *
 * The labels are quoted because they are UI elements, not prose: "cannot search
 * by Has an attachment" reads as a broken sentence, and lowercasing the label
 * would be wrong in half these languages. The quote marks, the commas and the
 * "and" all come from the locale, since English straight quotes, Norwegian,
 * French and Spanish guillemets and Chinese corner-less quotes are all different
 * marks, and Chinese and Japanese lists have a comma of their own.
 */
function joinFieldLabels(fields, t, locale) {
  return joinList(fields.map((field) => t('automations.modal.filterFieldQuoted', {
    label: FILTER_FIELD_LABEL_KEY[field] ? t(FILTER_FIELD_LABEL_KEY[field]) : field,
  })), locale);
}

function formatTimestamp(value, locale) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toLocaleString(intlLocale(locale));
}

/**
 * When the scheduler should next pick the rule up: the last start plus the
 * interval, or "now" when that moment has already passed (it is due and runs
 * on the next scheduler tick). Same day shows the time only.
 */
export function formatNextRun(lastStartedAt, intervalMinutes, locale, now = new Date()) {
  if (!intervalMinutes) return null;
  const last = lastStartedAt ? new Date(lastStartedAt) : null;
  if (!last || Number.isNaN(last.getTime())) return null;
  const next = new Date(Math.max(last.getTime() + intervalMinutes * 60_000, now.getTime()));
  const sameDay = next.toDateString() === now.toDateString();
  return sameDay
    ? next.toLocaleTimeString(intlLocale(locale), { hour: '2-digit', minute: '2-digit' })
    : next.toLocaleString(intlLocale(locale), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function inboxLabel(row) {
  return row?.inboxes?.display_name || row?.inboxes?.email_address || null;
}

/** The cause in the user's terms. An unmapped code becomes "check the run log". */
function causeText(errorCode, t) {
  const key = errorCode ? AUTOMATION_ERROR_MESSAGE_KEYS[errorCode] : null;
  return key ? t(key) : t('automations.health.causeUnknown');
}

/* ── Panel ─────────────────────────────────────────────────────────────── */

/**
 * @param userRole  workspace role of the signed-in user
 * @param inboxes   [{ id, label, address }] from the dashboard's server fetch
 * @param keys      [{ id, name, scopes, inboxIds }] from the dashboard's server fetch
 */
export function AutomationsPanel({ userRole, inboxes = [], keys = [], pendingApprovals = [], onOpenApprovalsForRule }) {
  const t = useTranslations('dashboard');
  const { toast } = useToast();

  // Settled data (only this workspace's owners and admins change it); the
  // cached copy shows at once and every visit refreshes it.
  const list = useDashboardData('/api/automations');
  const rules = useMemo(() => (Array.isArray(list.data?.automations) ? list.data.automations : []), [list.data]);
  const loading = list.isLoading;
  const error = list.error
    ? (typeof list.error.body?.error === 'string' && list.error.body.error ? list.error.body.error : t('automations.errorLoad'))
    : '';
  const [formRule, setFormRule] = useState(null); // { mode: 'create' | 'edit', rule }
  const [runsRule, setRunsRule] = useState(null);
  const [savedRuleId, setSavedRuleId] = useState(null);
  const [deleteRule, setDeleteRule] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [approvalHelpOpen, setApprovalHelpOpen] = useState(false);

  const canManage = userRole === 'owner' || userRole === 'admin';

  /** Refetch the list into the shared cache. */
  const reload = list.mutate;

  // No-approval rules (NoApprovalRules.jsx) and which automations they cover,
  // through the dashboard's shared cache. A failure leaves the section out and
  // every row saying what it says without coverage. The server decides at run
  // time regardless.
  const noApprovalQuery = useDashboardData('/api/no-approval-rules');
  const noApproval = noApprovalQuery.error ? null : noApprovalQuery.data ?? null;
  const loadNoApproval = noApprovalQuery.mutate;

  const coverageByRule = useMemo(
    () => new Map((noApproval?.coverage ?? []).map((row) => [row.triage_rule_id, row])),
    [noApproval],
  );

  // The receipt email links here: ?runs=<automation id> opens that run log.
  const [wantedRuns, setWantedRuns] = useState(() => (
    typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('runs')
  ));
  useEffect(() => {
    if (!wantedRuns || rules.length === 0) return undefined;
    const rule = rules.find((row) => row.id === wantedRuns);
    const timer = window.setTimeout(() => {
      if (rule) setRunsRule(rule);
      setWantedRuns(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [wantedRuns, rules]);

  // A rule holding a lease is mid-run. Poll while any is, so the last-run column
  // resolves on its own instead of leaving the user to guess when to refresh.
  const anyRunning = rules.some((rule) => Boolean(rule.running_since));
  useEffect(() => {
    if (!anyRunning) return undefined;
    const id = window.setInterval(() => { void reload(); }, 5000);
    return () => window.clearInterval(id);
  }, [anyRunning, reload]);

  const toggleEnabled = async (rule) => {
    if (!canManage || busyId) return;
    setBusyId(rule.id);
    try {
      const response = await fetch(`/api/automations/${rule.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !rule.enabled }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.code === KEY_MISSING_SCOPE_CODE
          ? t('automations.health.causeScopeDenied')
          : (payload.error || t('automations.errorGeneric')));
      }
      toast({ message: rule.enabled ? t('automations.toastDisabled') : t('automations.toastEnabled'), variant: 'success' });
      // Write through at once, then refetch for the server's own row.
      await reload(
        (current) => (current && Array.isArray(current.automations)
          ? { ...current, automations: current.automations.map((row) => (row.id === rule.id ? { ...row, enabled: !rule.enabled } : row)) }
          : current),
        { revalidate: true },
      );
    } catch (toggleError) {
      toast({ message: toggleError instanceof Error && toggleError.message ? toggleError.message : t('automations.errorGeneric'), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const removeRule = async (cancelWaiting) => {
    if (!deleteRule || busyId) return;
    setBusyId(deleteRule.id);
    try {
      const response = await fetch(`/api/automations/${deleteRule.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cancel_waiting: cancelWaiting }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || t('automations.errorGeneric'));
      if (payload.cancel_failed) {
        toast({ message: t('automations.toastDeletedCancelFailed'), variant: 'error' });
      } else if (payload.cancelled > 0) {
        toast({ message: t('automations.toastDeletedCancelled', { count: payload.cancelled }), variant: 'success' });
      } else {
        toast({ message: t('automations.toastDeleted'), variant: 'success' });
      }
      setDeleteRule(null);
      const deletedId = deleteRule.id;
      await reload(
        (current) => (current && Array.isArray(current.automations)
          ? { ...current, automations: current.automations.filter((row) => row.id !== deletedId) }
          : current),
        { revalidate: true },
      );
    } catch (removeError) {
      toast({ message: removeError instanceof Error && removeError.message ? removeError.message : t('automations.errorGeneric'), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="page automations">
      <div className="page-header">
        <div className="grow">
          <div className="page-title">{t('automations.title')}</div>
          <div className="page-sub">{t('automations.subtitle')}</div>
        </div>
        {canManage ? (
          <Btn variant="primary" icon="plus" onClick={() => setFormRule({ mode: 'create', rule: null })}>
            {t('automations.newButton')}
          </Btn>
        ) : null}
      </div>

      {/* Standing safety statement. Not decoration: it is the contract the
          feature is sold on, so it stays on screen next to the running rules. */}
      <div className="alert" role="note" style={{ marginBottom: 16, alignItems: 'flex-start' }}>
        <Icon name="shield" size={16} />
        <span>
          <strong>{t('automations.trust.headline')}</strong>{' '}
          {t('automations.trust.neverDeletes')} {t('automations.trust.forwardApproval')}
        </span>
      </div>

      {/* Known from the role alone, so it is there from the first paint
          instead of popping in above the list once it loads. */}
      {!canManage ? (
        <div className="alert" role="status" style={{ marginBottom: 16 }}>
          {t('automations.viewerNotice')}
        </div>
      ) : null}

      {error ? (
        <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
          <span>{error}</span>
          <Btn size="sm" variant="secondary" icon="refresh" onClick={() => { void reload(); }} disabled={loading || list.isRefreshing}>
            {t('automations.retry')}
          </Btn>
        </div>
      ) : null}

      {/* The health banner and the list both depend on the rules, so they share
          one block that keeps the height it last had while the first copy
          loads: nothing appears late above content already on screen. */}
      <StableBlock id="automations-list" loading={loading} skeleton={<RuleListSkeleton label={t('automations.loadingLabel')} t={t} />}>
        {/* A broken automation is invisible by nature: it stops touching the
            mailbox and nothing else changes. This banner is the one place that
            says so out loud, above the fold, before the table the user would
            otherwise have to read row by row. */}
        <HealthBanner rules={rules} t={t} />

        {/* No copy and a failed load: only the error above, never the empty
            state ("no automations yet") that the data has not said. */}
        {list.data ? <div className="card">
          <div className="tbl-wrap">
            {rules.length === 0 ? (
              <div className="empty">
                <div className="ico"><Icon name="zap" size={20} /></div>
                <h3>{t('automations.empty.title')}</h3>
                <p>{t('automations.empty.body')}</p>
                {canManage ? (
                  <Btn variant="primary" icon="plus" onClick={() => setFormRule({ mode: 'create', rule: null })}>
                    {t('automations.empty.cta')}
                  </Btn>
                ) : null}
              </div>
            ) : (
              <table className="tbl">
                <RuleTableHead t={t} />
                <tbody>
                  {rules.map((rule) => (
                    <RuleRow
                      key={rule.id}
                      rule={rule}
                      t={t}
                      waiting={waitingForRule(pendingApprovals, rule.id).length}
                      coverage={coverageByRule.get(rule.id)}
                      waitingPageFull={pendingApprovals.length >= APPROVAL_LIST_LIMIT}
                      onOpenApprovals={onOpenApprovalsForRule}
                      canManage={canManage}
                      busy={busyId === rule.id}
                      onToggle={() => toggleEnabled(rule)}
                      onEdit={() => setFormRule({ mode: 'edit', rule })}
                      onDuplicate={() => setFormRule({
                        mode: 'create',
                        duplicate: true,
                        rule: duplicateRuleDraft(
                          rule,
                          t('automations.modal.duplicateName', { name: rule.name }).slice(0, MAX_NAME_LENGTH),
                          inboxes.length,
                        ),
                      })}
                      onApprovalHelp={() => setApprovalHelpOpen(true)}
                      onRuns={() => setRunsRule(rule)}
                      onDelete={() => setDeleteRule(rule)}
                    />
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div> : null}
        {canManage && !error && savedRuleId && rules.some(rule => rule.id === savedRuleId) &&
          <DashboardPhone placement="automation" />}
      </StableBlock>

      {!loading ? (
        <NoApprovalRules
          canManage={canManage}
          overview={noApproval?.overview ?? null}
          automations={rules}
          inboxes={inboxes}
          onChanged={() => Promise.all([loadNoApproval(), reload()])}
        />
      ) : null}

      {formRule ? (
        <RuleFormModal
          noApprovalOverview={noApproval?.overview ?? null}
          mode={formRule.mode}
          rule={formRule.rule}
          duplicate={Boolean(formRule.duplicate)}
          inboxes={inboxes}
          keys={keys}
          onClose={() => setFormRule(null)}
          onSaved={async (message, savedId) => {
            setFormRule(null);
            setSavedRuleId(savedId);
            toast({ message, variant: 'success' });
            await Promise.all([reload(), loadNoApproval()]);
          }}
        />
      ) : null}

      {runsRule ? <RunHistoryModal rule={runsRule} onClose={() => setRunsRule(null)} /> : null}

      {approvalHelpOpen ? <ApprovalHelpDialog onClose={() => setApprovalHelpOpen(false)} /> : null}

      {deleteRule ? (
        <DeleteDialog
          rule={deleteRule}
          submitting={busyId === deleteRule.id}
          onCancel={() => { if (!busyId) setDeleteRule(null); }}
          onConfirm={removeRule}
        />
      ) : null}
    </div>
  );
}

/* ── Health banner ──────────────────────────────────────────────────────── */

/**
 * Everything that is wrong right now, in one sentence plus the causes.
 *
 * Stopped rules lead, because a stopped rule is doing nothing at all, whereas a
 * failing one is still trying. Causes are de-duplicated: thirty-three rules on
 * one connection share one cause, and thirty-three copies of it would bury the
 * one thing the user has to do about it.
 */
function HealthBanner({ rules, t }) {
  const stopped = [];
  const failing = [];
  const causes = new Set();

  for (const rule of rules) {
    const health = automationHealth(rule);
    if (health.state === 'ok') continue;
    (health.state === 'auto_disabled' ? stopped : failing).push(rule);
    causes.add(causeText(health.errorCode, t));
  }
  if (stopped.length === 0 && failing.length === 0) return null;

  const severe = stopped.length > 0;
  return (
    <div
      className={severe ? 'alert alert-error' : 'alert'}
      role={severe ? 'alert' : 'status'}
      style={{ marginBottom: 16, alignItems: 'flex-start' }}
    >
      <Icon name={severe ? 'alert-triangle' : 'activity'} size={16} />
      <span>
        <strong>
          {severe
            ? t('automations.health.bannerStopped', { count: stopped.length })
            : t('automations.health.bannerFailing', { count: failing.length })}
        </strong>{' '}
        {severe && failing.length > 0
          ? `${t('automations.health.bannerAlsoFailing', { count: failing.length })} `
          : ''}
        {[...causes].join(' ')}{' '}
        {severe ? t('automations.health.bannerFix') : null}
      </span>
    </div>
  );
}

/* ── Row ───────────────────────────────────────────────────────────────── */

function RuleRow({ rule, t, coverage, waiting = 0, waitingPageFull = false, onOpenApprovals, canManage, busy, onToggle, onEdit, onDuplicate, onApprovalHelp, onRuns, onDelete }) {
  const locale = useLocale();
  const cadence = CADENCE_OPTIONS.find((option) => option.minutes === rule.interval_minutes);
  const lastRun = rule.last_run;
  const lastRunAt = formatTimestamp(lastRun?.started_at, locale);
  const running = Boolean(rule.running_since);
  const health = automationHealth(rule);
  const nextRunAt = rule.enabled && !running && health.state !== 'auto_disabled'
    ? formatNextRun(lastRun?.started_at, rule.interval_minutes, locale)
    : null;

  return (
    <tr>
      <td>
        <div style={{ fontWeight: 500 }}>{rule.name}</div>
        {waiting > 0 ? (
          <a
            href={`/dashboard/approvals?rule=${encodeURIComponent(rule.id)}`}
            style={{ display: 'inline-block', fontSize: 12.5, marginTop: 2, padding: '2px 0' }}
            onClick={(event) => {
              // A real link, so a new tab works. A plain click stays in the page.
              if (!onOpenApprovals || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
              event.preventDefault();
              onOpenApprovals(rule.id);
            }}
          >
            {t(waitingPageFull ? 'automations.waitingLinkMore' : 'automations.waitingLink', { count: waiting })}
          </a>
        ) : null}
        {health.state === 'auto_disabled' ? (
          <div className="sub" style={{ fontSize: 12, color: 'var(--red-700)', marginTop: 2 }}>
            {t('automations.autoDisabled')} {causeText(health.errorCode, t)}
          </div>
        ) : health.state === 'failing' ? (
          // Said BEFORE the rule switches itself off, with the count, because
          // the whole point is to be told while there is still time to fix it.
          <div className="sub" style={{ fontSize: 12, color: 'var(--amber-700)', marginTop: 2 }}>
            {t('automations.health.rowFailing', { count: health.consecutiveFailures })}{' '}
            {causeText(health.errorCode, t)}
          </div>
        ) : null}
      </td>
      <td>{inboxLabel(rule) ?? <span className="sub">{t('automations.unknownInbox')}</span>}</td>
      <td>{cadence ? t(`automations.cadence.${cadence.key}`) : `${rule.interval_minutes}`}</td>
      <td>{describeAction(rule.action, t, onApprovalHelp, coverage)}</td>
      <td>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
          <label className="switch-row" style={{ cursor: canManage && !busy ? 'pointer' : 'default' }}>
            <input
              type="checkbox"
              role="switch"
              className="switch"
              checked={Boolean(rule.enabled)}
              onChange={onToggle}
              disabled={!canManage || busy}
              aria-label={rule.enabled ? t('automations.enabledOn') : t('automations.enabledOff')}
            />
            <span style={{ fontSize: 13, fontWeight: 500, color: rule.enabled ? 'var(--fg-1)' : 'var(--fg-3)' }}>
              {rule.enabled ? t('automations.enabledOn') : t('automations.enabledOff')}
            </span>
          </label>
          {nextRunAt ? <span className="sub" style={{ fontSize: 12 }}>{t('automations.nextRun', { time: nextRunAt })}</span> : null}
        </div>
      </td>
      <td>
        {running ? (
          <Badge tone="brand">{t('automations.status.running')}</Badge>
        ) : lastRun ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
            <Badge tone={runStatusTone(lastRun)}>
              {runStatusKey(lastRun) ? t(runStatusKey(lastRun)) : lastRun.status}
            </Badge>
            {lastRunAt ? <span className="sub" style={{ fontSize: 12 }}>{lastRunAt}</span> : null}
          </div>
        ) : (
          <span className="sub">{t('automations.status.never')}</span>
        )}
      </td>
      <td className="right">
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <Btn size="sm" variant="secondary" icon="activity" onClick={onRuns}>{t('automations.rowRuns')}</Btn>
          {canManage ? <Btn size="sm" variant="secondary" onClick={onEdit} disabled={busy}>{t('automations.rowEdit')}</Btn> : null}
          {canManage ? <Btn size="sm" variant="secondary" onClick={onDuplicate} disabled={busy}>{t('automations.rowDuplicate')}</Btn> : null}
          {canManage ? <Btn size="sm" variant="danger" icon="trash" onClick={onDelete} disabled={busy} aria-label={t('automations.rowDelete')}>{t('automations.rowDelete')}</Btn> : null}
        </div>
      </td>
    </tr>
  );
}

function describeAction(action, t, onApprovalHelp, coverage) {
  if (!action || typeof action !== 'object') return <span className="sub">{t('automations.actionType.unknown')}</span>;
  if (action.type === 'move') return t('automations.actionSummary.move', { folder: action.folder ?? '' });
  if (action.type === 'label') return t('automations.actionSummary.label', { label: action.label ?? '' });
  if (action.type === 'mark_read') return t('automations.actionSummary.markRead');
  if (action.type === 'forward') {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        {/* break-word, not anywhere: the column grows to fit one address whole. */}
        <span style={{ overflowWrap: 'break-word' }}>
          {t('automations.actionSummary.forward', { address: Array.isArray(action.to) ? action.to.join(', ') : '' })}
        </span>
        {coverage?.runs_without_approval ? (
          <RunsWithoutApprovalBadge />
        ) : (
          <button
            type="button"
            className="badge b-amber"
            onClick={onApprovalHelp}
            style={{ border: 0, cursor: 'pointer', textDecoration: 'underline', font: 'inherit', fontSize: 12 }}
          >
            {t('automations.approvalBadge')}
          </button>
        )}
        {!coverage?.runs_without_approval && coverage?.reason && t.has(`automations.noApproval.reason.${coverage.reason}`) ? (
          <span className="sub" style={{ fontSize: 12, flexBasis: '100%' }}>{t(`automations.noApproval.reason.${coverage.reason}`)}</span>
        ) : null}
      </span>
    );
  }
  if (action.type === 'draft_reply') return t('automations.actionSummary.draftReply');
  return <span className="sub">{t('automations.actionType.unknown')}</span>;
}

/* ── Skeleton ──────────────────────────────────────────────────────────── */

function RuleTableHead({ t }) {
  return (
    <thead>
      <tr>
        <th>{t('automations.table.name')}</th>
        <th>{t('automations.table.inbox')}</th>
        <th>{t('automations.table.cadence')}</th>
        <th>{t('automations.table.action')}</th>
        <th>{t('automations.table.enabled')}</th>
        <th>{t('automations.table.lastRun')}</th>
        <th className="right">{t('automations.table.actionsCol')}</th>
      </tr>
    </thead>
  );
}

/**
 * The rules list while its first copy loads: the real card, table and head
 * with shimmer bars in two body rows (cells use the table's own padding and
 * the buttons' height, so a row is as tall as a one-line rule). Later visits reserve the height the list
 * last had through StableBlock, whatever it held.
 */
function RuleListSkeleton({ label, t }) {
  return (
    <div className="card" role="status" aria-label={label}>
      <div className="tbl-wrap">
        <table className="tbl" aria-hidden="true">
          <RuleTableHead t={t} />
          <tbody>
            {[0, 1].map((row) => (
              <tr key={row}>
                <td><span className="sk" style={{ width: row ? '54%' : '68%', height: 14 }} /></td>
                <td><span className="sk" style={{ width: '70%', height: 14 }} /></td>
                <td><span className="sk" style={{ width: '54%', height: 14 }} /></td>
                <td><span className="sk" style={{ width: row ? '58%' : '72%', height: 14 }} /></td>
                <td><span className="sk sk-pill" style={{ width: 52, height: 18 }} /></td>
                <td><span className="sk sk-pill" style={{ width: 64, height: 20 }} /></td>
                {/* The row's buttons are 28px tall: so is this bar, so the row is too. */}
                <td className="right"><span className="sk" style={{ width: 72, height: 28, marginLeft: 'auto', borderRadius: 8 }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The run-history modals' loading bars. */
function RuleTableSkeleton({ label }) {
  return (
    <div role="status" aria-label={label} style={{ padding: '14px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      {[0, 1, 2].map((row) => (
        <div key={row} aria-hidden="true" style={{ display: 'grid', gridTemplateColumns: '1.4fr 1.2fr 0.8fr 1.2fr 0.7fr 1fr', gap: 16, alignItems: 'center' }}>
          <span className="sk" style={{ width: row === 1 ? '78%' : '62%', height: 14 }} />
          <span className="sk" style={{ width: '70%', height: 14 }} />
          <span className="sk" style={{ width: '54%', height: 14 }} />
          <span className="sk" style={{ width: row === 2 ? '84%' : '66%', height: 14 }} />
          <span className="sk sk-pill" style={{ width: 58, height: 20 }} />
          <span className="sk sk-pill" style={{ width: 92, height: 20 }} />
        </div>
      ))}
    </div>
  );
}

/* ── Create / edit modal ───────────────────────────────────────────────── */

function initialFormState(rule) {
  // `hiddenFilter` and `hiddenAction` are what the inputs below cannot represent.
  // They travel with the form so saving can never delete them. See rule-form.ts.
  const filter = (rule?.filter && typeof rule.filter === 'object') ? rule.filter : {};
  const action = (rule?.action && typeof rule.action === 'object') ? rule.action : { type: 'move' };
  return {
    name: rule?.name ?? '',
    inboxId: rule?.inbox_id ?? '',
    apiKeyId: rule?.api_key_id ?? '',
    intervalMinutes: rule?.interval_minutes ?? 60,
    maxMessages: rule?.max_messages_per_run ?? 25,
    from: filter.from ?? '',
    to: filter.to ?? '',
    subject: filter.subject ?? '',
    body: filter.body ?? '',
    unread: filter.unread === true,
    has_attachment: filter.has_attachment === true,
    flagged: filter.flagged === true,
    hiddenFilter: hiddenFilterFields(filter),
    hiddenAction: hiddenActionFields(action),
    hiddenActionType: action.type ?? null,
    actionType: ACTION_TYPES.includes(action.type) ? action.type : 'move',
    folder: action.folder ?? '',
    label: action.label ?? '',
    forwardTo: Array.isArray(action.to) ? action.to.join(', ') : '',
    forwardNote: action.note ?? '',
    template: action.template ?? '',
    includePastMail: rule?.include_past_mail === true,
  };
}

function RuleFormModal({ mode, rule, duplicate, inboxes, keys, noApprovalOverview, onClose, onSaved }) {
  const t = useTranslations('dashboard');
  const locale = useLocale();
  const [form, setForm] = useState(() => initialFormState(rule));
  const [submitting, setSubmitting] = useState(false);
  useEscapeKey(() => { if (!submitting) onClose(); });
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState('');

  const set = (field, value) => setForm((current) => ({ ...current, [field]: value }));

  // Only keys that may actually be used with the chosen inbox. A key with an
  // explicit inbox allowlist is rejected server-side for any inbox outside it,
  // so offering it here would only produce a confusing save failure.
  const usableKeys = useMemo(() => keys.filter((key) => {
    if (!form.inboxId) return true;
    const bound = key.inboxIds;
    return !Array.isArray(bound) || bound.includes(form.inboxId);
  }), [keys, form.inboxId]);

  // A rule can run as a key the list does not offer here. Editing must keep it,
  // and only it: any other value the list cannot show is no selection at all,
  // since the browser would display the first option while the form held the old id.
  const ownKeyId = mode === 'edit' && rule?.api_key_id && !keys.some((key) => key.id === rule.api_key_id) ? rule.api_key_id : null;
  const apiKeyId = form.apiKeyId === ownKeyId || usableKeys.some((key) => key.id === form.apiKeyId) ? form.apiKeyId : '';

  const filter = buildRuleFilter(form);
  const noApprovalCoverage = form.actionType === 'forward'
    ? formCoverage({
        overview: noApprovalOverview,
        ruleId: mode === 'edit' ? rule?.id ?? null : null,
        inboxId: form.inboxId,
        to: parseRecipients(form.forwardTo),
        changed: mode !== 'edit'
          || canonicalJson(filter) !== canonicalJson(rule?.filter ?? {})
          || canonicalJson(buildRuleAction(form)) !== canonicalJson(rule?.action ?? {})
          || form.inboxId !== rule?.inbox_id
          || form.apiKeyId !== rule?.api_key_id,
      })
    : 'waits';
  const hasFilter = Object.keys(filter).length > 0;
  const canPreview = Boolean(form.inboxId && apiKeyId && hasFilter) && !previewing && !submitting;

  // The same check /api/automations makes when saving, said while the key is still
  // being chosen, because a rule on a key that cannot run its action fails every run.
  const selectedKey = keys.find((key) => key.id === apiKeyId) ?? null;
  const keyLacksScope = selectedKey !== null && missingActionScopes(form.actionType, selectedKey.scopes).length > 0;
  const keyProblem = keyLacksScope
    ? (form.actionType === 'forward' ? t('automations.modal.keyCannotSend') : t('automations.modal.keyMissingScope'))
    : '';

  // Criteria the chosen mailbox's provider has no predicate for. Computed from
  // the SAME function the edge function's write path refuses on, so this form
  // cannot hold a second opinion about it (F-04, 2026-09-20: `has_attachment`
  // on generic IMAP was dropped in silence, and a rule carrying it moved or
  // forwarded every message matching the rest of the filter, unattended, every
  // fifteen minutes). Shown as an ordinary form error and blocks Save, rather
  // than letting the request go and rendering the API's refusal afterwards.
  //
  // `inbox.provider` here is the BRANDED value the dashboard shows ('yahoo',
  // 'icloud', 'fastmail'…, and 'imap' for the generic connector), not the raw
  // `inboxes.provider` column. That is safe: searchDialectFor maps anything
  // that is not gmail or outlook to the IMAP dialect, which is what every one
  // of those brands is.
  const selectedInbox = useMemo(
    () => inboxes.find((inbox) => inbox.id === form.inboxId) ?? null,
    [inboxes, form.inboxId],
  );
  // Not memoised: `filter` is rebuilt on every render anyway, and this is a
  // handful of property reads over an object with at most eleven keys.
  const unrunnableFields = unrunnableFilterFields(filter, selectedInbox?.provider ?? null);
  const filterUnsupported = unrunnableFields.length > 0;
  const filterUnsupportedMessage = filterUnsupported
    ? t('automations.modal.filterUnsupported', {
      provider: t(SEARCH_DIALECT_LABEL_KEY[searchDialectFor(selectedInbox?.provider ?? 'imap')]),
      fields: joinFieldLabels(unrunnableFields, t, locale),
    })
    : '';

  const runPreview = async () => {
    if (!canPreview) return;
    setPreviewing(true);
    setPreviewError('');
    try {
      const response = await fetch('/api/automations/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inbox_id: form.inboxId,
          api_key_id: apiKeyId,
          filter,
          include_past_mail: form.includePastMail,
          ...(mode === 'edit' && rule?.id ? { automation_id: rule.id } : {}),
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        // Always one of our own sentences, never whatever the server said.
        const messageKey = PREVIEW_ERROR_MESSAGE_KEYS[payload.code] ?? 'previewFailed';
        throw new Error(t(`automations.modal.${messageKey}`));
      }
      setPreview(payload);
    } catch (error_) {
      setPreview(null);
      setPreviewError(error_ instanceof Error && error_.message ? error_.message : t('automations.modal.previewFailed'));
    } finally {
      setPreviewing(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    // The Save button is disabled in this state, so this is the keyboard and
    // autofill path rather than the ordinary one. It refuses locally instead of
    // posting: /api/automations would refuse too, but a rule that cannot run is
    // worth saying before the round trip, in the user's own language.
    if (filterUnsupported) {
      setError(filterUnsupportedMessage);
      return;
    }
    // Already said next to the key, and it clears as soon as the key is changed.
    if (keyLacksScope) return;
    setSubmitting(true);
    setError('');
    try {
      const fullBody = {
        name: form.name,
        inbox_id: form.inboxId,
        api_key_id: apiKeyId,
        interval_minutes: Number(form.intervalMinutes),
        max_messages_per_run: Number(form.maxMessages),
        filter,
        action: buildRuleAction(form),
        // Off is the default for a new rule, and a rule read without the column counts as off.
        ...(mode === 'create' && !form.includePastMail ? {} : { include_past_mail: form.includePastMail }),
      };
      // An edit sends what changed and nothing else, so a rename cannot rewrite the
      // filter or the action, and cannot re-check a key it did not touch.
      const payloadBody = mode === 'create' ? fullBody : editPatch({ ...rule, include_past_mail: rule.include_past_mail === true }, fullBody);
      if (Object.keys(payloadBody).length === 0) {
        await onSaved(t('automations.toastUpdated'));
        return;
      }
      const response = await fetch(mode === 'create' ? '/api/automations' : `/api/automations/${rule.id}`, {
        method: mode === 'create' ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadBody),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.code === KEY_MISSING_SCOPE_CODE
          ? t('automations.health.causeScopeDenied')
          : (payload.error || t('automations.errorGeneric')));
      }
      await onSaved(mode === 'create' ? t('automations.toastCreated') : t('automations.toastUpdated'), payload.automation?.id);
    } catch (submitError) {
      setError(submitError instanceof Error && submitError.message ? submitError.message : t('automations.errorGeneric'));
      setSubmitting(false);
    }
  };

  return (
    <div className="scrim" onClick={() => !submitting && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="automation-form-title" onClick={(event) => event.stopPropagation()} style={{ width: 620 }}>
        <div className="modal-h">
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <h2 id="automation-form-title" style={{ margin: 0 }}>
                {duplicate
                  ? t('automations.modal.duplicateTitle')
                  : mode === 'create' ? t('automations.modal.createTitle') : t('automations.modal.editTitle')}
              </h2>
              <div className="sub" style={{ marginTop: 4 }}>
                {duplicate
                  ? t('automations.modal.duplicateSub')
                  : mode === 'create' ? t('automations.modal.createSub') : t('automations.modal.editSub')}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              aria-label={t('automations.modal.close')}
              style={{ background: 'transparent', border: 0, color: 'var(--fg-3)', cursor: submitting ? 'not-allowed' : 'pointer', padding: 4, flexShrink: 0, lineHeight: 1 }}
            >
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>

        <form onSubmit={submit}>
          <div className="modal-body">
            <div className="field">
              <label htmlFor="automation-name">{t('automations.modal.nameLabel')}</label>
              <input
                id="automation-name"
                className="input"
                type="text"
                maxLength={80}
                value={form.name}
                placeholder={t('automations.modal.namePlaceholder')}
                onChange={(event) => set('name', event.target.value)}
                disabled={submitting}
                autoFocus
              />
            </div>

            <div className="field">
              <label htmlFor="automation-inbox">{t('automations.modal.inboxLabel')}</label>
              <select
                id="automation-inbox"
                className="input"
                value={form.inboxId}
                onChange={(event) => set('inboxId', event.target.value)}
                disabled={submitting}
              >
                <option value="">{t('automations.modal.inboxPlaceholder')}</option>
                {inboxes.map((inbox) => (
                  <option key={inbox.id} value={inbox.id}>{inbox.address || inbox.label}</option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="automation-key">{t('automations.modal.keyLabel')}</label>
              <select
                id="automation-key"
                className="input"
                value={apiKeyId}
                onChange={(event) => set('apiKeyId', event.target.value)}
                disabled={submitting}
              >
                <option value="">{t('automations.modal.keyPlaceholder')}</option>
                {ownKeyId ? <option value={ownKeyId}>{t('automations.modal.keyCurrent')}</option> : null}
                {usableKeys.map((key) => (
                  <option key={key.id} value={key.id}>{key.name}</option>
                ))}
              </select>
              <div className="sub" style={{ fontSize: 12 }}>{t('automations.modal.keyHelp')}</div>
              {keyProblem ? <div className="alert alert-error" role="alert"><span>{keyProblem}</span></div> : null}
            </div>

            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <div className="field" style={{ flex: '1 1 200px', minWidth: 0 }}>
                <label htmlFor="automation-cadence">{t('automations.modal.cadenceLabel')}</label>
                <select
                  id="automation-cadence"
                  className="input"
                  value={form.intervalMinutes}
                  onChange={(event) => set('intervalMinutes', Number(event.target.value))}
                  disabled={submitting}
                >
                  {CADENCE_OPTIONS.map((option) => (
                    <option key={option.minutes} value={option.minutes}>{t(`automations.cadence.${option.key}`)}</option>
                  ))}
                </select>
              </div>
              <div className="field" style={{ flex: '1 1 160px', minWidth: 0 }}>
                <label htmlFor="automation-max">{t('automations.modal.maxLabel')}</label>
                <input
                  id="automation-max"
                  className="input"
                  type="number"
                  min={1}
                  max={200}
                  value={form.maxMessages}
                  onChange={(event) => set('maxMessages', event.target.value)}
                  disabled={submitting}
                />
                <div className="sub" style={{ fontSize: 12 }}>{t('automations.modal.maxHelp')}</div>
              </div>
            </div>

            <fieldset style={{ border: '1px solid var(--border-1)', borderRadius: 10, padding: '12px 14px', margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <legend style={{ fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 500, padding: '0 6px' }}>
                {t('automations.modal.filterLegend')}
              </legend>
              <div className="sub" style={{ fontSize: 12 }}>{t('automations.modal.filterHelp')}</div>
              {TEXT_FILTERS.map(({ field, labelKey }) => (
                <div className="field" key={field}>
                  <label htmlFor={`automation-filter-${field}`}>{t(labelKey)}</label>
                  <input
                    id={`automation-filter-${field}`}
                    className="input"
                    type="text"
                    maxLength={500}
                    value={form[field]}
                    onChange={(event) => set(field, event.target.value)}
                    disabled={submitting}
                  />
                </div>
              ))}
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                {BOOLEAN_FILTERS.map(({ field, labelKey }) => (
                  <label key={field} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontFamily: 'var(--font-sans)', fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={form[field]}
                      onChange={(event) => set(field, event.target.checked)}
                      disabled={submitting}
                      style={{ accentColor: 'var(--brand)' }}
                    />
                    {t(labelKey)}
                  </label>
                ))}
              </div>
              <HiddenFilterList
                fields={form.hiddenFilter}
                disabled={submitting}
                onRemove={(field) => setForm((current) => {
                  const hiddenFilter = { ...current.hiddenFilter };
                  delete hiddenFilter[field];
                  return { ...current, hiddenFilter };
                })}
              />
              {/* An ordinary field-level validation error, inside the fieldset
                  whose conditions caused it, so the fix is next to the message. */}
              {filterUnsupported ? (
                <div className="alert alert-error" role="alert">
                  <span>{filterUnsupportedMessage}</span>
                </div>
              ) : null}
            </fieldset>

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontFamily: 'var(--font-sans)', fontSize: 13 }}>
              <input
                type="checkbox"
                checked={form.includePastMail}
                onChange={(event) => set('includePastMail', event.target.checked)}
                disabled={submitting}
                style={{ accentColor: 'var(--brand)', marginTop: 2 }}
              />
              <span>
                {t('automations.modal.includePastMail')}
                <span className="sub" style={{ display: 'block', fontSize: 12 }}>{t('automations.modal.includePastMailHelp')}</span>
              </span>
            </label>

            {/* Preview. Placed between the filter and the action on purpose: it
                answers "what does this match" while the filter is still the
                thing on screen, before the user decides what to do to it. */}
            <div style={{ border: '1px solid var(--border-1)', borderRadius: 10, padding: '12px 14px', background: 'var(--ink-25)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                  <div style={{ fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 500 }}>{t('automations.modal.previewTitle')}</div>
                  <div className="sub" style={{ fontSize: 12 }}>{t('automations.modal.previewHelp')}</div>
                </div>
                <Btn variant="primary" icon="eye" onClick={runPreview} disabled={!canPreview}>
                  {previewing ? t('automations.modal.previewing') : t('automations.modal.preview')}
                </Btn>
              </div>

              {previewError ? (
                <div className="alert alert-error" role="alert"><span>{previewError}</span></div>
              ) : null}

              {/* What the mailbox could NOT apply, straight from the search that
                  just ran. Without it a preview reports the wider match set as
                  though the filter had been honoured (F-04, 2026-09-20), which
                  is the opposite of what a dry run is for. */}
              {preview?.notes?.length ? (
                <div className="alert" role="status">
                  <span>{preview.notes.join(' ')}</span>
                </div>
              ) : null}

              {preview ? (
                preview.messages.length === 0 ? (
                  preview.incomplete ? null : <div className="sub" style={{ fontSize: 13 }}>{t('automations.modal.previewEmpty')}</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ fontFamily: 'var(--font-sans)', fontSize: 13 }}>
                      {t('automations.modal.previewCount', { count: preview.matched })}
                    </div>
                    {preview.messages.some((message) => message.past_mail) ? (
                      <div className="alert" role="note" data-testid="automation-preview-past">
                        <span>{t('automations.modal.previewPastNote', { count: preview.messages.filter((message) => message.past_mail).length })}</span>
                      </div>
                    ) : null}
                    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {preview.messages.map((message, index) => (
                        <li key={message.id ?? index} style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-1)', borderRadius: 8, padding: '8px 10px' }}>
                          <div style={{ fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--fg-1)', overflowWrap: 'anywhere' }}>
                            {message.subject || t('automations.modal.previewNoSubject')}
                            {message.past_mail ? <> <Badge tone="neutral">{t('automations.modal.previewPastBadge')}</Badge></> : null}
                          </div>
                          <div className="sub" style={{ fontSize: 12, overflowWrap: 'anywhere' }}>
                            {message.from || t('automations.modal.previewUnknownSender')}
                            {formatTimestamp(message.date, locale) ? ` · ${formatTimestamp(message.date, locale)}` : ''}
                          </div>
                        </li>
                      ))}
                    </ul>
                    {preview.truncated ? (
                      <div className="sub" style={{ fontSize: 12 }}>{t('automations.modal.previewMore', { count: preview.limit })}</div>
                    ) : null}
                  </div>
                )
              ) : null}
            </div>

            <fieldset style={{ border: '1px solid var(--border-1)', borderRadius: 10, padding: '12px 14px', margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <legend style={{ fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 500, padding: '0 6px' }}>
                {t('automations.modal.actionLegend')}
              </legend>
              <div className="field">
                <label htmlFor="automation-action">{t('automations.modal.actionLabel')}</label>
                <select
                  id="automation-action"
                  className="input"
                  value={form.actionType}
                  onChange={(event) => set('actionType', event.target.value)}
                  disabled={submitting}
                >
                  {ACTION_TYPES.map((type) => (
                    <option key={type} value={type}>{t(ACTION_LABEL_KEY[type])}</option>
                  ))}
                </select>
              </div>

              {form.actionType === 'move' ? (
                <div className="field">
                  <label htmlFor="automation-folder">{t('automations.modal.folderLabel')}</label>
                  <input id="automation-folder" className="input" type="text" maxLength={200} value={form.folder} placeholder={t('automations.modal.folderPlaceholder')} onChange={(event) => set('folder', event.target.value)} disabled={submitting} />
                </div>
              ) : null}

              {form.actionType === 'label' ? (
                <div className="field">
                  <label htmlFor="automation-label">{t('automations.modal.labelLabel')}</label>
                  <input id="automation-label" className="input" type="text" maxLength={200} value={form.label} placeholder={t('automations.modal.labelPlaceholder')} onChange={(event) => set('label', event.target.value)} disabled={submitting} />
                  <div className="sub" style={{ fontSize: 12 }}>{t('automations.modal.labelHelp')}</div>
                </div>
              ) : null}

              {form.actionType === 'mark_read' ? (
                <div className="sub" style={{ fontSize: 12.5 }}>{t('automations.modal.markReadNote')}</div>
              ) : null}

              {form.actionType === 'forward' ? (
                <>
                  <div className="field">
                    <label htmlFor="automation-forward-to">{t('automations.modal.forwardToLabel')}</label>
                    <input id="automation-forward-to" className="input" type="text" value={form.forwardTo} placeholder={t('automations.modal.forwardToPlaceholder')} onChange={(event) => set('forwardTo', event.target.value)} disabled={submitting} />
                    <div className="sub" style={{ fontSize: 12 }}>{t('automations.modal.forwardToHelp')}</div>
                  </div>
                  <div className="field">
                    <label htmlFor="automation-forward-note">{t('automations.modal.forwardNoteLabel')}</label>
                    <input id="automation-forward-note" className="input" type="text" maxLength={500} value={form.forwardNote} placeholder={t('automations.modal.forwardNotePlaceholder')} onChange={(event) => set('forwardNote', event.target.value)} disabled={submitting} />
                  </div>
                  <div className="alert" role="note"><span>{t(noApprovalCoverage === 'covered' ? 'automations.noApproval.formCovered' : noApprovalCoverage === 'voids_on_save' ? 'automations.noApproval.formVoids' : 'automations.modal.forwardApprovalNote')}</span></div>
                </>
              ) : null}

              {form.actionType === 'draft_reply' ? (
                <div className="field">
                  <label htmlFor="automation-template">{t('automations.modal.templateLabel')}</label>
                  <textarea
                    id="automation-template"
                    className="input"
                    rows={5}
                    maxLength={5000}
                    value={form.template}
                    placeholder={t('automations.modal.templatePlaceholder')}
                    onChange={(event) => set('template', event.target.value)}
                    disabled={submitting}
                    style={{ height: 'auto', padding: '10px 12px', lineHeight: 1.5, resize: 'vertical' }}
                  />
                  <div className="sub" style={{ fontSize: 12 }}>{t('automations.modal.templateHelp')}</div>
                </div>
              ) : null}
            </fieldset>

            <RuleSentence form={form} filter={filter} noApprovalCoverage={noApprovalCoverage} mailbox={selectedInbox?.address || selectedInbox?.label || null} />

            {mode === 'create' ? (
              <div className="sub" style={{ fontSize: 12.5 }}>{t('automations.modal.createdNote')}</div>
            ) : null}

            {error ? <div className="alert alert-error" role="alert"><span>{error}</span></div> : null}
          </div>

          <div className="modal-foot">
            <Btn variant="ghost" onClick={onClose} disabled={submitting}>{t('automations.modal.cancel')}</Btn>
            <Btn variant="primary" type="submit" disabled={submitting || filterUnsupported || keyLacksScope}>
              {submitting
                ? (mode === 'create' ? t('automations.modal.creating') : t('automations.modal.saving'))
                : (mode === 'create' ? t('automations.modal.create') : t('automations.modal.save'))}
            </Btn>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * The conditions this form has no input for, shown rather than kept secretly: a
 * person saving a rule should see everything it will match on.
 */
function HiddenFilterList({ fields, disabled, onRemove }) {
  const t = useTranslations('dashboard');
  const conditions = filterConditions(fields);
  if (conditions.length === 0) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div className="sub" style={{ fontSize: 12 }}>{t('automations.modal.hiddenFilterHelp')}</div>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
        {conditions.map(({ field, value }) => {
          const label = FILTER_FIELD_LABEL_KEY[field] ? t(FILTER_FIELD_LABEL_KEY[field]) : field;
          return (
            <li key={field} style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: 'var(--font-sans)', fontSize: 13 }}>
              <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                {label}: {value === false ? t('automations.modal.hiddenFilterNo') : String(value)}
              </span>
              <Btn size="sm" variant="ghost" onClick={() => onRemove(field)} disabled={disabled} aria-label={t('automations.modal.hiddenFilterRemoveLabel', { label })}>
                {t('automations.modal.hiddenFilterRemove')}
              </Btn>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** One condition of a filter, as a phrase that follows "mail". */
function conditionPhrase({ field, value }, t) {
  if (value === true || value === false) {
    const key = { unread: 'unread', has_attachment: 'hasAttachment', flagged: 'flagged' }[field];
    if (!key) return null;
    return t(`automations.sentence.cond.${value ? key : `${key}No`}`);
  }
  if (!['from', 'to', 'cc', 'subject', 'body', 'text', 'since', 'before'].includes(field)) return `${field}: ${value}`;
  return t(`automations.sentence.cond.${field}`, { value });
}

/**
 * What this rule will do, in one plain paragraph, from the values on screen. Nothing
 * here is stored: it is built from the same filter and action that Save sends.
 */
function RuleSentence({ form, filter, mailbox, noApprovalCoverage = 'waits' }) {
  const t = useTranslations('dashboard');
  const locale = useLocale();
  const phrases = filterConditions(filter).map((condition) => conditionPhrase(condition, t)).filter(Boolean);
  const cadence = CADENCE_OPTIONS.find((option) => option.minutes === Number(form.intervalMinutes));
  const action = buildRuleAction(form);

  let outcome = null;
  if (form.actionType === 'forward' && parseRecipients(form.forwardTo).length > 0) {
    outcome = t(
      noApprovalCoverage === 'covered' ? 'automations.sentence.forwardNoApproval' : 'automations.sentence.forward',
      { address: action.to.join(', ') },
    );
  } else if (form.actionType === 'move' && action.folder) {
    outcome = t('automations.sentence.move', { folder: action.folder });
  } else if (form.actionType === 'label' && action.label) {
    outcome = t('automations.sentence.label', { label: action.label });
  } else if (form.actionType === 'mark_read') {
    outcome = t('automations.sentence.markRead');
  } else if (form.actionType === 'draft_reply' && action.template) {
    outcome = t('automations.sentence.draftReply');
  }
  if (!mailbox || phrases.length === 0 || !cadence || !outcome) return null;

  return (
    <div className="alert" role="note" data-testid="automation-rule-sentence" style={{ alignItems: 'flex-start' }}>
      <Icon name="zap" size={16} />
      <span style={{ overflowWrap: 'anywhere' }}>
        <strong>{t('automations.sentence.title')}</strong>{' '}
        {t('automations.sentence.search', {
          cadence: t(`automations.cadence.${cadence.key}`),
          mailbox,
          conditions: joinList(phrases, locale),
        })}{' '}
        {outcome}{' '}
        {form.includePastMail
          ? t('automations.sentence.pastIncluded', { max: Number(form.maxMessages) || 0 })
          : t('automations.sentence.pastExcluded')}
      </span>
    </div>
  );
}

/** What "Needs approval" means, step by step, with the way to the place it happens. */
function ApprovalHelpDialog({ onClose }) {
  const t = useTranslations('dashboard');
  useEscapeKey(onClose);
  return (
    <div className="scrim" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="automation-approval-help-title" onClick={(event) => event.stopPropagation()} style={{ width: 460 }}>
        <div className="modal-h">
          <h2 id="automation-approval-help-title" style={{ margin: 0 }}>{t('automations.approvalHelp.title')}</h2>
        </div>
        <div className="modal-body">
          <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8, fontFamily: 'var(--font-sans)', fontSize: 13.5 }}>
            <li>{t('automations.approvalHelp.step1')}</li>
            <li>{t('automations.approvalHelp.step2')}</li>
            <li>{t('automations.approvalHelp.step3')}</li>
          </ol>
        </div>
        <div className="modal-foot">
          <Btn variant="ghost" onClick={onClose}>{t('automations.approvalHelp.close')}</Btn>
          <Link className="btn btn-primary" href="/dashboard/approvals">{t('automations.approvalHelp.open')}</Link>
        </div>
      </div>
    </div>
  );
}

/* ── Run history modal ─────────────────────────────────────────────────── */

function RunHistoryModal({ rule, onClose }) {
  const t = useTranslations('dashboard');
  const locale = useLocale();
  useEscapeKey(onClose);
  const [runs, setRuns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [nextBefore, setNextBefore] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [openRun, setOpenRun] = useState(null);

  const loadRuns = useCallback(async (before) => {
    try {
      const url = before
        ? `/api/automations/${rule.id}/runs?before=${encodeURIComponent(before)}`
        : `/api/automations/${rule.id}/runs`;
      const response = await fetch(url, { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || t('automations.runs.errorLoad'));
      setRuns((current) => (before ? [...current, ...(payload.runs ?? [])] : (payload.runs ?? [])));
      setNextBefore(payload.has_more ? payload.next_before : null);
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error && loadError.message ? loadError.message : t('automations.runs.errorLoad'));
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [rule.id, t]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadRuns(null); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadRuns]);

  // Poll while a run is in flight, so a manual or scheduled run resolves in
  // front of the person watching it. Only the first page is refreshed: a run
  // that has already scrolled out of view is finished by definition.
  const anyRunning = runs.some((run) => run.status === 'running');
  useEffect(() => {
    if (!anyRunning) return undefined;
    const id = window.setInterval(() => { void loadRuns(null); }, 5000);
    return () => window.clearInterval(id);
  }, [anyRunning, loadRuns]);

  return (
    <div className="scrim" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="automation-runs-title" onClick={(event) => event.stopPropagation()} style={{ width: 760 }}>
        <div className="modal-h">
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <h2 id="automation-runs-title" style={{ margin: 0 }}>{t('automations.runs.title')}</h2>
              <div className="sub" style={{ marginTop: 4 }}>{t('automations.runs.subtitle', { name: rule.name })}</div>
            </div>
            <button type="button" onClick={onClose} aria-label={t('automations.runs.close')} style={{ background: 'transparent', border: 0, color: 'var(--fg-3)', cursor: 'pointer', padding: 4, flexShrink: 0, lineHeight: 1 }}>
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          {error ? (
            <div className="alert alert-error" role="alert">
              <span>{error}</span>
              <Btn size="sm" variant="secondary" icon="refresh" onClick={() => { setLoading(true); void loadRuns(null); }}>{t('automations.retry')}</Btn>
            </div>
          ) : null}

          {loading ? (
            <RuleTableSkeleton label={t('automations.runs.loadingLabel')} />
          ) : openRun ? (
            <RunItems rule={rule} run={openRun} onBack={() => setOpenRun(null)} />
          ) : runs.length === 0 ? (
            <div className="empty">
              <div className="ico"><Icon name="activity" size={20} /></div>
              <h3>{t('automations.runs.empty')}</h3>
              <p>{t('automations.runs.emptyBody')}</p>
            </div>
          ) : (
            <>
              <div className="tbl-wrap">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>{t('automations.runs.colStarted')}</th>
                      <th>{t('automations.runs.colStatus')}</th>
                      <th>{t('automations.runs.colTrigger')}</th>
                      <th>{t('automations.runs.colResult')}</th>
                      <th className="right" />
                    </tr>
                  </thead>
                  <tbody>
                    {runs.map((run) => (
                      <tr key={run.id}>
                        <td>{formatTimestamp(run.started_at, locale) ?? t('automations.unknownTime')}</td>
                        <td>
                          <Badge tone={runStatusTone(run)}>
                            {runStatusKey(run) ? t(runStatusKey(run)) : run.status}
                          </Badge>
                        </td>
                        <td>{run.trigger === 'manual' ? t('automations.runs.triggerManual') : t('automations.runs.triggerSchedule')}</td>
                        <td>
                          <div>{t('automations.runs.resultSummary', { matched: run.matched ?? 0, succeeded: run.succeeded ?? 0, queued: run.queued ?? 0, failed: run.failed ?? 0, skipped: run.skipped ?? 0 })}</div>
                          {run.forwards ? <div className="sub" style={{ fontSize: 12 }}>{t('automations.runs.forwardSummary', run.forwards)}</div> : null}
                          {run.error_detail ? <div className="sub" style={{ fontSize: 12, overflowWrap: 'anywhere' }}>{run.error_detail}</div> : null}
                        </td>
                        <td className="right">
                          <Btn size="sm" variant="secondary" onClick={() => setOpenRun(run)}>{t('automations.runs.viewItems')}</Btn>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {nextBefore ? (
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
                  <Btn variant="secondary" disabled={loadingMore} onClick={() => { setLoadingMore(true); void loadRuns(nextBefore); }}>
                    {loadingMore ? t('automations.runs.loading') : t('automations.runs.loadMore')}
                  </Btn>
                </div>
              ) : null}
            </>
          )}
        </div>

        <div className="modal-foot">
          <Btn variant="secondary" onClick={onClose}>{t('automations.runs.close')}</Btn>
        </div>
      </div>
    </div>
  );
}

/** Per-message detail for one run: what actually happened to each email. */
function RunItems({ rule, run, onBack }) {
  const t = useTranslations('dashboard');
  const locale = useLocale();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/automations/${rule.id}/runs?run_id=${encodeURIComponent(run.id)}`, { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || t('automations.runs.errorLoad'));
      setItems(Array.isArray(payload.items) ? payload.items : []);
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error && loadError.message ? loadError.message : t('automations.runs.errorLoad'));
    } finally {
      setLoading(false);
    }
  }, [rule.id, run.id, t]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  // A run still in flight keeps producing items. Poll until it stops.
  useEffect(() => {
    if (run.status !== 'running') return undefined;
    const id = window.setInterval(() => { void load(); }, 5000);
    return () => window.clearInterval(id);
  }, [run.status, load]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Btn size="sm" variant="secondary" onClick={onBack}>{t('automations.runs.itemsBack')}</Btn>
        <div style={{ fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--fg-2)' }}>
          {t('automations.runs.itemsTitle', { started: formatTimestamp(run.started_at, locale) ?? '' })}
        </div>
      </div>

      {error ? (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <Btn size="sm" variant="secondary" icon="refresh" onClick={() => { setLoading(true); void load(); }}>{t('automations.retry')}</Btn>
        </div>
      ) : null}

      {loading ? (
        <RuleTableSkeleton label={t('automations.runs.loadingLabel')} />
      ) : items.length === 0 ? (
        <div className="empty">
          <div className="ico"><Icon name="mail" size={20} /></div>
          <h3>{t('automations.runs.itemsEmpty')}</h3>
          <p>{t('automations.runs.itemsEmptyBody')}</p>
        </div>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>{t('automations.runs.colSubject')}</th>
                <th>{t('automations.runs.colSender')}</th>
                <th>{t('automations.runs.colOutcome')}</th>
                <th>{t('automations.runs.colDetail')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td style={{ overflowWrap: 'anywhere' }}>{item.subject_redacted || <span className="sub">{t('automations.runs.noSubject')}</span>}</td>
                  <td style={{ overflowWrap: 'anywhere' }}>{item.sender_redacted || <span className="sub">{t('automations.runs.unknownSender')}</span>}</td>
                  <td>
                    {item.outcome === 'queued_for_approval' && item.forward_state ? (
                      <Badge tone={FORWARD_STATE_TONE[item.forward_state] ?? 'neutral'}>
                        {t(`automations.runs.forwardState.${item.forward_state}`)}
                      </Badge>
                    ) : (
                      <Badge tone={OUTCOME_TONE[item.outcome] ?? 'neutral'}>
                        {OUTCOME_KEY[item.outcome] ? t(OUTCOME_KEY[item.outcome]) : item.outcome}
                      </Badge>
                    )}
                  </td>
                  <td className="sub" style={{ fontSize: 12.5, overflowWrap: 'anywhere' }}>{describeItemDetail(item, t)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function describeItemDetail(item, t) {
  const detail = item.detail && typeof item.detail === 'object' ? item.detail : {};
  if (item.outcome === 'failed') {
    // Named before the generic code branch: an IMAP server that will not keep
    // custom keywords is a cause the user can act on, not an opaque code.
    if (detail.error_code === 'imap_keywords_unsupported') return t('automations.runs.detailKeywordsUnsupported');
    if (detail.error_code) return t('automations.runs.detailFailed', { code: String(detail.error_code) });
  }
  if (item.outcome === 'queued_for_approval') {
    const note = item.forward_note;
    if (note?.sent_without_approval) {
      return note.no_approval_rule_name
        ? t('approvals.panel.sentWithoutApproval', { rule: note.no_approval_rule_name })
        : t('approvals.panel.sentWithoutApprovalUnnamed');
    }
    if (note?.wait_reason && t.has(`automations.noApproval.reason.${note.wait_reason}`)) {
      return t(`automations.noApproval.reason.${note.wait_reason}`);
    }
    return item.forward_state && item.forward_state !== 'waiting'
      ? t(`automations.runs.forwardDetail.${item.forward_state}`)
      : t('automations.runs.detailQueued');
  }
  if (item.outcome === 'skipped_duplicate') return t('automations.runs.detailSkipped');
  if (item.outcome === 'skipped_loop') return t('automations.runs.detailLoop');
  if (detail.to_folder) return t('automations.runs.detailMoved', { folder: String(detail.to_folder) });
  // `applied_as` is what the mailbox actually carries, which is not always the
  // label that was typed: an IMAP keyword cannot hold a space.
  if (detail.applied_as) {
    return detail.already_present
      ? t('automations.runs.detailLabelAlready', { label: String(detail.applied_as) })
      : t('automations.runs.detailLabelled', { label: String(detail.applied_as) });
  }
  return t('automations.runs.detailApplied');
}

/* ── Delete dialog ─────────────────────────────────────────────────────── */

function DeleteDialog({ rule, submitting, onCancel, onConfirm }) {
  const t = useTranslations('dashboard');
  // From the same list the Approvals page shows, so the two cannot disagree.
  // null while loading, 'unknown' if the list could not be read.
  const [waiting, setWaiting] = useState(null);
  // On by default: the likely reason to delete a forwarding rule is to stop it
  // forwarding, and a cancelled forward can never send anything by mistake.
  const [cancelWaiting, setCancelWaiting] = useState(true);

  useEffect(() => {
    let live = true;
    fetch('/api/approvals', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('approvals'))))
      .then((payload) => {
        if (!live) return;
        const rows = Array.isArray(payload.approvals) ? payload.approvals : [];
        setWaiting(rows.filter((row) => row.rule_id === rule.id).length);
      })
      .catch(() => { if (live) setWaiting('unknown'); });
    return () => { live = false; };
  }, [rule.id]);

  useEscapeKey(onCancel);
  const count = typeof waiting === 'number' ? waiting : 0;
  return (
    <div className="scrim" onClick={onCancel}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="automation-delete-title" onClick={(event) => event.stopPropagation()} style={{ width: 460 }}>
        <div className="modal-h">
          <h2 id="automation-delete-title" style={{ margin: 0 }}>{t('automations.delete.title')}</h2>
          <div className="sub" style={{ marginTop: 6 }}>{t('automations.delete.body', { name: rule.name })}</div>
        </div>
        <div className="modal-body">
          <div className="alert" role="note"><span>{t('automations.delete.historyNote')}</span></div>
          {count > 0 ? (
            <div className="alert" role="status" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
              <strong>{t('automations.delete.waiting', { count })}</strong>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontFamily: 'var(--font-sans)', fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={cancelWaiting}
                  onChange={(event) => setCancelWaiting(event.target.checked)}
                  disabled={submitting}
                  style={{ accentColor: 'var(--brand)' }}
                />
                {t('automations.delete.cancelWaiting', { count })}
              </label>
              {!cancelWaiting ? <span className="sub" style={{ fontSize: 12 }}>{t('automations.delete.keepWaitingNote', { count })}</span> : null}
            </div>
          ) : null}
          {waiting === 'unknown' ? (
            <div className="sub" style={{ fontSize: 12.5 }}>{t('automations.delete.waitingUnknown')}</div>
          ) : null}
        </div>
        <div className="modal-foot">
          <Btn variant="ghost" onClick={onCancel} disabled={submitting}>{t('automations.delete.cancel')}</Btn>
          <Btn variant="destructive" onClick={() => onConfirm(count > 0 && cancelWaiting)} disabled={submitting || waiting === null}>
            {submitting ? t('automations.delete.deleting') : t('automations.delete.confirm')}
          </Btn>
        </div>
      </div>
    </div>
  );
}
