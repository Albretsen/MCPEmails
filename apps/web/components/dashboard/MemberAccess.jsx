'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Btn } from '../Primitives';
import {
  companyMailboxes,
  myReach,
  ownershipCandidates,
  reachForMember,
  whoCanReach,
} from './member-access.mjs';

/**
 * Members page: who can reach which mailbox (MCPE-5) and handing over
 * ownership (MCPE-6). Pure presentation over member-access.mjs.
 */

const RICH = { b: (chunks) => <strong>{chunks}</strong> };

const nameOf = (m) => m?.displayName || m?.email || '';

export function AccessBadge({ access }) {
  const t = useTranslations('dashboard');
  const send = access === 'send';
  return (
    <span
      data-access={access}
      style={{
        display: 'inline-block',
        padding: '2px 9px',
        borderRadius: 20,
        fontSize: 12,
        fontWeight: 600,
        whiteSpace: 'nowrap',
        background: send ? 'var(--live-soft)' : 'var(--bg-sunken)',
        color: send ? 'var(--mint-600)' : 'var(--fg-2)',
      }}
    >
      {send ? t('members.access.canSend') : t('members.access.canRead')}
    </span>
  );
}

function Dialog({ id, title, onClose, children, width = 460 }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  // Escape closes; focus moves into the dialog on open and back to the
  // control that opened it on close. Runs once per dialog, not per render.
  useEffect(() => {
    const opener = document.activeElement;
    ref.current?.querySelector('button, select, [href], input')?.focus();
    const onKey = (e) => { if (e.key === 'Escape') closeRef.current?.(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (opener && typeof opener.focus === 'function' && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <div className="scrim" onClick={onClose}>
      <div
        ref={ref}
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{ width }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
      >
        <div className="modal-h">
          <h2 id={id}>{title}</h2>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

const listStyle = { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 };
const rowStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 12,
  padding: '8px 10px',
  border: '1px solid var(--border-1)',
  borderRadius: 8,
  fontSize: 13.5,
  color: 'var(--fg-1)',
};
const subHeading = { margin: '4px 0 6px', fontSize: 12, fontWeight: 600, color: 'var(--fg-3)', textTransform: 'uppercase', letterSpacing: '.04em' };
const note = { margin: '10px 0 0', fontSize: 12.5, color: 'var(--fg-3)', lineHeight: 1.55 };

/** Plain words for each role, shown where roles are picked. */
export function RolesGuide() {
  const t = useTranslations('dashboard');
  const roles = ['owner', 'admin', 'member', 'viewer'];
  const label = { owner: 'roleOwner', admin: 'roleAdmin', member: 'roleMember', viewer: 'roleViewer' };
  return (
    <div className="card" style={{ marginBottom: 16 }} data-testid="roles-guide">
      <div className="card-h">
        <div>
          <div className="title">{t('members.roles.title')}</div>
          <div className="sub">{t('members.roles.sub')}</div>
        </div>
      </div>
      <div className="card-body" style={{ display: 'grid', gap: 8 }}>
        {roles.map((r) => (
          <div key={r} style={{ display: 'flex', gap: 10, fontSize: 13.5, lineHeight: 1.5 }}>
            <strong style={{ minWidth: 64, color: 'var(--fg-1)' }}>{t(`members.${label[r]}`)}</strong>
            <span style={{ color: 'var(--fg-2)' }}>{t(`members.roles.${r}`)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The "Can reach" cell in the member table (owners and admins). */
export function ReachCell({ member, inboxes, hiddenInboxes, onOpen }) {
  const t = useTranslations('dashboard');
  const reach = reachForMember(member, inboxes, hiddenInboxes);
  return (
    <button
      type="button"
      className="link-btn"
      onClick={() => onOpen(member)}
      aria-label={t('members.access.reachOfAria', { name: nameOf(member) })}
      style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left', color: 'var(--fg-1)', font: 'inherit', display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, minWidth: 150 }}
    >
      <span style={{ fontSize: 13, textDecoration: 'underline', textDecorationColor: 'var(--border-2, var(--border-1))', textUnderlineOffset: 3 }}>
        {t('members.access.reachSummary', { company: reach.company.length, personal: reach.personalCount })}
      </span>
      <AccessBadge access={reach.access} />
    </button>
  );
}

/** "What can Kari reach?" */
export function MemberReachDialog({ member, inboxes, hiddenInboxes, currentUserId, onClose }) {
  const t = useTranslations('dashboard');
  const reach = reachForMember(member, inboxes, hiddenInboxes);
  const name = nameOf(member);
  const isMe = Boolean(currentUserId) && member?.userId === currentUserId;
  return (
    <Dialog id="member-reach-title" title={t('members.access.memberTitle', { name })} onClose={onClose}>
      <div style={subHeading}>{t('members.access.companyHeading')}</div>
      {reach.company.length === 0 ? (
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--fg-3)' }}>{t('members.access.noCompany')}</p>
      ) : (
        <ul style={listStyle}>
          {reach.company.map((m) => (
            <li key={m.id} style={rowStyle}>
              <span>{m.email}</span>
              <AccessBadge access={m.access} />
            </li>
          ))}
        </ul>
      )}
      <div style={{ ...subHeading, marginTop: 14 }}>{t('members.access.personalHeading')}</div>
      <p style={{ margin: 0, fontSize: 13.5, color: 'var(--fg-2)', lineHeight: 1.55 }}>
        {isMe
          ? t('members.access.personalCountSelf', { count: reach.personalCount })
          : t('members.access.personalCount', { count: reach.personalCount, name })}
      </p>
      <p style={note}>{t('members.access.narrowNote')}</p>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
        <Btn variant="secondary" onClick={onClose}>{t('members.access.close')}</Btn>
      </div>
    </Dialog>
  );
}

/** "Who can send from support@?" */
export function MailboxReachDialog({ mailbox, members, onClose }) {
  const t = useTranslations('dashboard');
  const who = whoCanReach(members);
  const people = (list) => (
    <ul style={listStyle}>
      {list.map((m) => (
        <li key={m.userId} style={rowStyle}>
          <span>
            {nameOf(m)}
            {m.displayName && <span style={{ marginLeft: 6, fontSize: 12, color: 'var(--fg-3)' }}>{m.email}</span>}
          </span>
          <span style={{ fontSize: 12, color: 'var(--fg-3)' }}>{t(`members.role${m.role[0].toUpperCase()}${m.role.slice(1)}`)}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <Dialog id="mailbox-reach-title" title={t('members.access.mailboxTitle', { mailbox: mailbox.email })} onClose={onClose}>
      <div style={subHeading}>{t('members.access.canSendHeading', { count: who.send.length })}</div>
      {who.send.length ? people(who.send) : <p style={{ margin: 0, fontSize: 13.5, color: 'var(--fg-3)' }}>{t('members.access.nobody')}</p>}
      <div style={{ ...subHeading, marginTop: 14 }}>{t('members.access.canReadHeading', { count: who.read.length })}</div>
      {who.read.length ? people(who.read) : <p style={{ margin: 0, fontSize: 13.5, color: 'var(--fg-3)' }}>{t('members.access.nobody')}</p>}
      <p style={note}>{t('members.access.companyNote')}</p>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
        <Btn variant="secondary" onClick={onClose}>{t('members.access.close')}</Btn>
      </div>
    </Dialog>
  );
}

/** Owners and admins: every company mailbox and who can use it. */
export function CompanyMailboxesCard({ inboxes, hiddenInboxes, members, onOpenMailbox }) {
  const t = useTranslations('dashboard');
  const mailboxes = companyMailboxes(inboxes);
  const who = whoCanReach(members);
  const personalTotal = (inboxes ?? []).filter((i) => i.visibility === 'private').length + (hiddenInboxes ?? []).length;
  return (
    <div className="card" style={{ marginBottom: 16 }} data-testid="company-mailboxes">
      <div className="card-h">
        <div>
          <div className="title">{t('members.access.companyTitle')}</div>
          <div className="sub">{t('members.access.companySub', { personal: personalTotal })}</div>
        </div>
      </div>
      {mailboxes.length === 0 ? (
        <div className="card-body" style={{ fontSize: 13.5, color: 'var(--fg-3)' }}>{t('members.access.noCompanyAdmin')}</div>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>{t('members.access.colMailbox')}</th>
                <th>{t('members.access.colWho')}</th>
              </tr>
            </thead>
            <tbody>
              {mailboxes.map((m) => (
                <tr key={m.id}>
                  <td style={{ fontWeight: 500, color: 'var(--fg-1)' }}>{m.email}</td>
                  <td>
                    <button
                      type="button"
                      onClick={() => onOpenMailbox(m)}
                      aria-label={t('members.access.whoAria', { mailbox: m.email })}
                      style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', font: 'inherit', color: 'var(--fg-1)', textDecoration: 'underline', textDecorationColor: 'var(--border-2, var(--border-1))', textUnderlineOffset: 3, fontSize: 13 }}
                    >
                      {t('members.access.whoSummary', { send: who.send.length, read: who.read.length })}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Members and viewers: exactly what is theirs and what is shared with them. */
export function MyAccessCard({ currentUserId, role, inboxes }) {
  const t = useTranslations('dashboard');
  const mine = myReach(currentUserId, role, inboxes);
  const section = (heading, list, empty) => (
    <>
      <div style={subHeading}>{heading}</div>
      {list.length === 0 ? (
        <p style={{ margin: '0 0 10px', fontSize: 13.5, color: 'var(--fg-3)' }}>{empty}</p>
      ) : (
        <ul style={{ ...listStyle, marginBottom: 12 }}>
          {list.map((m) => (
            <li key={m.id} style={rowStyle}>
              <span>{m.email}</span>
              <AccessBadge access={m.access} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
  return (
    <div className="card" style={{ marginBottom: 16 }} data-testid="my-access">
      <div className="card-h">
        <div>
          <div className="title">{t('members.access.myTitle')}</div>
          <div className="sub">{t('members.access.mySub')}</div>
        </div>
      </div>
      <div className="card-body">
        {section(t('members.access.sharedHeading'), mine.shared, t('members.access.noShared'))}
        {section(t('members.access.ownHeading'), mine.own, t('members.access.noOwn'))}
        <p style={{ ...note, marginTop: 0 }}>{t('members.access.narrowNote')}</p>
      </div>
    </div>
  );
}

/** Owner only: hand the workspace to another member. */
export function OwnershipCard({ members, currentUserId, onTransfer }) {
  const t = useTranslations('dashboard');
  const candidates = ownershipCandidates(members, currentUserId);
  const [pick, setPick] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const chosen = candidates.find((m) => m.userId === pick) ?? null;

  const confirm = async () => {
    if (!chosen || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onTransfer(chosen.userId);
      setConfirming(false);
    } catch (err) {
      setError(err?.message ?? t('members.ownership.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card" style={{ marginTop: 16 }} data-testid="ownership-card">
      <div className="card-h">
        <div>
          <div className="title">{t('members.ownership.title')}</div>
          <div className="sub">{t('members.ownership.sub')}</div>
        </div>
      </div>
      <div className="card-body">
        {candidates.length === 0 ? (
          <div style={{ fontSize: 13.5, color: 'var(--fg-3)' }}>{t('members.ownership.noCandidates')}</div>
        ) : (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              className="input"
              aria-label={t('members.ownership.selectLabel')}
              value={pick}
              onChange={(e) => setPick(e.target.value)}
              style={{ width: 'auto', minWidth: 220, height: 'auto', padding: '8px 32px 8px 12px', border: '1px solid var(--border-1)', borderRadius: 8, fontSize: 13.5, background: 'var(--bg-input, var(--bg-card))', color: 'var(--fg-1)' }}
            >
              <option value="">{t('members.ownership.selectPlaceholder')}</option>
              {candidates.map((m) => (
                <option key={m.userId} value={m.userId}>{nameOf(m)}</option>
              ))}
            </select>
            <Btn variant="secondary" disabled={!chosen} onClick={() => setConfirming(true)}>
              {t('members.ownership.button')}
            </Btn>
          </div>
        )}
        {error && !confirming && (
          <div style={{ marginTop: 10, fontSize: 13, color: 'var(--red-600, #dc2626)' }}>{error}</div>
        )}
      </div>
      {confirming && chosen && (
        <Dialog id="transfer-ownership-title" title={t('members.ownership.dialogTitle')} onClose={() => { if (!busy) setConfirming(false); }} width={440}>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--fg-2)', lineHeight: 1.6 }}>
            {t.rich('members.ownership.dialogBody', { ...RICH, name: nameOf(chosen) })}
          </p>
          {error && <div style={{ marginTop: 10, fontSize: 13, color: 'var(--red-600, #dc2626)' }}>{error}</div>}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
            <Btn variant="secondary" onClick={() => setConfirming(false)} disabled={busy}>{t('members.cancel')}</Btn>
            <Btn variant="primary" onClick={confirm} disabled={busy}>
              {busy ? t('members.ownership.working') : t('members.ownership.confirm', { name: nameOf(chosen) })}
            </Btn>
          </div>
        </Dialog>
      )}
    </div>
  );
}
