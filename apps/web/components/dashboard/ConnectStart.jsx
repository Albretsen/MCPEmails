'use client';

import { useEffect, useRef, useState } from 'react';
import { Btn, Icon, ProviderLogo } from '../Primitives';
import { useSetupContinuation } from './SetupContinuation';
import { connectIntentStorage } from '@/lib/connect/intent-carry.mjs';
import { clearConnectResume, readConnectResume } from '@/lib/connect/resume';
import { addressIn, mailboxToCopy, noticeFor, ownAddress, sameServersHint, startByHand, startFor, startForCard, startLike } from '@/lib/connect/start';
import { emailDomain, providerNameIn } from '@/lib/email-providers/host-presets';
import { suggestAddress } from '@/lib/onboarding/address-typo';
import { takesAppPassword } from '@/lib/onboarding/app-password-format';
import { detectRemote } from '@/lib/onboarding/detect-remote';
import { detectFromAddress, detectionForChoice, isCompleteAddress } from '@/lib/onboarding/inbox-detect';

/**
 * The connect dialog's first screen: which mailbox?
 *
 * One address field, because the address is enough: the provider and its servers
 * are looked up from it, in the browser's table first, then on the server. Below
 * it a few buttons for people who look for a logo. Above both at most one
 * shortcut, with what the dialog already knows: the mailbox somebody did not
 * finish, or another address on a domain they have connected.
 *
 * lib/connect/start.ts decides what comes next; `onStart(start, way)` hands it
 * to ConnectModal, which draws the dialog and its title around this.
 */

/** On a touch screen, focus on a field opens the keyboard over half the dialog. */
export const hasMouse = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches === true;

/** Four logos cover most of the addresses people try. The rest is typed. */
const TILES = [
  { k: 'gmail', label: 'Gmail', subKey: 'connect.start.tile.gmail', logoKind: 'google' },
  { k: 'outlook', label: 'Outlook', subKey: 'connect.start.tile.outlook', logoKind: 'microsoft' },
  { k: 'yahoo', label: 'Yahoo', subKey: 'connect.start.tile.yahoo', logoKind: 'yahoo' },
  { k: 'icloud', label: 'iCloud', subKey: 'connect.start.tile.icloud', logoKind: 'icloud' },
];

const LOGO_BY_KIND = {
  gmail: 'google', google_workspace: 'google', outlook: 'microsoft', microsoft365: 'microsoft',
  yahoo: 'yahoo', aol: 'yahoo', icloud: 'icloud', zoho: 'zoho', yandex: 'yandex', fastmail: 'fastmail',
};

/** The provider's own colours, larger than ProviderLogo's 22px glyphs are drawn for. */
function Logo({ kind, size = 26 }) {
  const box = { width: size, height: size, 'aria-hidden': true };
  if (kind === 'google') {
    return (
      <svg {...box} viewBox="0 0 48 48">
        <path fill="#4285F4" d="M45.1 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.8c-.5 2.8-2.1 5.1-4.4 6.7v5.5h7.1c4.2-3.8 6.6-9.5 6.6-16.2z" />
        <path fill="#34A853" d="M24 46c5.9 0 10.9-2 14.5-5.3l-7.1-5.5c-2 1.3-4.5 2.1-7.4 2.1-5.7 0-10.5-3.9-12.3-9.1H4.3v5.7C7.9 41.1 15.4 46 24 46z" />
        <path fill="#FBBC05" d="M11.7 28.2c-.4-1.3-.7-2.7-.7-4.2s.3-2.9.7-4.2v-5.7H4.3C2.8 17.1 2 20.4 2 24s.8 6.9 2.3 9.9l7.4-5.7z" />
        <path fill="#EA4335" d="M24 10.7c3.2 0 6.1 1.1 8.4 3.3l6.3-6.3C34.9 4.2 29.9 2 24 2 15.4 2 7.9 6.9 4.3 14.1l7.4 5.7c1.8-5.2 6.6-9.1 12.3-9.1z" />
      </svg>
    );
  }
  if (kind === 'microsoft') {
    return (
      <svg {...box} viewBox="0 0 24 24">
        <path fill="#F25022" d="M2 2h9.5v9.5H2z" />
        <path fill="#7FBA00" d="M12.5 2H22v9.5h-9.5z" />
        <path fill="#00A4EF" d="M2 12.5h9.5V22H2z" />
        <path fill="#FFB900" d="M12.5 12.5H22V22h-9.5z" />
      </svg>
    );
  }
  if (kind === 'yahoo') {
    return (
      <svg {...box} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
        <rect x="1" y="1" width="22" height="22" rx="5" fill="#6001D2" stroke="none" />
        <path d="M5.5 8l4 5.6V18M13.5 8l-4 5.6M17.3 6.5l-.9 6.7" />
        <circle cx="16.2" cy="16.8" r="1.4" fill="#fff" stroke="none" />
      </svg>
    );
  }
  if (kind === 'icloud') {
    return (
      <svg {...box} viewBox="0 0 24 24">
        <path fill="#3B9BE3" d="M6.8 19h10.7a4 4 0 0 0 .5-7.97 5.6 5.6 0 0 0-10.7-1.9A4.95 4.95 0 0 0 6.8 19z" />
      </svg>
    );
  }
  return <ProviderLogo kind={kind} size={size} />;
}

function Or({ children }) {
  return <div className="connect-or">{children}</div>;
}

/** The one shortcut above the field: an unfinished mailbox wins over a second one. */
function shortcutFor(owner, inboxes, another) {
  let left = another ? null : readConnectResume(connectIntentStorage(), owner);
  if (left && inboxes.some(inbox => inbox.address.toLowerCase() === left.address)) {
    // Finished after all: by a sign-in that left the page, or on another computer.
    clearConnectResume(connectIntentStorage());
    left = null;
  }
  if (left) {
    const last = detectFromAddress(left.address)
      ?? (left.kind && left.kind !== 'imap' ? detectionForChoice(left.kind, left.address, null) : null);
    return { type: 'resume', address: left.address, reason: left.reason, last };
  }
  const inbox = mailboxToCopy(inboxes);
  if (!inbox) return null;
  const domain = emailDomain(inbox.address);
  return { type: 'same_domain', address: inbox.address, domain, like: startLike(`x@${domain}`, inbox) };
}

/**
 * @param {string|null} account - The address of the signed-in account.
 * @param {string|null} workspace - The id of the workspace they are in.
 * @param {object[]} inboxes - The dashboard's live inbox list, oldest first.
 * @param {string} [address] - The one they came Back from, to correct it.
 * @param {boolean} [another] - They asked for another mailbox than the unfinished one.
 * @param {object[]} [leadTiles] - Buttons that come before the four (the Chinese services, in Chinese).
 * @param {(start: import('@/lib/connect/start').ConnectStart, way: string) => void} onStart
 */
export function ConnectStart({ tr, locale, allowContinuation = false, account = null, workspace = null, inboxes = [], address = '', another = false, leadTiles = [], onStart, onCancel }) {
  // Read once: neither may change under somebody who is typing.
  const [shortcut, setShortcut] = useState(() => (address ? null : shortcutFor({ account, workspace }, inboxes, another)));
  const [freshStart] = useState(() => !address && !another && shortcut?.type !== 'resume');
  const [own] = useState(() => (address || another || inboxes.length > 0 || shortcut ? '' : ownAddress(account)));
  const [email, setEmail] = useState(address);
  const [localPart, setLocalPart] = useState('');
  // Which of the two fields has no address in it: 'field' | 'shortcut' | null.
  const [invalid, setInvalid] = useState(null);
  // The typed address a "Did you mean" is standing under.
  const [questioned, setQuestioned] = useState('');
  const [notice, setNotice] = useState(null);
  // Which control is waiting for the lookup: 'field' | 'shortcut' | null.
  const [waiting, setWaiting] = useState(null);
  const lookup = useRef(0);
  const bodyRef = useRef(null);
  const emailRef = useRef(null);
  const localRef = useRef(null);
  const typed = addressIn(email);
  const continuation = useSetupContinuation({
    surface: 'connect', inboxes, onConnected: onCancel,
    enabled: allowContinuation && freshStart && !email && !localPart && !waiting && !invalid && !notice,
  });

  // An answer that comes back after the screen, or the address, is gone.
  const dropLookup = () => {
    lookup.current += 1;
    setWaiting(null);
  };
  useEffect(() => () => { lookup.current += 1; }, []);

  // To the first thing to do.
  useEffect(() => {
    if (!hasMouse()) return;
    bodyRef.current?.querySelector('.connect-row :is(input, button)')?.focus();
  }, []);

  // The button they pressed can be gone now, or switched off while we look. Focus
  // stays in the dialog, or Escape and Tab stop working.
  useEffect(() => {
    const dialog = bodyRef.current?.closest('[role="dialog"]');
    const at = document.activeElement;
    if (dialog && (!dialog.contains(at) || at.disabled)) dialog.focus();
  }, [email, waiting, shortcut]);

  // Ask while they are still reaching for Continue, and the answer is there.
  useEffect(() => {
    const next = shortcut?.type === 'resume' && !typed ? shortcut.address : typed;
    const domain = isCompleteAddress(next) ? emailDomain(next) : '';
    if (!domain || detectFromAddress(next) || mailboxToCopy(inboxes, domain)) return undefined;
    const timer = setTimeout(() => { detectRemote(domain).catch(() => {}); }, 450);
    return () => clearTimeout(timer);
  }, [typed, shortcut, inboxes]);

  // Once the typing stops: gmail.co is on the way to gmail.com.
  useEffect(() => {
    if (!suggestAddress(typed)) return undefined;
    const timer = setTimeout(() => setQuestioned(typed), 600);
    return () => clearTimeout(timer);
  }, [typed]);
  const suggestion = questioned !== '' && questioned === typed ? suggestAddress(typed) : null;

  /** `last`: the provider they were at last time, for when nobody knows the domain. */
  const open = async (mailbox, way, from, last = null) => {
    setInvalid(null);
    setNotice(null);
    const copy = mailboxToCopy(inboxes, emailDomain(mailbox));
    if (copy) {
      onStart(startLike(mailbox, copy), way);
      return;
    }
    let detection = detectFromAddress(mailbox);
    if (!detection) {
      lookup.current += 1;
      const mine = lookup.current;
      setWaiting(from);
      // No answer is an answer: the form, to fill in by hand.
      detection = await detectRemote(emailDomain(mailbox)).catch(() => null);
      if (lookup.current !== mine) return;
      setWaiting(null);
      if (last && (detection?.source ?? 'none') === 'none') detection = last;
    }
    const unsupported = noticeFor(detection);
    if (unsupported) setNotice(unsupported);
    else onStart(startFor(mailbox, detection), way);
  };

  const submitEmail = (event) => {
    event.preventDefault();
    if (waiting) return;
    if (!isCompleteAddress(typed)) {
      setInvalid('field');
      emailRef.current?.focus();
      return;
    }
    // A slip nobody has been asked about yet. Continue again goes on with it.
    if (suggestAddress(typed) && questioned !== typed) {
      setQuestioned(typed);
      return;
    }
    open(typed, 'address', 'field');
  };

  const submitLocalPart = (event) => {
    event.preventDefault();
    if (waiting) return;
    const value = addressIn(localPart);
    // Somebody who writes the whole address means the whole address.
    const whole = value.includes('@');
    const mailbox = whole ? value : `${value}@${shortcut.domain}`;
    if (!isCompleteAddress(mailbox)) {
      setInvalid('shortcut');
      localRef.current?.focus();
      return;
    }
    open(mailbox, whole ? 'address' : 'same_domain', 'shortcut');
  };

  const type = (value) => {
    setEmail(value);
    setInvalid(null);
    setNotice(null);
    dropLookup();
  };
  const use = (mailbox, way) => {
    type(mailbox);
    open(mailbox, way, 'field');
  };
  /** Not that mailbox any more, today or tomorrow. */
  const forget = () => {
    clearConnectResume(connectIntentStorage());
    dropLookup();
    setNotice(null);
    setShortcut(shortcutFor({ account, workspace }, inboxes, true));
    if (hasMouse()) emailRef.current?.focus();
  };

  const resumeName = shortcut?.type === 'resume'
    ? providerNameIn(locale, shortcut.last?.label ?? '') || emailDomain(shortcut.address)
    : '';
  const resumeHint = shortcut?.reason === 'password'
    ? tr(takesAppPassword(shortcut.last?.kind) ? 'connect.start.resumeAppPassword' : 'connect.start.resumePassword', { provider: resumeName })
    : shortcut?.reason === 'unreachable' ? tr('connect.start.resumeUnreachable') : null;

  let line = shortcut ? null : tr('connect.start.ownDomain');
  if (waiting === 'field') line = tr('connect.start.lookingUp');
  if (suggestion && !waiting) {
    line = (
      <button type="button" className="connect-link" onClick={() => use(suggestion, 'address')}>
        {tr('connect.start.didYouMean', { address: suggestion })}
      </button>
    );
  }
  if (invalid === 'field') line = <span className="err-msg">{tr('connect.errorEmailRequired')}</span>;

  return (
    <>
    <div className="modal-body connect-start" ref={bodyRef} {...continuation.webActions}>
      {shortcut?.type === 'resume' && (
        <div className="connect-box">
          <div className="connect-box-title">
            {tr('connect.start.resumeTitle')}
            <button type="button" className="connect-forget" aria-label={`${tr('app.otherAccountDismiss')} ${shortcut.address}`} onClick={forget}>
              <Icon name="x" size={14} />
            </button>
          </div>
          <div className="connect-row">
            <div className="connect-address">
              <Logo kind={LOGO_BY_KIND[shortcut.last?.kind] ?? 'imap'} size={24} />
              <span>{shortcut.address}</span>
            </div>
            <Btn
              variant="primary"
              busy={waiting === 'shortcut'}
              aria-label={`${tr('connect.start.continue')} ${shortcut.address}`}
              onClick={() => open(shortcut.address, 'resume', 'shortcut', shortcut.last)}
            >
              {tr('connect.start.continue')}
            </Btn>
          </div>
          {resumeHint && <p className="connect-hint">{resumeHint}</p>}
        </div>
      )}
      {shortcut?.type === 'same_domain' && (
        <form className="connect-box" onSubmit={submitLocalPart} noValidate>
          <label className="connect-box-title" htmlFor="cm-start-local">{tr('connect.start.sameTitle', { domain: shortcut.domain })}</label>
          <div className="connect-row">
            <div className="input connect-affix">
              <input
                id="cm-start-local"
                ref={localRef}
                type="text"
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                name="mcpe-mailbox-name"
                autoComplete="off"
                placeholder={tr('connect.start.samePlaceholder')}
                value={localPart}
                onChange={(e) => { setLocalPart(e.target.value); setInvalid(null); setNotice(null); dropLookup(); }}
                aria-invalid={invalid === 'shortcut' || undefined}
                aria-describedby="cm-start-domain cm-start-same-hint"
              />
              <span id="cm-start-domain">@{shortcut.domain}</span>
            </div>
            <Btn type="submit" variant="primary" busy={waiting === 'shortcut'}>{tr('connect.start.continue')}</Btn>
          </div>
          <p className="connect-hint" id="cm-start-same-hint" role="status">
            {invalid === 'shortcut'
              ? <span className="err-msg">{tr('connect.errorEmailRequired')}</span>
              : shortcut.like.form
                ? tr(sameServersHint(shortcut.like), { address: shortcut.address })
                : tr(`connect.short.${shortcut.like.card}`)}
          </p>
        </form>
      )}
      {shortcut && <Or>{tr('connect.start.orOther')}</Or>}

      <form className="field" onSubmit={submitEmail} noValidate>
        <div className="connect-label">
          <label htmlFor="cm-start-email">{tr('connect.emailLabel')}</label>
          {own && typed !== own && (
            <button type="button" className="connect-link" onClick={() => use(own, 'signup_address')}>
              {tr('connect.start.useOwn', { address: own })}
            </button>
          )}
        </div>
        <div className="connect-row">
          <input
            id="cm-start-email"
            ref={emailRef}
            className="input"
            type="email"
            // Not a sign-in field for this site; see NOT_A_LOGIN_FIELD in ConnectModal.jsx.
            name="mcpe-mailbox-address"
            autoComplete="off"
            placeholder={tr('connect.start.placeholder')}
            value={email}
            onChange={(e) => type(e.target.value)}
            aria-invalid={invalid === 'field' || undefined}
            aria-describedby="cm-start-line"
          />
          <Btn type="submit" variant={shortcut ? 'secondary' : 'primary'} busy={waiting === 'field'}>{tr('connect.start.continue')}</Btn>
        </div>
        <div className="connect-hint" id="cm-start-line" role="status">{line}</div>
      </form>

      {/* There from the start: a screen reader reads what changes in it, not what arrives with it. */}
      <div className="connect-live" role="status">
        {notice && (
          <div className="connect-notice">
            {notice === 'proton' ? <><strong>{tr('connect.start.protonTitle')}</strong> {tr('connect.start.protonBody')}</> : tr('connect.microsoft365ChinaNotice')}
          </div>
        )}
      </div>

      {!shortcut && <Or>{tr('connect.start.orProvider')}</Or>}
      <div className="connect-tiles">
        {[...leadTiles, ...TILES].map(tile => (
          <button key={tile.k} type="button" className="connect-tile" onClick={() => onStart(startForCard(tile.k, typed), 'tile')}>
            <Logo kind={tile.logoKind} />
            <span className="pn">{tile.label ?? tr(tile.labelKey)}</span>
            <span className="ps">{tr(tile.subKey)}</span>
          </button>
        ))}
      </div>
      {continuation.control}
    </div>
    <div className="modal-foot connect-foot">
      <button type="button" className="connect-link" onClick={() => onStart(startByHand(typed), 'manual')}>
        {tr('connect.start.manual')}
      </button>
      <Btn variant="ghost" onClick={onCancel}>{tr('connect.cancel')}</Btn>
    </div>
    </>
  );
}
