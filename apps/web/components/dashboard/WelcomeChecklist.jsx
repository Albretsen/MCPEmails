'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Icon, Btn, Badge } from '../Primitives';
import { AccessBadge } from './MemberAccess';
import { myReach } from './member-access.mjs';
import { ClientGuideModal, ClientLogo, FirstCallPrompt, MCP_CLIENTS, useClientName } from './Pages';
import { startVisiblePoll } from '@/lib/polling/visible-poll';
import {
  FIRST_CALL_POLL_MAX_MS,
  FIRST_CALL_POLL_MS,
  FIRST_CALL_PROMPT_KEYS,
  clientToggleKey,
} from '@/lib/onboarding/first-call-prompts.mjs';
import { inboxesAwaitingCompanyChoice, welcomeShowsAtLoad, welcomeSteps } from '@/lib/onboarding/welcome-checklist';

/**
 * "Welcome to <workspace>": the checklist a person sees on the Overview after
 * accepting an invite (MCPE-7), until every step is done or they dismiss it.
 *
 *   1 access   what is shared with them, at their access (MemberAccess's badge
 *              and member-access.mjs, the same rules the Members page shows).
 *   2 mailbox  their own mailbox, Just for me or For the workspace, or skip.
 *              Not shown to a viewer (the connect routes refuse viewers).
 *   3 ai       Claude or ChatGPT, through the same per-client guide as the
 *              getting-started guide, then the first call. GET
 *              /api/onboarding/welcome is polled while this step is open and
 *              waiting, so it ticks by itself when the call lands, and
 *              onFirstCall() then lets the page re-read its call counts.
 *
 * Who sees it and the saved state are decided on the server
 * (lib/onboarding/welcome-facts.ts). The dashboard page reads them before
 * render and passes them as `initialFacts`, so the card is in the first paint
 * and nothing below it moves; it then makes no request until the AI step
 * polls. Without `initialFacts` (undefined) it reads the route after mount. Mailboxes come from the live array
 * the page holds; step 1 lists only company mailboxes a member can use now
 * (member-access.mjs: not pending, not parked). Renders nothing for an owner, while loading, on any error,
 * and when everything was already done before the page loaded.
 *
 * The Just for me / For the workspace choice is made before connecting, but
 * an OAuth connect leaves the page, so a "For the workspace" choice is kept in
 * localStorage with the ids of the mailboxes this person already owned, and
 * applied (PATCH /api/inboxes/[id]/visibility) to the new one when it shows
 * up. New mailboxes are private by default, so "Just for me" needs nothing.
 */

const PENDING_KEY = (workspaceId) => `mcpe_welcome_visibility:${workspaceId}`;
const PENDING_TTL_MS = 60 * 60 * 1000;
const FEATURED = ['claude', 'chatgpt'];

function readPending(workspaceId) {
  try {
    const raw = window.localStorage.getItem(PENDING_KEY(workspaceId));
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (!value || typeof value.at !== 'number' || Date.now() - value.at > PENDING_TTL_MS) return null;
    return value;
  } catch {
    return null;
  }
}

function writePending(workspaceId, value) {
  try {
    if (value) window.localStorage.setItem(PENDING_KEY(workspaceId), JSON.stringify(value));
    else window.localStorage.removeItem(PENDING_KEY(workspaceId));
  } catch {
    /* storage unavailable: the choice is still offered after connecting */
  }
}

async function patchVisibility(inboxId, visibility) {
  const res = await fetch(`/api/inboxes/${inboxId}/visibility`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ visibility }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.visibility !== visibility) throw new Error('save');
  return data.visibility;
}

function Tick({ done, num }) {
  return (
    <span
      aria-hidden="true"
      style={{
        flexShrink: 0, width: 22, height: 22, borderRadius: 999,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 11.5, fontWeight: 600,
        background: done ? 'var(--brand)' : 'var(--bg-surface)',
        color: done ? '#fff' : 'var(--fg-3)',
        border: done ? '1px solid var(--brand)' : '1px solid var(--border-1)',
      }}
    >
      {done ? <Icon name="check" size={13} /> : num}
    </span>
  );
}

const descStyle = { fontSize: 12.5, color: 'var(--fg-3)', marginTop: 2, lineHeight: 1.5 };
const listStyle = { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 };
const mailboxRow = {
  display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12,
  padding: '8px 10px', background: 'var(--bg-surface)', border: '1px solid var(--border-1)',
  borderRadius: 8, fontSize: 13, color: 'var(--fg-1)',
};

/** Just for me / For the workspace, as two choices with what each means. */
function VisibilityChoice({ name, value, onChange, disabled, workspaceName, t }) {
  const options = [
    { v: 'private', title: t('welcome.mailboxJustMe'), desc: t('welcome.mailboxJustMeDesc') },
    { v: 'company', title: t('welcome.mailboxWorkspace'), desc: t('welcome.mailboxWorkspaceDesc', { workspace: workspaceName }) },
  ];
  return (
    <div role="radiogroup" aria-label={t('welcome.mailboxChoiceLabel')} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8 }}>
      {options.map((o) => {
        const selected = value === o.v;
        return (
          <label
            key={o.v}
            data-visibility-option={o.v}
            style={{
              display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 12px', cursor: disabled ? 'default' : 'pointer',
              background: 'var(--bg-surface)', borderRadius: 10,
              border: `1px solid ${selected ? 'var(--brand)' : 'var(--border-1)'}`,
            }}
          >
            <input
              type="radio"
              name={name}
              value={o.v}
              checked={selected}
              disabled={disabled}
              onChange={() => onChange(o.v)}
              style={{ marginTop: 3, accentColor: 'var(--brand)' }}
            />
            <span style={{ minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 13, fontWeight: 600, color: 'var(--fg-1)' }}>{o.title}</span>
              <span style={{ display: 'block', fontSize: 12, color: 'var(--fg-3)', lineHeight: 1.5, marginTop: 2 }}>{o.desc}</span>
            </span>
          </label>
        );
      })}
    </div>
  );
}

/** A mailbox this person connected, with the choice applied to it live. */
function OwnMailboxRow({ inbox, workspaceName, onVisibilityChanged, t }) {
  const saved = inbox.visibility === 'company' ? 'company' : 'private';
  // The choice being saved; the row's own visibility once it is saved.
  const [pending, setPending] = useState(null);
  const [error, setError] = useState(false);
  const value = pending ?? saved;
  const change = async (next) => {
    if (next === value || pending) return;
    setPending(next);
    setError(false);
    try {
      const result = await patchVisibility(inbox.id, next);
      onVisibilityChanged?.(inbox.id, result);
    } catch {
      setError(true);
    } finally {
      setPending(null);
    }
  };
  return (
    <li data-own-mailbox={inbox.id} style={{ display: 'grid', gap: 8 }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--fg-1)' }}>{inbox.address ?? inbox.email_address ?? ''}</div>
      <VisibilityChoice name={`welcome-vis-${inbox.id}`} value={value} onChange={change} disabled={Boolean(pending)} workspaceName={workspaceName} t={t} />
      {error && <div role="alert" style={{ fontSize: 12, color: 'var(--red-700)' }}>{t('welcome.mailboxSaveError')}</div>}
    </li>
  );
}

export function WelcomeChecklist({
  workspaceId,
  myInboxAccess = {},
  workspaceName,
  userRole,
  currentUserId,
  inboxes = [],
  mcpUrl,
  onConnect,
  onGoToKeys,
  onVisibilityChanged,
  onVisibleChange,
  onFirstCall,
  initialFacts,
  pollMs = FIRST_CALL_POLL_MS,
  pollMaxMs = FIRST_CALL_POLL_MAX_MS,
}) {
  const t = useTranslations('dashboard');
  const skip = !workspaceId || !currentUserId || userRole === 'owner';
  // The server already read the facts (null or { eligible: false }: no card).
  const serverRead = initialFacts !== undefined;
  const [facts, setFacts] = useState(() => (
    serverRead && !skip && initialFacts?.eligible === true && initialFacts.workspaceId === workspaceId ? initialFacts : null
  ));
  const [flags, setFlags] = useState(() => facts?.flags ?? {});
  const [closed, setClosed] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [choice, setChoice] = useState('private');
  const [activeClient, setActiveClient] = useState(null);
  const [pickedClient, setPickedClient] = useState(null);
  const [showAllClients, setShowAllClients] = useState(false);
  const nameOf = useClientName();
  const [pollStopped, setPollStopped] = useState(false);
  // Everything already done when the data first arrived: nothing to show.
  const [doneAtLoad, setDoneAtLoad] = useState(() => (
    facts
      ? !welcomeShowsAtLoad(facts, {
          workspaceId,
          ownInboxCount: (inboxes ?? []).filter((i) => (i.ownerUserId ?? i.owner_user_id) === currentUserId).length,
        })
      : null
  ));
  // The latest mailboxes, for the fetch callback below.
  const inboxesRef = useRef(inboxes);
  useEffect(() => { inboxesRef.current = inboxes; }, [inboxes]);
  const onFirstCallRef = useRef(onFirstCall);
  useEffect(() => { onFirstCallRef.current = onFirstCall; }, [onFirstCall]);

  const name = facts?.workspaceName || workspaceName || '';
  const role = facts?.role ?? userRole;
  const own = (inboxes ?? []).filter((i) => (i.ownerUserId ?? i.owner_user_id) === currentUserId);
  // Company mailboxes this person can open, each at their own level (MCPE-3).
  // Their own company mailbox is step 2, not "shared with you".
  const ownIds = new Set(own.map((i) => i.id));
  // Only what works now: a company mailbox still being connected is not a step.
  const shared = myReach(currentUserId, inboxes, myInboxAccess).shared.filter((m) => !ownIds.has(m.id) && !m.pending);
  const access = shared.length === 0 || shared.some((m) => m.access === 'send') ? 'send' : 'read';

  const state = facts
    ? welcomeSteps({ flags, role, ownInboxCount: own.length, aiConnected: facts.aiConnected === true, firstCallAt: facts.firstCallAt ?? null })
    : null;
  const visible = Boolean(state) && !closed && doneAtLoad === false;
  const firstOpen = state?.steps.find((s) => !s.done)?.id ?? null;
  const current = openId ?? firstOpen;
  const aiStep = state?.steps.find((s) => s.id === 'ai') ?? null;
  const polling = Boolean(visible && aiStep && !aiStep.done && current === 'ai' && !pollStopped);

  useEffect(() => { onVisibleChange?.(visible); }, [visible, onVisibleChange]);

  useEffect(() => {
    if (skip || serverRead) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/onboarding/welcome', { cache: 'no-store' });
        if (!res.ok) return;
        const body = await res.json();
        if (cancelled || body?.eligible !== true || body.workspaceId !== workspaceId) return;
        const ownCount = (inboxesRef.current ?? []).filter((i) => (i.ownerUserId ?? i.owner_user_id) === currentUserId).length;
        const atLoad = welcomeSteps({ flags: body.flags ?? {}, role: body.role, ownInboxCount: ownCount, aiConnected: body.aiConnected === true, firstCallAt: body.firstCallAt ?? null });
        setFacts(body);
        setFlags(body.flags ?? {});
        setDoneAtLoad(atLoad.allDone);
      } catch {
        /* optional card: no data, no card */
      }
    })();
    return () => { cancelled = true; };
  }, [skip, serverRead, workspaceId, currentUserId]);

  // Waiting for the first call: re-read the route while the step is open.
  useEffect(() => {
    if (!polling) return undefined;
    const started = Date.now();
    let loop = null;
    const poll = async () => {
      if (Date.now() - started >= pollMaxMs) {
        loop?.stop();
        setPollStopped(true);
        return;
      }
      try {
        const res = await fetch('/api/onboarding/welcome', { cache: 'no-store' });
        if (!res.ok) return;
        const body = await res.json();
        if (body?.eligible === true && body.workspaceId === workspaceId) {
          setFacts((prev) => ({ ...prev, aiConnected: body.aiConnected, firstCallAt: body.firstCallAt }));
          // The first call just landed: the Overview's call counts were read
          // before it, so ask the page to read them again.
          if (body.firstCallAt) onFirstCallRef.current?.();
        }
      } catch {
        /* try again next tick */
      }
    };
    loop = startVisiblePoll({ poll, intervalMs: () => pollMs, immediate: false });
    return () => loop.stop();
  }, [polling, pollMs, pollMaxMs, workspaceId]);

  // A "For the workspace" choice made before an OAuth connect: apply it to the
  // mailbox that came back.
  const ownKey = own.map((i) => `${i.id}:${i.visibility}`).join(',');
  useEffect(() => {
    if (skip || !workspaceId) return;
    const pending = readPending(workspaceId);
    const ids = inboxesAwaitingCompanyChoice(pending, own);
    if (ids.length === 0) return;
    writePending(workspaceId, null);
    for (const id of ids) {
      patchVisibility(id, 'company').then((v) => onVisibilityChanged?.(id, v)).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skip, workspaceId, ownKey]);

  if (!visible) return null;

  const save = (action) => {
    fetch('/api/onboarding/welcome', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    }).catch(() => {});
  };
  const mark = (action, patch) => {
    setFlags((f) => ({ ...f, ...patch }));
    setOpenId(null);
    save(action);
  };
  const dismiss = () => {
    setClosed(true);
    save('dismiss');
  };
  const connectMailbox = () => {
    writePending(workspaceId, choice === 'company' ? { choice, before: own.map((i) => i.id), at: Date.now() } : null);
    onConnect?.('other');
  };
  const pickClient = (c) => {
    setPickedClient(c.k);
    setActiveClient(c);
  };

  const clients = showAllClients ? MCP_CLIENTS : MCP_CLIENTS.filter((c) => FEATURED.includes(c.k));
  const toggleKey = clientToggleKey(pickedClient);
  const total = state.steps.length;

  const header = (step, index, title, summary) => {
    const isOpen = current === step.id;
    return (
      <button
        type="button"
        onClick={() => setOpenId(isOpen ? '__none' : step.id)}
        aria-expanded={isOpen}
        style={{ display: 'flex', alignItems: 'flex-start', gap: 12, width: '100%', background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left', font: 'inherit' }}
      >
        <Tick done={step.done} num={index + 1} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 13.5, fontWeight: 600, color: step.done ? 'var(--fg-3)' : 'var(--fg-1)' }}>{title}</span>
          {summary && !isOpen ? <span style={{ display: 'block', ...descStyle }}>{summary}</span> : null}
        </span>
      </button>
    );
  };

  const rowStyle = (step) => ({
    display: 'flex', flexDirection: 'column', gap: 12, padding: '12px 14px',
    background: 'var(--bg-sunken)', borderRadius: 10, border: '1px solid var(--border-1)',
    opacity: step.done && current !== step.id ? 0.7 : 1,
  });
  // Step bodies line up under the step title (.welcome-step-body in
  // dashboard.css; flush on phones, where the indent squeezed the rows).

  return (
    <div className="card" style={{ marginBottom: 14 }} data-welcome-checklist data-all-done={String(state.allDone)}>
      <div className="card-h">
        <div>
          <div className="title">{t('welcome.title', { workspace: name })}</div>
          <div className="sub" data-welcome-progress>
            {state.allDone ? t('welcome.allDone') : t('welcome.progress', { done: state.doneCount, total })}
          </div>
        </div>
        <div className="grow"></div>
        {state.allDone ? <Badge tone="live" dot="live">{t('guide.ready')}</Badge> : null}
        <Btn variant="ghost" size="sm" onClick={dismiss}>{state.allDone ? t('welcome.close') : t('welcome.dismiss')}</Btn>
      </div>
      <div className="welcome-steps">
        {state.steps.map((step, index) => {
          const isOpen = current === step.id;
          if (step.id === 'access') {
            return (
              <div key={step.id} data-step="access" data-done={String(step.done)} style={rowStyle(step)}>
                {header(step, index, t('welcome.accessTitle'), t('welcome.accessSummary', { count: shared.length }))}
                {isOpen && (
                  <div className="welcome-step-body">
                    <div style={descStyle}>
                      {access === 'send' ? t('welcome.accessDescSend', { workspace: name }) : t('welcome.accessDescRead', { workspace: name })}
                    </div>
                    {shared.length === 0 ? (
                      <div style={{ fontSize: 13, color: 'var(--fg-3)' }}>{t('welcome.accessNone')}</div>
                    ) : (
                      <ul style={listStyle} data-shared-mailboxes>
                        {shared.map((m) => (
                          <li key={m.id} style={mailboxRow}>
                            <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{m.email}</span>
                            <AccessBadge access={m.access} />
                          </li>
                        ))}
                      </ul>
                    )}
                    <div style={descStyle}>{t('welcome.accessPrivateNote')}</div>
                    {!step.done && (
                      <div>
                        <Btn variant="primary" size="sm" onClick={() => mark('access_seen', { accessSeen: true })}>{t('welcome.accessGotIt')}</Btn>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          }
          if (step.id === 'mailbox') {
            const summary = step.state === 'done'
              ? own.map((i) => i.address ?? i.email_address).join(', ')
              : step.state === 'skipped' ? t('welcome.mailboxSkipped') : t('welcome.mailboxDesc');
            return (
              <div key={step.id} data-step="mailbox" data-done={String(step.done)} data-state={step.state} style={rowStyle(step)}>
                {header(step, index, t('welcome.mailboxTitle'), summary)}
                {isOpen && (
                  <div className="welcome-step-body">
                    {own.length > 0 ? (
                      <>
                        <div style={descStyle}>{t('welcome.mailboxDone')}</div>
                        <ul style={{ ...listStyle, gap: 12 }}>
                          {own.map((i) => (
                            <OwnMailboxRow key={i.id} inbox={i} workspaceName={name} onVisibilityChanged={onVisibilityChanged} t={t} />
                          ))}
                        </ul>
                      </>
                    ) : (
                      <>
                        <div style={descStyle}>{step.state === 'skipped' ? t('welcome.mailboxSkipped') : t('welcome.mailboxDesc')}</div>
                        <VisibilityChoice name="welcome-vis-new" value={choice} onChange={setChoice} workspaceName={name} t={t} />
                        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                          <Btn variant="primary" size="sm" icon="plus" onClick={connectMailbox}>{t('welcome.mailboxConnect')}</Btn>
                          {step.state !== 'skipped' && (
                            <button
                              type="button"
                              data-skip-mailbox
                              onClick={() => mark('skip_mailbox', { mailboxSkipped: true })}
                              style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', font: 'inherit', fontSize: 12.5, color: 'var(--fg-3)', textDecoration: 'underline', textUnderlineOffset: 3 }}
                            >
                              {t('welcome.mailboxSkip')}
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          }
          // ai
          const status = step.state === 'done' ? t('welcome.aiDone') : step.state === 'waiting' ? t('welcome.aiConnected') : t('welcome.aiWaitingConnect');
          return (
            <div key={step.id} data-step="ai" data-done={String(step.done)} data-state={step.state} style={rowStyle(step)}>
              {header(step, index, t('welcome.aiTitle'), step.done ? t('welcome.aiDone') : t('welcome.aiDesc', { workspace: name }))}
              {isOpen && (
                <div className="welcome-step-body">
                  {!step.done && <div style={descStyle}>{t('welcome.aiDesc', { workspace: name })}</div>}
                  {!step.done && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
                      {clients.map((c) => (
                        <button
                          key={c.k}
                          type="button"
                          data-welcome-client={c.k}
                          aria-pressed={pickedClient === c.k}
                          onClick={() => pickClient(c)}
                          style={{
                            display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px',
                            background: 'var(--bg-surface)', border: `1px solid ${pickedClient === c.k ? 'var(--brand)' : 'var(--border-1)'}`,
                            borderRadius: 10, cursor: 'pointer', textAlign: 'left', font: 'inherit',
                          }}
                        >
                          <ClientLogo color={c.color} logo={c.logo} letter={nameOf(c)[0]} size={30} />
                          <span style={{ minWidth: 0, fontSize: 13, fontWeight: 600, color: 'var(--fg-1)' }}>{nameOf(c)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {!step.done && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowAllClients((v) => !v)}
                        style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', font: 'inherit', fontSize: 12.5, color: 'var(--fg-3)', textDecoration: 'underline', textUnderlineOffset: 3 }}
                      >
                        {showAllClients ? t('welcome.aiFewerApps') : t('welcome.aiOtherApps')}
                      </button>
                    </div>
                  )}
                  <div role="status" data-ai-status={step.state} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, color: step.done ? 'var(--mint-600)' : 'var(--fg-2)', lineHeight: 1.5 }}>
                    <Icon name={step.done ? 'check' : 'refresh'} size={13} color={step.done ? 'var(--mint-600)' : 'var(--fg-3)'} />
                    <span>{pollStopped && !step.done ? t('welcome.aiStopped') : status}</span>
                  </div>
                  {step.state === 'waiting' && (
                    <>
                      <ul style={{ ...listStyle }}>
                        {FIRST_CALL_PROMPT_KEYS.map((k) => <FirstCallPrompt key={k} text={t(k)} client={pickedClient} />)}
                      </ul>
                      {toggleKey ? <div style={descStyle}>{t(toggleKey)}</div> : null}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {activeClient ? (
        <ClientGuideModal
          client={activeClient}
          mcpUrl={mcpUrl}
          onClose={() => setActiveClient(null)}
          onGoToKeys={onGoToKeys}
          canCheckConnection={false}
        />
      ) : null}
    </div>
  );
}
