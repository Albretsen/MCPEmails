'use client';

/**
 * Inbox settings: the side panel that replaced the cramped InboxDetailModal
 * (Dec 2026). A wide panel over the inbox list, with tabs: Sending, Review,
 * Access and AI, Advanced. It opens on the first editable tab; status and
 * connection actions sit in the header above the tabs.
 *
 * It renders the same editors the modal used, so no behaviour is lost. Two
 * deliberate changes:
 *   - "Review before sending" has its own Save. In the modal it was saved by
 *     the signature's Save, so changing it also re-saved (and re-pinned) the
 *     signature, and an unsaved change was easy to miss.
 *   - Check connection and Reconnect sit with the status at the top, and
 *     Reconnect is the primary button only when the inbox needs it.
 *
 * Data: the panel warms the dashboard cache (data/dashboardData.jsx) with its
 * GETs (folders, Send As, AI instructions, workspace-instructions opt-in) as
 * it opens, so a tab shows its data at once and refreshes in the background.
 *
 * Release health: panel opens, tab views, saves and failed loads are posted to
 * /api/analytics/inbox-settings-event and shown on /admin/growth.
 *
 * Rollback: NEXT_PUBLIC_INBOX_SETTINGS_LEGACY=1 (and a redeploy) brings the
 * modal back. Remove the modal and the switch once the release is settled.
 */

import { choiceFor } from '../../src/lib/approvals/sending-rule.mjs';
import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { DashboardPhone } from './DashboardPhone';
import { useAirDashboard } from '@/components/DashboardDesign';
import { Icon, Badge, Btn, ProviderLogo } from '../Primitives';
import { lastErrorForDisplay } from '@/lib/inboxes/health';
import { FolderOverridesEditor } from './FolderOverridesEditor';
import { InboxInstructionsEditor } from './InboxInstructionsEditor';
import { ConnectionTypeEditor, connectionTypeAvailable } from './ConnectionTypeEditor';
import { ConnectionRouteEditor, connectionRouteAvailable } from './ConnectionRouteEditor';
import { ShortCopyContext } from './ShortCopy';
import { usePrefetchDashboardData } from './data/dashboardData';
import { recordInboxSettingsEvent } from './inbox-settings-events.mjs';
import {
  PROVIDER_LABELS,
  compatibilityForInbox,
  loginRefused,
  FanoutHoldNotice,
  ReviewModeSelector,
  SenderNameEditor,
  SendAsEditor,
  SignatureEditor,
  DraftEditorInboxPreference,
  InboxVisibilityControl,
  folderChoiceAvailable,
  inboxInstructionsAvailable,
  resolveReviewMode,
  HOLDING_REVIEW_MODES,
} from './Pages';
import { formatDate, formatLastUsed } from './dates.mjs';
import { isKey } from '@/lib/keyboard.mjs';

/* ── Layout ───────────────────────────────────────────────────────────────── */

/** 'panel', or 'modal' while the rollback switch is set. */
export function inboxSettingsLayout() {
  return process.env.NEXT_PUBLIC_INBOX_SETTINGS_LEGACY === '1' ? 'modal' : 'panel';
}

/* ── Shared pieces ────────────────────────────────────────────────────────── */

function statusOf(inbox, t) {
  const refused = loginRefused(inbox);
  if (inbox.parked) return { label: t('inboxes.statusParked'), tone: 'neutral', broken: false, refused };
  if (refused) return { label: t('inboxes.statusNeedsReconnect'), tone: 'red', dot: 'red', broken: true, refused };
  if (inbox.status === 'active') return { label: t('inboxes.statusConnected'), tone: 'live', dot: 'live', broken: false, refused };
  if (inbox.status === 'pending') return { label: t('inboxes.statusPending'), tone: 'neutral', broken: false, refused };
  if (inbox.status === 'error') return { label: t('inboxes.statusError'), tone: 'red', dot: 'red', broken: true, refused };
  return { label: inbox.status, tone: 'neutral', broken: false, refused };
}

/**
 * Identity, status, the facts the modal listed, the last error and the
 * connection actions. Everything about "is this inbox working" in one place.
 */
function InboxHealthHeader({ inbox, checking, onCheck, onReconnect, canCheck, canManageInbox, manageNote, historyDays, t, headingId, closeButton = null }) {
  const locale = useLocale();
  const status = statusOf(inbox, t);
  const usesOauth = !inbox.hasImap || !!inbox.imapOAuth;
  const facts = [
    [t('inboxes.colProvider'), PROVIDER_LABELS[inbox.provider] ?? inbox.provider],
    [t('inboxes.detail.authMethod'), usesOauth ? t('inboxes.detail.authOauth') : t('inboxes.detail.authAppPassword')],
    // Only a partial connection gets the fact (see InboxDetailModal).
    ...((inbox.connectionMode === 'smtp' || inbox.connectionMode === 'imap')
      ? [[t('inboxes.detail.accessMode'), inbox.connectionMode === 'smtp' ? t('inboxes.detail.accessSendOnly') : t('inboxes.detail.accessReceiveOnly')]]
      : []),
    [t('inboxes.detail.connectedOn'), formatDate(inbox.createdAt, locale)],
    [t('inboxes.detail.lastCall'), inbox.lastCallAt ? formatLastUsed(inbox.lastCallAt, t, locale) : t('inboxes.detail.lastCallNone', { days: historyDays })],
  ];

  return (
    <div className="inbox-health">
      <div className="inbox-health-top">
        <div className="inbox-health-id">
          <span className="inbox-health-logo"><ProviderLogo kind={inbox.provider} size={28} /></span>
          <div style={{ minWidth: 0 }}>
            <div className="inbox-health-title">
              <h2 id={headingId}>{inbox.label}</h2>
              <Badge tone={status.tone} dot={status.dot}>{status.label}</Badge>
            </div>
            <div className="inbox-health-address">{inbox.address}</div>
          </div>
        </div>
        <div className="inbox-health-actions">
          <Btn
            variant="secondary"
            icon="refresh"
            className={checking ? 'is-checking' : ''}
            disabled={checking || !canCheck}
            title={canCheck ? undefined : t('inboxes.viewerActionsNote')}
            onClick={() => onCheck(inbox)}
          >
            {t('inboxes.checkConnection')}
          </Btn>
          <Btn
            variant={status.broken ? 'primary' : 'secondary'}
            icon="refresh"
            disabled={!canManageInbox}
            title={canManageInbox ? undefined : (manageNote || t('inboxes.viewerActionsNote'))}
            onClick={() => onReconnect(inbox)}
          >
            {t('inboxes.reconnect')}
          </Btn>
        </div>
        {closeButton}
      </div>

      {(inbox.status === 'error' || status.refused) && inbox.lastError && (
        <div className="inbox-health-error" role="alert">{lastErrorForDisplay(inbox.lastError)}</div>
      )}

      <dl className="inbox-health-facts">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      <CompatibilityNote inbox={inbox} t={t} />

      {!canManageInbox && (
        <p className="inbox-manage-note" data-testid="inbox-manage-note">{manageNote || t('inboxes.viewerActionsNote')}</p>
      )}
    </div>
  );
}

/** The provider's compatibility profile, folded: reference, not a task. */
function CompatibilityNote({ inbox, t }) {
  const compatibility = compatibilityForInbox(inbox.provider);
  const provider = PROVIDER_LABELS[inbox.provider] ?? inbox.provider;
  return (
    <details className="inbox-compat">
      <summary>
        <span>{t('inboxes.settings.compatTitle', { provider })}</span>
        <Badge tone={compatibility.tone}>{t('inboxes.settings.compatSupported')}</Badge>
      </summary>
      <ul>
        {compatibility.noteKeys.map(n => <li key={n}>{t(`inboxes.settings.compat.${compatibility.key}.${n}`)}</li>)}
      </ul>
      <div className="inbox-compat-profile">{t('inboxes.settings.compatProfile', { profile: compatibility.profile })}</div>
    </details>
  );
}

/**
 * "Review before sending", on its own with its own Save. Saves only the two
 * review columns through the same PATCH the signature form used.
 */
function ReviewSection({ inbox, onSaveSignature, canManageInbox, canManageReview, chatConfirmRolledOut, t }) {
  const stored = resolveReviewMode(inbox);
  const [value, setValue] = useState(stored);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    // Re-seed for another inbox, and after a save echoes the stored mode.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setValue(stored);
  }, [inbox.id, stored]);

  const canEdit = canManageInbox && canManageReview;
  const dirty = value !== stored;
  const save = async () => {
    if (!dirty || saving || !canEdit) return;
    setSaving(true);
    try {
      await onSaveSignature(
        inbox.id,
        { send_review_mode: value, send_approval_required: HOLDING_REVIEW_MODES.includes(value) },
        { successMessage: t('inboxes.settings.reviewSaved') },
      );
    } catch {
      // App.jsx showed the error toast; the choice stays for a retry.
    } finally {
      setSaving(false);
    }
  };

  return (
    <div data-review-section>
      <><FanoutHoldNotice provider until={inbox.providerPauseUntil} /><FanoutHoldNotice until={inbox.fanoutHoldUntil} /></>
      <ReviewModeSelector
        grouped={inbox.sendingRuleV2}
        stored={stored}
        value={value}
        onChange={setValue}
        showLabel={false}
        chatRolledOut={chatConfirmRolledOut}
        disabled={saving || !canEdit}
        lockedNote={canManageInbox && !canManageReview ? t('approvals.mode.ownerAdminOnly') : null}
      />
      {canEdit && (
        <div className="inbox-section-actions">
          {dirty && <span className="inbox-save-status">{t('inboxes.settings.unsaved')}</span>}
          {dirty && (
            <Btn variant="ghost" size="sm" disabled={saving} onClick={() => setValue(stored)}>
              {t('inboxes.settings.cancel')}
            </Btn>
          )}
          <Btn variant="primary" size="sm" disabled={!dirty || saving} onClick={save}>
            {saving ? t('inboxes.settings.saving') : t('inboxes.settings.saveReview')}
          </Btn>
        </div>
      )}
      {canEdit && !dirty && !saving && !inbox.parked && inbox.status === 'active' &&
        HOLDING_REVIEW_MODES.includes(stored) && <DashboardPhone placement="approval-setting" />}
    </div>
  );
}

function SendingBody({ inbox, onSaveSignature, onSaveSenderName, canManageInbox, manageNote, onTrack, t, openReview, chatConfirmRolledOut }) {
  const air = useAirDashboard();
  const combined = air && onSaveSenderName;
  const aliases = inbox.hasImap && inbox.connectionMode !== 'imap'
    ? <SendAsEditor inbox={inbox} t={t} readOnly={!canManageInbox} onTrack={onTrack} />
    : null;
  const current = resolveReviewMode(inbox);
  const save = (id, patch) => {
    if (!('display_name' in patch)) return onSaveSignature(id, patch);
    // One atomic PATCH updates both fields. Record both outcomes as usual.
    return tracked(onSaveSignature, 'sender_name')(id, patch, { successMessage: t('inboxes.settings.sendingSaved') });
  };
  return (
    <>
      {!canManageInbox ? <p className="review-mode-note" role="note">{manageNote || t('inboxes.viewerActionsNote')}</p> : null}
      {air && (
        <button type="button" className="mailbox-review" onClick={openReview}>
          <span>
            <strong>{t(inbox.sendingRuleV2 ? 'approvals.mode.rule' : 'approvals.mode.label')}</strong>
            <span>{t(inbox.sendingRuleV2 ? `approvals.mode.rule_${choiceFor(current)}` : `approvals.mode.${current}`)}</span>
          </span>
          <span className="mailbox-review-link">
            {!inbox.sendingRuleV2 && chatConfirmRolledOut && current !== 'chat' ? t('approvals.mode.chat') : t('inboxes.viewDetails')}
            <Icon name="chevron" size={15} />
          </span>
        </button>
      )}
      {!combined && onSaveSenderName && <SenderNameEditor inbox={inbox} onSave={onSaveSenderName} t={t} readOnly={!canManageInbox} />}
      {!combined && aliases}
      <SignatureEditor
        inbox={inbox}
        onSave={save}
        saveSenderName={combined || null}
        t={t}
        readOnly={!canManageInbox}
        includeReview={false}
      >
        {combined ? aliases : null}
      </SignatureEditor>
    </>
  );
}

function AdvancedBody({ inbox, t, onConnectionChanged, onTrack }) {
  return (
    <>
      {connectionTypeAvailable(inbox) && <ConnectionTypeEditor inbox={inbox} t={t} onChanged={onConnectionChanged} onTrack={onTrack} />}
      {folderChoiceAvailable(inbox) && <FolderOverridesEditor inbox={inbox} t={t} onTrack={onTrack} />}
      {connectionRouteAvailable(inbox) && <ConnectionRouteEditor inbox={inbox} onChanged={onConnectionChanged} onTrack={onTrack} />}
    </>
  );
}

export function hasSendingSettings(inbox, onSaveSignature) {
  return Boolean(onSaveSignature) && inbox.status !== 'pending';
}

/** Which sections an inbox has, from the same rules the modal used. */
function sectionsFor(p) {
  const { inbox } = p;
  const sending = hasSendingSettings(inbox, p.onSaveSignature);
  const visibility = p.visibilityEditable && (inbox.visibility === 'private' || inbox.visibility === 'company');
  const draftCard = p.draftEditorRolledOut && Boolean(p.onSaveDraftEditorHidden);
  const instructions = p.canManageInbox && inboxInstructionsAvailable(inbox, p.proFeatures);
  const advanced = p.canManageInbox && (folderChoiceAvailable(inbox) || connectionTypeAvailable(inbox) || connectionRouteAvailable(inbox));
  return {
    sending,
    review: sending,
    access: visibility,
    ai: draftCard || instructions,
    draftCard,
    instructions,
    advanced,
    danger: p.canManageInbox,
  };
}

function AccessBody({ inbox, onVisibilityChanged, onTrack, t }) {
  return <InboxVisibilityControl inbox={inbox} onChanged={onVisibilityChanged} t={t} variant="radios" onTrack={onTrack} />;
}

function AiBody({ p, has, t }) {
  return (
    <>
      {has.draftCard && (
        <DraftEditorInboxPreference
          inbox={p.inbox}
          rolledOut={p.draftEditorRolledOut}
          workspaceHidden={p.draftEditorWorkspaceHidden}
          canManage={p.canManageInbox}
          lockedNote={p.manageNote}
          onSave={p.onSaveDraftEditorHidden}
          t={t}
          bare
        />
      )}
      {has.draftCard && has.instructions && <hr className="inbox-section-rule" />}
      {has.instructions && (
        <InboxInstructionsEditor inbox={p.inbox} t={t} allowed={p.proFeatures?.allowed === true} onTrack={p.onTrack} />
      )}
    </>
  );
}

function DangerBody({ inbox, onDisconnect, t }) {
  return (
    <div className="inbox-danger-row">
      <p>
        {t('inboxes.disconnectDialog.sub')}
      </p>
      <Btn variant="danger" icon="trash" onClick={() => onDisconnect(inbox)}>
        {t('inboxes.detail.disconnect')}
      </Btn>
    </div>
  );
}

/* ── The panel ────────────────────────────────────────────────────────────── */

/** Resolves or rejects as `save` does, and records which way it went. */
function tracked(save, setting) {
  if (!save) return save;
  return async (...args) => {
    const name = typeof setting === 'function' ? setting(...args) : setting;
    try {
      const result = await save(...args);
      recordInboxSettingsEvent('setting_saved', name, 'success');
      return result;
    } catch (err) {
      recordInboxSettingsEvent('setting_saved', name, 'failure');
      throw err;
    }
  };
}

export function InboxSettingsPanel(rawProps) {
  const air = useAirDashboard();
  const t = useTranslations('dashboard');
  // The App handlers, wrapped to record each save's outcome. The review
  // choice goes through the signature PATCH with only the review fields.
  const props = {
    ...rawProps,
    onSaveSignature: tracked(rawProps.onSaveSignature, (_id, patch) => ('send_review_mode' in (patch ?? {}) && !('signature_html' in patch) ? 'review_mode' : 'signature')),
    onSaveSenderName: tracked(rawProps.onSaveSenderName, 'sender_name'),
    onSaveDraftEditorHidden: tracked(rawProps.onSaveDraftEditorHidden, 'draft_card'),
    onTrack: recordInboxSettingsEvent,
  };
  const { inbox, onClose } = props;
  const has = sectionsFor(props);
  const tabs = [
    ...(has.sending ? [['sending', t('inboxes.settings.tabSending')]] : []),
    ...(has.review ? [['review', t(inbox.sendingRuleV2 ? 'approvals.mode.rule' : air ? 'approvals.mode.label' : 'inboxes.settings.tabReview')]] : []),
    ...((has.access || has.ai) ? [['access', t('inboxes.settings.tabAccess')]] : []),
    ...((has.advanced || has.danger) ? [['advanced', t('inboxes.settings.tabAdvanced')]] : []),
  ];
  const firstTab = tabs.find(([key]) => key === props.initialTab)?.[0] ?? tabs[0]?.[0] ?? null;
  const [tab, setTabState] = useState(firstTab);
  const setTab = (next) => {
    if (next !== tab) recordInboxSettingsEvent('tab_viewed', next);
    setTabState(next);
  };

  // Per inbox: count the open and start on the first tab. Every GET a tab
  // will need is warmed by <PanelPrefetch>, so tabs show data at once.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTabState(firstTab);
    recordInboxSettingsEvent('panel_opened');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inbox.id]);
  const base = `/api/inboxes/${encodeURIComponent(inbox.id)}`;
  const prefetch = [
    props.canManageInbox && folderChoiceAvailable(inbox) && `${base}/folders`,
    has.sending && inbox.hasImap && inbox.connectionMode !== 'imap' && `${base}/send-as`,
    has.instructions && `${base}/instructions`,
    // The opt-in reads this key unencoded; ids are UUIDs, so they match.
    has.access && inbox.visibility === 'private' && `/api/inboxes/${inbox.id}/visibility`,
  ].filter(Boolean);
  const active = tabs.some(([key]) => key === tab) ? tab : firstTab;

  // Escape closes the panel, unless a dialog opened on top of it (such as the
  // disconnect confirmation) has already handled the key.
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => {
    const onKey = (e) => {
      if (isKey(e, 'Escape') && !e.defaultPrevented) closeRef.current?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const panelRef = useRef(null);
  useEffect(() => { panelRef.current?.focus({ preventScroll: true }); }, []);

  const onTabKey = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    if (tabs.length === 0) return;
    const i = tabs.findIndex(([key]) => key === active);
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length][0];
    setTab(next);
    document.getElementById(`inbox-tab-${next}`)?.focus();
  };

  return (
    <ShortCopyContext.Provider value>
    <div className="scrim inbox-panel-scrim" onClick={onClose}>
      <aside
        className="inbox-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="inbox-panel-title"
        tabIndex={-1}
        ref={panelRef}
        onClick={e => e.stopPropagation()}
      >
        <PanelPrefetch key={inbox.id} paths={prefetch} />
        <div className="inbox-panel-head">
          <InboxHealthHeader
            {...props}
            t={t}
            headingId="inbox-panel-title"
            closeButton={(
              <button type="button" className="inbox-panel-close" onClick={onClose} aria-label={t('inboxes.detail.close')}>
                <Icon name="x" size={16} />
              </button>
            )}
          />
          {tabs.length > 0 && (
          <div className="inbox-tabs" role="tablist" aria-label={inbox.label} onKeyDown={onTabKey}>
            {tabs.map(([key, label]) => (
              <button
                key={key}
                id={`inbox-tab-${key}`}
                type="button"
                role="tab"
                aria-selected={active === key}
                aria-controls={`inbox-tabpanel-${key}`}
                tabIndex={active === key ? 0 : -1}
                className={active === key ? 'is-active' : ''}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>
          )}
        </div>

        <div className="inbox-panel-body" role="tabpanel" id={`inbox-tabpanel-${active}`} aria-labelledby={`inbox-tab-${active}`}>
          {/* Keep an Air draft intact when following the review shortcut. */}
          {has.sending && (air || active === 'sending') && (
            <PanelSection hidden={active !== 'sending'}>
              <SendingBody key={air ? inbox.id : undefined} {...props} t={t} openReview={() => {
                setTab('review');
                document.getElementById('inbox-tab-review')?.focus();
              }} />
            </PanelSection>
          )}
          {active === 'review' && (
            <PanelSection>
              <ReviewSection {...props} t={t} />
            </PanelSection>
          )}
          {active === 'access' && (
            <>
              {has.access && (
                <PanelSection title={t('inboxes.visibility.label')}>
                  <AccessBody {...props} t={t} />
                </PanelSection>
              )}
              {has.ai && (
                <PanelSection title={t('inboxes.settings.aiTitle')}>
                  <AiBody p={props} has={has} t={t} />
                </PanelSection>
              )}
            </>
          )}
          {active === 'advanced' && (
            <>
              {has.advanced && (
                <PanelSection>
                  <AdvancedBody inbox={inbox} t={t} onConnectionChanged={props.onConnectionChanged} onTrack={props.onTrack} />
                </PanelSection>
              )}
              {has.danger && (
                <PanelSection title={t('inboxes.detail.disconnect')} tone="danger">
                  <DangerBody inbox={inbox} onDisconnect={props.onDisconnect} t={t} />
                </PanelSection>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
    </ShortCopyContext.Provider>
  );
}

function PanelSection({ title, description, tone, children, hidden = false }) {
  return (
    <section hidden={hidden} className={`inbox-panel-section${tone === 'danger' ? ' is-danger' : ''}`}>
      {title ? <h3>{title}</h3> : null}
      {description ? <p className="inbox-panel-desc">{description}</p> : null}
      {children}
    </section>
  );
}

/** Warms the dashboard cache for one inbox; keyed by inbox so it reruns. */
function PanelPrefetch({ paths }) {
  usePrefetchDashboardData(paths);
  return null;
}
