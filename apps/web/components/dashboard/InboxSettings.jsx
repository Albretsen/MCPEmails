'use client';

/**
 * Inbox settings, two candidate layouts for replacing the cramped
 * InboxDetailModal (staging only until one is picked):
 *
 *   page  (A) a full page under Inboxes, sections stacked with their title and
 *             description in a left column (the "annotated" settings layout
 *             Help Scout, GitHub and Vercel use), Disconnect in a danger zone
 *             at the bottom.
 *   panel (B) a wide side panel over the inbox list, with tabs.
 *
 * Both render the same sections from the same editors the modal uses, so no
 * behaviour is lost. Two deliberate changes, both in the modal's favour of
 * clarity rather than scope:
 *   - "Review before sending" is its own section with its own Save. In the
 *     modal it was saved by the signature's Save button, so changing it also
 *     re-saved (and re-pinned) the signature, and a change left unsaved was
 *     easy to miss.
 *   - Check connection and Reconnect sit with the status at the top, and
 *     Reconnect is the primary button only when the inbox needs it.
 *
 * Opening a view never dials the mail server: the folder and server editors
 * mount only when Advanced is opened, as in the modal.
 */

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Icon, Badge, Btn, ProviderLogo } from '../Primitives';
import { lastErrorForDisplay } from '@/lib/inboxes/health';
import { FolderOverridesEditor } from './FolderOverridesEditor';
import { InboxInstructionsEditor } from './InboxInstructionsEditor';
import { ConnectionTypeEditor, connectionTypeAvailable } from './ConnectionTypeEditor';
import { useEscapeKey } from './useEscapeKey';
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

/* ── Which layout ─────────────────────────────────────────────────────────── */

export const INBOX_LAYOUTS = ['page', 'panel', 'modal'];
const LAYOUT_KEY = 'mcpe.inboxDetailLayout';

/** The layout preview runs on the staging deployment only. */
export function inboxLayoutPreviewEnabled() {
  return process.env.NEXT_PUBLIC_APP_ENV === 'staging';
}

/**
 * The detail layout to render. Production always gets the modal. On staging
 * the choice comes from `?inboxLayout=`, then the last pick, then A.
 */
export function useInboxDetailLayout() {
  const enabled = inboxLayoutPreviewEnabled();
  const [layout, setLayout] = useState('modal');
  useEffect(() => {
    if (!enabled) return;
    let next = 'page';
    try {
      const fromUrl = new URLSearchParams(window.location.search).get('inboxLayout');
      const stored = window.localStorage.getItem(LAYOUT_KEY);
      if (INBOX_LAYOUTS.includes(fromUrl)) next = fromUrl;
      else if (INBOX_LAYOUTS.includes(stored)) next = stored;
    } catch { /* storage blocked: default */ }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLayout(next);
  }, [enabled]);
  const choose = (next) => {
    if (!INBOX_LAYOUTS.includes(next)) return;
    setLayout(next);
    try { window.localStorage.setItem(LAYOUT_KEY, next); } catch { /* cosmetic */ }
  };
  return { layout: enabled ? layout : 'modal', choose, enabled };
}

const LAYOUT_LABELS = { page: 'A: Full page', panel: 'B: Side panel', modal: 'Current modal' };

/** Staging-only switch between the candidates. Internal tooling, English only. */
export function InboxLayoutSwitch({ layout, onChoose }) {
  return (
    <div className="inbox-layout-switch" role="group" aria-label="Inbox settings layout (staging preview)">
      <span>Layout preview</span>
      {INBOX_LAYOUTS.map(option => (
        <button
          key={option}
          type="button"
          className={option === layout ? 'is-active' : ''}
          aria-pressed={option === layout}
          onClick={() => onChoose(option)}
        >
          {LAYOUT_LABELS[option]}
        </button>
      ))}
    </div>
  );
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

function SendingBody({ inbox, onSaveSignature, onSaveSenderName, canManageInbox, manageNote, t }) {
  return (
    <>
      {!canManageInbox ? <p className="review-mode-note" role="note">{manageNote || t('inboxes.viewerActionsNote')}</p> : null}
      {onSaveSenderName && <SenderNameEditor inbox={inbox} onSave={onSaveSenderName} t={t} readOnly={!canManageInbox} />}
      {inbox.hasImap && inbox.connectionMode !== 'imap' && <SendAsEditor inbox={inbox} t={t} readOnly={!canManageInbox} />}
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

function AdvancedBody({ inbox, t, onConnectionChanged }) {
  return (
    <>
      {connectionTypeAvailable(inbox) && <ConnectionTypeEditor inbox={inbox} t={t} onChanged={onConnectionChanged} />}
      {folderChoiceAvailable(inbox) && <FolderOverridesEditor inbox={inbox} t={t} />}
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

function AccessBody({ inbox, onVisibilityChanged, t }) {
  return <InboxVisibilityControl inbox={inbox} onChanged={onVisibilityChanged} t={t} variant="radios" />;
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
        <InboxInstructionsEditor inbox={p.inbox} t={t} allowed={p.proFeatures?.allowed === true} />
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

/* ── A: full page ─────────────────────────────────────────────────────────── */

function PageSection({ id, title, description, tone, children }) {
  return (
    <section className={`inbox-psection${tone === 'danger' ? ' is-danger' : ''}`} aria-labelledby={`${id}-h`} id={id}>
      <div className="inbox-psection-intro">
        <h3 id={`${id}-h`}>{title}</h3>
        {description ? <p>{description}</p> : null}
      </div>
      <div className="inbox-psection-card">{children}</div>
    </section>
  );
}

/** Advanced on the page: folded, and its editors mount only when opened. */
function LazyAdvanced({ inbox, t, onConnectionChanged }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Btn variant="secondary" size="sm" onClick={() => setOpen(true)}>
        {t('inboxes.settings.showAdvanced')}
      </Btn>
    );
  }
  return <AdvancedBody inbox={inbox} t={t} onConnectionChanged={onConnectionChanged} />;
}

export function InboxSettingsPage(props) {
  const t = useTranslations('dashboard');
  const { inbox, onClose, layoutSwitch = null } = props;
  const has = sectionsFor(props);
  const topRef = useRef(null);
  const pageRef = useRef(null);
  useEffect(() => {
    // .page is the scroll container, not the window.
    if (pageRef.current) pageRef.current.scrollTop = 0;
    topRef.current?.focus({ preventScroll: true });
  }, [inbox.id]);

  return (
    <div className="page inbox-settings-page" ref={pageRef}>
      {layoutSwitch}
      <button type="button" className="inbox-back" onClick={onClose} ref={topRef}>
        <span className="inbox-back-ico"><Icon name="chevron" size={14} /></span> {t('inboxes.settings.back')}
      </button>

      <InboxHealthHeader {...props} t={t} headingId="inbox-settings-title" />

      <div className="inbox-psections">
        {has.sending && (
          <PageSection id="inbox-sending" title={t('inboxes.settings.sendingTitle')} description={t('inboxes.settings.sendingDesc')}>
            <SendingBody {...props} t={t} />
          </PageSection>
        )}
        {has.review && (
          <PageSection id="inbox-review" title={t('approvals.mode.label')} description={t('inboxes.settings.reviewDesc')}>
            <ReviewSection {...props} t={t} />
            <p className="review-mode-note">{t('approvals.mode.guarantee')}</p>
          </PageSection>
        )}
        {has.access && (
          <PageSection id="inbox-access" title={t('inboxes.visibility.label')} description={t('inboxes.settings.accessDesc')}>
            <AccessBody {...props} t={t} />
          </PageSection>
        )}
        {has.ai && (
          <PageSection id="inbox-ai" title={t('inboxes.settings.aiTitle')} description={t('inboxes.settings.aiDesc')}>
            <AiBody p={props} has={has} t={t} />
          </PageSection>
        )}
        {has.advanced && (
          <PageSection id="inbox-advanced" title={t('inboxes.detail.advanced')} description={t('inboxes.settings.advancedDesc')}>
            <LazyAdvanced inbox={inbox} t={t} onConnectionChanged={props.onConnectionChanged} />
          </PageSection>
        )}
        {has.danger && (
          <PageSection id="inbox-danger" tone="danger" title={t('inboxes.detail.disconnect')}>
            <DangerBody inbox={inbox} onDisconnect={props.onDisconnect} t={t} />
          </PageSection>
        )}
      </div>
    </div>
  );
}

/* ── B: side panel with tabs ─────────────────────────────────────────────── */

export function InboxSettingsPanel(props) {
  const t = useTranslations('dashboard');
  const { inbox, onClose, layoutSwitch = null } = props;
  const has = sectionsFor(props);
  const tabs = [
    ['overview', t('inboxes.settings.tabOverview')],
    ...(has.sending ? [['sending', t('inboxes.settings.tabSending')]] : []),
    ...(has.review ? [['review', t('inboxes.settings.tabReview')]] : []),
    ...((has.access || has.ai) ? [['access', t('inboxes.settings.tabAccess')]] : []),
    ...((has.advanced || has.danger) ? [['advanced', t('inboxes.settings.tabAdvanced')]] : []),
  ];
  const [tab, setTab] = useState('overview');
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTab('overview');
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
          {layoutSwitch}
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
                  <AdvancedBody inbox={inbox} t={t} onConnectionChanged={props.onConnectionChanged} />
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
