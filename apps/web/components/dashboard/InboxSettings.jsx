'use client';

/**
 * Inbox settings: the side panel that replaced the cramped InboxDetailModal
 * (Dec 2026). A wide panel over the inbox list, with tabs: Overview, Sending,
 * Review, Access and AI, Advanced.
 *
 * It renders the same editors the modal used, so no behaviour is lost. Two
 * deliberate changes:
 *   - "Review before sending" has its own Save. In the modal it was saved by
 *     the signature's Save, so changing it also re-saved (and re-pinned) the
 *     signature, and an unsaved change was easy to miss.
 *   - Check connection and Reconnect sit with the status at the top, and
 *     Reconnect is the primary button only when the inbox needs it.
 *
 * Data: the panel prefetches its GETs (folders, Send As, AI instructions,
 * workspace-instructions opt-in) the moment it opens, into
 * inbox-settings-cache.mjs, so a tab shows its data at once and refreshes in
 * the background.
 *
 * Release health: panel opens, tab views, saves and failed loads are posted to
 * /api/analytics/inbox-settings-event and shown on /admin/growth.
 *
 * Rollback: NEXT_PUBLIC_INBOX_SETTINGS_LEGACY=1 (and a redeploy) brings the
 * modal back. Remove the modal and the switch once the release is settled.
 */

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Icon, Badge, Btn, ProviderLogo } from '../Primitives';
import { lastErrorForDisplay } from '@/lib/inboxes/health';
import { FolderOverridesEditor } from './FolderOverridesEditor';
import { InboxInstructionsEditor } from './InboxInstructionsEditor';
import { ConnectionTypeEditor, connectionTypeAvailable } from './ConnectionTypeEditor';
import { useEscapeKey } from './useEscapeKey';
import { inboxSettingsUrls, prefetchSettings } from './inbox-settings-cache.mjs';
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
  formatDate,
  formatLastUsed,
  folderChoiceAvailable,
  inboxInstructionsAvailable,
  resolveReviewMode,
  HOLDING_REVIEW_MODES,
} from './Pages';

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
function InboxHealthHeader({ inbox, checking, onCheck, onReconnect, canCheck, canManageInbox, manageNote, historyDays, t, headingId, extra = null }) {
  const status = statusOf(inbox, t);
  const usesOauth = !inbox.hasImap;
  const facts = [
    [t('inboxes.colProvider'), PROVIDER_LABELS[inbox.provider] ?? inbox.provider],
    [t('inboxes.detail.authMethod'), usesOauth ? t('inboxes.detail.authOauth') : t('inboxes.detail.authAppPassword')],
    // Only a partial connection gets the fact (see InboxDetailModal).
    ...((inbox.connectionMode === 'smtp' || inbox.connectionMode === 'imap')
      ? [[t('inboxes.detail.accessMode'), inbox.connectionMode === 'smtp' ? t('inboxes.detail.accessSendOnly') : t('inboxes.detail.accessReceiveOnly')]]
      : []),
    [t('inboxes.detail.connectedOn'), formatDate(inbox.createdAt)],
    [t('inboxes.detail.lastCall'), inbox.lastCallAt ? formatLastUsed(inbox.lastCallAt, t) : t('inboxes.detail.lastCallNone', { days: historyDays })],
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
      {extra}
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
        <Badge tone={compatibility.tone}>{compatibility.status}</Badge>
      </summary>
      <ul>
        {compatibility.notes.map(note => <li key={note}>{note}</li>)}
      </ul>
      <div className="inbox-compat-profile">{compatibility.profile} · connector semantics</div>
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
      <FanoutHoldNotice until={inbox.fanoutHoldUntil} />
      <ReviewModeSelector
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
    </div>
  );
}

function SendingBody({ inbox, onSaveSignature, onSaveSenderName, canManageInbox, manageNote, onTrack, t }) {
  return (
    <>
      {!canManageInbox ? <p className="review-mode-note" role="note">{manageNote || t('inboxes.viewerActionsNote')}</p> : null}
      {onSaveSenderName && <SenderNameEditor inbox={inbox} onSave={onSaveSenderName} t={t} readOnly={!canManageInbox} />}
      {inbox.hasImap && inbox.connectionMode !== 'imap' && <SendAsEditor inbox={inbox} t={t} readOnly={!canManageInbox} cache onTrack={onTrack} />}
      <SignatureEditor
        inbox={inbox}
        onSave={onSaveSignature}
        t={t}
        readOnly={!canManageInbox}
        includeReview={false}
      />
    </>
  );
}

function AdvancedBody({ inbox, t, onConnectionChanged, onTrack }) {
  return (
    <>
      {connectionTypeAvailable(inbox) && <ConnectionTypeEditor inbox={inbox} t={t} onChanged={onConnectionChanged} onTrack={onTrack} />}
      {folderChoiceAvailable(inbox) && <FolderOverridesEditor inbox={inbox} t={t} cache onTrack={onTrack} />}
    </>
  );
}

/** Which sections an inbox has, from the same rules the modal used. */
function sectionsFor(p) {
  const { inbox } = p;
  const notPending = inbox.status !== 'pending';
  const sending = Boolean(p.onSaveSignature) && notPending;
  const visibility = p.visibilityEditable && (inbox.visibility === 'private' || inbox.visibility === 'company');
  const draftCard = p.draftEditorRolledOut && Boolean(p.onSaveDraftEditorHidden);
  const instructions = p.canManageInbox && inboxInstructionsAvailable(inbox, p.proFeatures);
  const advanced = p.canManageInbox && (folderChoiceAvailable(inbox) || connectionTypeAvailable(inbox));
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
        <InboxInstructionsEditor inbox={p.inbox} t={t} allowed={p.proFeatures?.allowed === true} cache onTrack={p.onTrack} />
      )}
    </>
  );
}

function DangerBody({ inbox, onDisconnect, t }) {
  return (
    <div className="inbox-danger-row">
      <p>
        {t('inboxes.settings.dangerDesc')} {t('inboxes.disconnectDialog.sub')}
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
    ['overview', t('inboxes.settings.tabOverview')],
    ...(has.sending ? [['sending', t('inboxes.settings.tabSending')]] : []),
    ...(has.review ? [['review', t('inboxes.settings.tabReview')]] : []),
    ...((has.access || has.ai) ? [['access', t('inboxes.settings.tabAccess')]] : []),
    ...((has.advanced || has.danger) ? [['advanced', t('inboxes.settings.tabAdvanced')]] : []),
  ];
  const [tab, setTabState] = useState('overview');
  const setTab = (next) => {
    if (next !== tab) recordInboxSettingsEvent('tab_viewed', next);
    setTabState(next);
  };

  // Per inbox: count the open, and warm every GET a tab will need, so tabs
  // show data instead of a loading row. Only what this viewer will see.
  const canManage = props.canManageInbox;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTabState('overview');
    recordInboxSettingsEvent('panel_opened');
    const urls = inboxSettingsUrls(inbox.id);
    if (canManage && folderChoiceAvailable(inbox)) prefetchSettings(urls.folders);
    if (has.sending && inbox.hasImap && inbox.connectionMode !== 'imap') prefetchSettings(urls.sendAs);
    if (has.instructions) prefetchSettings(urls.instructions);
    if (has.access && inbox.visibility === 'private') prefetchSettings(urls.visibility);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inbox.id]);
  const active = tabs.some(([key]) => key === tab) ? tab : 'overview';

  useEscapeKey(onClose);
  const panelRef = useRef(null);
  useEffect(() => { panelRef.current?.focus({ preventScroll: true }); }, []);

  const onTabKey = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = tabs.findIndex(([key]) => key === active);
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length][0];
    setTab(next);
    document.getElementById(`inbox-tab-${next}`)?.focus();
  };

  return (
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
        <div className="inbox-panel-head">
          <button type="button" className="inbox-panel-close" onClick={onClose} aria-label={t('inboxes.detail.close')}>
            <Icon name="x" size={16} />
          </button>
          <InboxHealthHeader {...props} t={t} headingId="inbox-panel-title" />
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
        </div>

        <div className="inbox-panel-body" role="tabpanel" id={`inbox-tabpanel-${active}`} aria-labelledby={`inbox-tab-${active}`}>
          {active === 'overview' && <PanelOverview {...props} has={has} onGo={setTab} t={t} />}
          {active === 'sending' && (
            <PanelSection title={t('inboxes.settings.sendingTitle')} description={t('inboxes.settings.sendingDesc')}>
              <SendingBody {...props} t={t} />
            </PanelSection>
          )}
          {active === 'review' && (
            <PanelSection title={t('approvals.mode.label')} description={t('inboxes.settings.reviewDesc')}>
              <ReviewSection {...props} t={t} />
              <p className="review-mode-note">{t('approvals.mode.guarantee')}</p>
            </PanelSection>
          )}
          {active === 'access' && (
            <>
              {has.access && (
                <PanelSection title={t('inboxes.visibility.label')} description={t('inboxes.settings.accessDesc')}>
                  <AccessBody {...props} t={t} />
                </PanelSection>
              )}
              {has.ai && (
                <PanelSection title={t('inboxes.settings.aiTitle')} description={t('inboxes.settings.aiDesc')}>
                  <AiBody p={props} has={has} t={t} />
                </PanelSection>
              )}
            </>
          )}
          {active === 'advanced' && (
            <>
              {has.advanced && (
                <PanelSection title={t('inboxes.detail.advanced')} description={t('inboxes.settings.advancedDesc')}>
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
  );
}

function PanelSection({ title, description, tone, children }) {
  return (
    <section className={`inbox-panel-section${tone === 'danger' ? ' is-danger' : ''}`}>
      <h3>{title}</h3>
      {description ? <p className="inbox-panel-desc">{description}</p> : null}
      {children}
    </section>
  );
}

/**
 * The first tab: a summary of every setting with a link to its tab, so the
 * state of the inbox reads at a glance without opening each tab.
 */
function PanelOverview({ inbox, has, onGo, t }) {
  const rows = [
    has.sending && ['sending', t('inboxes.detail.senderName.title'), inbox.displayName || inbox.address],
    has.sending && ['sending', t('inboxes.detail.signature.title'), inbox.signatureEnabled === false ? '—' : t('inboxes.detail.signature.enabled')],
    has.review && ['review', t('approvals.mode.label'), t(`approvals.mode.${resolveReviewMode(inbox)}`)],
    has.access && ['access', t('inboxes.visibility.label'), t(`inboxes.visibility.${inbox.visibility}`)],
  ].filter(Boolean);
  if (rows.length === 0) return null;
  return (
    <PanelSection title={t('inboxes.settings.details')}>
      <div className="inbox-summary">
        {rows.map(([tab, label, value]) => (
          <button key={label} type="button" className="inbox-summary-row" onClick={() => onGo(tab)}>
            <span>{label}</span>
            <span>{value}</span>
            <Icon name="chevron" size={14} />
          </button>
        ))}
      </div>
    </PanelSection>
  );
}
