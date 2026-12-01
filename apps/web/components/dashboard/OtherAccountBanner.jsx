'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { switchAccount } from '@/lib/auth/switch-account';

/**
 * One person, one account (Linear MCPE-16). Two notices, both one amber line.
 *
 * OtherAccountBanner: another MCPEmails account this person provably owns
 * (src/lib/accounts/other-accounts.ts and the migration
 * 20261201200000_one_account_lookups.sql hold the matching rule). It names the
 * other account only by a masked sign-in address and says what it holds, so a
 * held send, a paid plan or a mailbox in "the other account" can be found from
 * this one. Two ways out: sign in there, or link sign-in methods in Settings so
 * the next sign-in lands in one account.
 *
 * ConnectedElsewhereNotice: on the Inboxes page, the person's own mailboxes
 * that are also connected in an account they are not a member of. Whose is
 * never said.
 *
 * Both can be dismissed in this browser; a new fact (another address, another
 * count) shows again.
 */

const DISMISS_PREFIX = 'mcpe.otherAccount.dismissed:';

function readDismissed(key) {
  try { return window.localStorage.getItem(DISMISS_PREFIX + key) === '1'; } catch { return false; }
}
function writeDismissed(key) {
  try { window.localStorage.setItem(DISMISS_PREFIX + key, '1'); } catch { /* private mode */ }
}

/** The key a dismissal is remembered under: changes when what is said changes. */
export function otherAccountDismissKey(notice) {
  if (!notice) return null;
  if (notice.kind === 'login_connected') return 'login_connected';
  return `owned:${notice.maskedEmail}:${notice.mailboxes}:${notice.paid ? 1 : 0}:${notice.held}`;
}

/**
 * The message key and values for a notice. Pure, for the test.
 * @returns {{ key: string, values: Record<string, string | number> } | null}
 */
export function otherAccountMessage(notice) {
  if (!notice) return null;
  if (notice.kind === 'login_connected') return { key: 'app.otherAccountLoginConnected', values: {} };
  if (notice.kind !== 'owned' || typeof notice.maskedEmail !== 'string') return null;
  const values = { email: notice.maskedEmail, mailboxes: notice.mailboxes, held: notice.held };
  if (notice.held > 0) return { key: notice.paid ? 'app.otherAccountHeldPaid' : 'app.otherAccountHeld', values };
  return { key: notice.paid ? 'app.otherAccountPaid' : 'app.otherAccountMailboxes', values };
}

function AmberLine({ testId, text, children, onDismiss, dismissLabel }) {
  return (
    <div style={{ padding: '16px 32px 0' }}>
      <div
        role="status"
        data-testid={testId}
        style={{
          background: 'var(--amber-50)',
          border: '1px solid var(--amber-200)',
          borderRadius: 10,
          padding: '10px 16px',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ flex: 1, minWidth: 200, fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--amber-800)' }}>
          {text}
        </div>
        {children}
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDismiss} aria-label={dismissLabel} title={dismissLabel}>
          ×
        </button>
      </div>
    </div>
  );
}

/** @param {{ notice: import('@/lib/accounts/other-accounts').OtherAccountNotice | null }} props */
export function OtherAccountBanner({ notice }) {
  const tr = useTranslations('dashboardChrome');
  const dismissKey = otherAccountDismissKey(notice);
  // Hidden until the browser says it was not dismissed, so a dismissed line
  // never flashes on load.
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHidden(dismissKey ? readDismissed(dismissKey) : true);
  }, [dismissKey]);

  const message = otherAccountMessage(notice);
  if (!message || hidden) return null;

  return (
    <AmberLine
      testId="other-account-banner"
      text={tr(message.key, message.values)}
      dismissLabel={tr('app.otherAccountDismiss')}
      onDismiss={() => { writeDismissed(dismissKey); setHidden(true); }}
    >
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => { switchAccount('/dashboard'); }}>
        {tr('app.otherAccountSignInThere')}
      </button>
      <a className="btn btn-ghost btn-sm" href="/dashboard/settings#sign-in-methods">
        {tr('app.otherAccountLink')}
      </a>
    </AmberLine>
  );
}

/**
 * @param {{ inboxes: Array<{ id: string, address?: string, connectedElsewhere?: boolean }> }} props
 */
export function ConnectedElsewhereNotice({ inboxes }) {
  const tr = useTranslations('dashboardChrome');
  const flagged = (inboxes ?? []).filter((ib) => ib?.connectedElsewhere === true && typeof ib.address === 'string');
  const dismissKey = flagged.length ? `elsewhere:${flagged.map((ib) => ib.id).sort().join(',')}` : null;
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHidden(dismissKey ? readDismissed(dismissKey) : true);
  }, [dismissKey]);

  if (!dismissKey || hidden) return null;
  const text = flagged.length === 1
    ? tr('app.inboxConnectedElsewhere', { address: flagged[0].address })
    : tr('app.inboxesConnectedElsewhere', { count: flagged.length });

  return (
    <AmberLine
      testId="inbox-elsewhere-notice"
      text={text}
      dismissLabel={tr('app.otherAccountDismiss')}
      onDismiss={() => { writeDismissed(dismissKey); setHidden(true); }}
    >
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => { switchAccount('/dashboard/inboxes'); }}>
        {tr('app.switchAccount')}
      </button>
    </AmberLine>
  );
}
