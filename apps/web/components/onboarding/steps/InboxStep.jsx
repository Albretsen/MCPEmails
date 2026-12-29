'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useClosedGaps } from '../../i18n/useClosedGaps';
import { hasReusableInbox, stepAfterInbox } from '@/lib/onboarding/flow';
import { useSetupContinuation } from '../../dashboard/SetupContinuation';
import {
  CHINA_CHOICES,
  companyGuide,
  connectRequestFor,
  detectFromAddress,
  detectFromTable,
  detectionForChoice,
  detectionForStart,
  funnelProviderForKind,
  guideAfterRefusal,
  imapStartForChoice,
  imapStartFromSlug,
  isCompleteAddress,
  isMicrosoftKind,
  isUnsupportedKind,
  kindFromProviderSlug,
  panelGuide,
  serversFor,
} from '@/lib/onboarding/inbox-detect';
import { suggestAddress } from '@/lib/onboarding/address-typo';
import { detectRemote } from '@/lib/onboarding/detect-remote';
import { appPasswordFormatWarning, passwordForSubmit, takesAppPassword } from '@/lib/onboarding/app-password-format';
import { describeConnectFailure } from '@/lib/onboarding/connect-failure';
import { emailDomain, providerNameIn } from '@/lib/email-providers/host-presets';
import { connectIntentStorage } from '@/lib/connect/intent-carry.mjs';
import { clearConnectResume, rememberConnectResume, resumeReasonFor } from '@/lib/connect/resume';
import { inboxReused, postOnboardingAction } from '../onboarding-actions';
import { ProviderPanel } from './inbox/ProviderPanel';
import { ConnectProgress, ProofCard, FailurePanel } from './inbox/ConnectOutcome';
import { SECOND_INBOX_DASHBOARD_HREF } from '@/lib/onboarding/second-inbox.mjs';

/**
 * A3-A5: which inbox, the provider's steps, connecting, then proof.
 * Props: the panel contract in ./index.js.
 *
 *  A3  One address field. The signup address is a one-tap chip, never a
 *      prefill. The provider comes from the address: the browser's table first
 *      (instant), then GET /api/onboarding/detect (MX, SRV, ISPDB). A compact
 *      provider list appears only when detection finds nothing. ?provider=
 *      preselects a panel until an address says otherwise. In Chinese the list
 *      starts with QQ, NetEase and company mail, and is there before an address
 *      is typed; in other languages those three come last. A slip of a common
 *      domain (gmail.con) gets a one-tap "Did you mean". Found servers can be
 *      changed under Advanced, which Change > Other (IMAP) opens.
 *  A4  ProviderPanel: the steps, never collapsed, with tracked links. A trust
 *      panel at the password field, and a format warning. A password that
 *      cannot be an app password is held back once, before it is sent;
 *      Connect again sends it.
 *  A5  The dashboard's own connect routes. Checks tick as they pass, then a
 *      proof card (message count, newest three subjects). On failure the
 *      classifier's fix, reading-only and different-inbox fallbacks, and after
 *      the second failure "Send this error to support".
 *
 * After Settings > Reset onboarding with an inbox still connected, the step
 * first offers "Use <address>" or "Connect another inbox" (kept from WP-C).
 * "Use" is stored (inbox_reused), so a reload starts at the next step; the
 * connect form has a Back link to that choice, and to It works when it was
 * opened from there for a second inbox.
 *
 * The fields are not a sign-in form for this site: autoComplete="off" and
 * names that do not read as a login, so a password manager does not offer the
 * MCPEmails password, but can still fill the mail app password (see
 * NOT_A_LOGIN_FIELD in components/dashboard/ConnectModal.jsx for the numbers).
 */
const CHOOSER_KINDS = ['gmail', 'icloud', 'yahoo', 'outlook', 'microsoft365', 'gmx', 'fastmail', 'zoho', 'yandex', 'mailbox.org', 'aol', 'web_de', 'imap'];
const CHOICES = [...CHOOSER_KINDS, ...CHINA_CHOICES];
const CHOICES_ZH = [...CHINA_CHOICES, ...CHOOSER_KINDS];
const DEFAULT_MANUAL = { username: '' };
const DOUBLE_CLICK_MS = 800;

export function InboxStep({ step, status, refreshStatus, provider, userEmail, goNext, goTo, variant, secondInbox = false, finish, returnTo = null, onProof = null, workspaceId = null, passwordGuide = false }) {
  const t = useTranslations('onboarding');
  // Flow B, B1: opened from It works for a second inbox, so straight to the
  // form, and back to It works once it is connected.
  const [connectAnother, setConnectAnother] = useState(secondInbox);
  const canReuse = hasReusableInbox(status) && Boolean(status.inboxes.items?.[0]);
  const reusable = !connectAnother && canReuse ? status.inboxes.items[0] : null;
  const useConnected = useCallback(() => {
    inboxReused();
    goNext();
  }, [goNext]);
  const onBack = secondInbox && goTo ? () => goTo('it_works') : canReuse ? () => setConnectAnother(false) : null;

  if (reusable) {
    return (
      <section className="onb-panel" data-step={step} data-testid="onb-reuse-inbox">
        <h1 className="onb-title">{t('steps.inbox.reuseTitle')}</h1>
        <div className="onb-actions">
          <button type="button" className="btn btn-primary" onClick={useConnected} data-testid="onb-reuse">
            {t('steps.inbox.reuse', { address: reusable.address })}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setConnectAnother(true)} data-testid="onb-connect-another">
            {t('steps.inbox.connectAnother')}
          </button>
        </div>
      </section>
    );
  }

  return (
    <ConnectInbox
      step={step}
      refreshStatus={refreshStatus}
      provider={provider}
      userEmail={userEmail}
      workspace={workspaceId ?? status?.workspaceId ?? null}
      inboxes={status?.inboxes?.items}
      onConnected={goTo ? next => goTo(secondInbox ? 'it_works' : stepAfterInbox(next)) : null}
      goNext={secondInbox && goTo ? () => goTo('it_works') : goNext}
      returnTo={returnTo}
      onProof={onProof}
      passwordGuide={passwordGuide}
      onSeePlans={variant?.convert === 'on' && finish ? () => finish(SECOND_INBOX_DASHBOARD_HREF) : null}
      onBack={onBack}
    />
  );
}

function readOutlookError() {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    const code = url.searchParams.get('outlook_error');
    if (!code) return null;
    url.searchParams.delete('outlook_error');
    window.history.replaceState(window.history.state, '', url.toString());
    return /^[a-z0-9_]{1,40}$/.test(code) ? code : 'generic';
  } catch {
    return null;
  }
}

function ConnectInbox({ step, refreshStatus, provider, userEmail, workspace, inboxes, onConnected, goNext, onSeePlans = null, returnTo = null, onBack = null, onProof = null, passwordGuide }) {
  const t = useClosedGaps(useTranslations('onboarding.steps.inbox'));
  const mobile = returnTo === '/onboarding/mobile/inbox';
  const tNav = useTranslations('onboarding.nav');
  const locale = useLocale();
  const urlKind = useMemo(() => kindFromProviderSlug(provider), [provider]);
  const [outlookError, setOutlookError] = useState(null);

  const [email, setEmail] = useState('');
  const [detected, setDetected] = useState(null);
  const [detecting, setDetecting] = useState(false);
  const [suggested, setSuggested] = useState({ from: '', address: null });
  const [choice, setChoice] = useState(null);
  const [showChooser, setShowChooser] = useState(false);
  // The IMAP panel to stand on until the address says which mailbox it is: from
  // ?provider=, or a Chinese choice picked before anything was typed.
  const [start, setStart] = useState(() => imapStartFromSlug(provider));

  const [password, setPassword] = useState('');
  const [reveal, setReveal] = useState(false);
  const [manual, setManual] = useState(DEFAULT_MANUAL);
  const [advanced, setAdvanced] = useState(false);
  // Yahoo and AOL: { kind, value: 'yes' | 'no' }, is "Create app password" there?
  const [appPasswordAnswer, setAppPasswordAnswer] = useState(null);

  const [phase, setPhase] = useState('form'); // form | connecting | proof
  const [checks, setChecks] = useState({ server: false, signedIn: false, read: false });
  const [failure, setFailure] = useState(null);
  const [failures, setFailures] = useState(0);
  const [proof, setProof] = useState(null);
  const [connected, setConnected] = useState({ address: '', readOnly: false });
  const selectedRef = useRef(new Set());
  const emailRef = useRef(null);
  const passwordRef = useRef(null);
  // The password `submit` held back once, and when. Connect again on the same
  // one sends it.
  const heldRef = useRef(null);
  const visitingProvider = useRef(false);
  const continuation = useSetupContinuation({
    surface: 'setup', statusWorkspaceId: workspace, inboxes, onConnected, refreshStatus,
    enabled: !!onConnected && Array.isArray(inboxes) && !provider && !returnTo && !onProof &&
      !email && !choice && !password && !outlookError && !failure && phase === 'form',
  });
  useEffect(() => {
    if (!mobile) return;
    const restore = () => {
      if (document.hidden || !visitingProvider.current) return;
      visitingProvider.current = false;
      passwordRef.current?.scrollIntoView?.({ block: 'center' });
    };
    window.addEventListener('focus', restore);
    document.addEventListener('visibilitychange', restore);
    return () => {
      window.removeEventListener('focus', restore);
      document.removeEventListener('visibilitychange', restore);
    };
  }, [mobile]);


  // The Microsoft sign-in came back with a refusal or a cancel.
  useEffect(() => {
    const code = readOutlookError();
    if (!code) return;
    const timer = setTimeout(() => {
      setOutlookError(code);
      setChoice(code === 'admin_consent_required' ? 'microsoft365' : 'outlook');
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  // A3: detect the provider from the address, table first, then the server.
  useEffect(() => {
    const value = email.trim();
    let cancelled = false;
    const local = isCompleteAddress(value) ? detectFromAddress(value) : null;
    const timer = setTimeout(async () => {
      if (cancelled) return;
      if (!isCompleteAddress(value)) {
        setDetected(null);
        setDetecting(false);
        return;
      }
      if (local) {
        setDetected(local);
        setDetecting(false);
        return;
      }
      setDetecting(true);
      try {
        const remote = await detectRemote(emailDomain(value));
        if (!cancelled) setDetected(remote);
      } catch {
        if (!cancelled) setDetected({ kind: 'imap', label: null, source: 'none', settings: null, customDomain: true });
      } finally {
        if (!cancelled) setDetecting(false);
      }
    }, local ? 0 : 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [email]);

  // Once the typing stops: gmail.co is on the way to gmail.com.
  useEffect(() => {
    const timer = setTimeout(() => setSuggested({ from: email, address: suggestAddress(email) }), 600);
    return () => clearTimeout(timer);
  }, [email]);
  const suggestion = suggested.from === email ? suggested.address : null;

  const detectionFailed = Boolean(detected && detected.source === 'none' && !detected.settings);
  const chinaChoice = CHINA_CHOICES.includes(choice) ? choice : null;
  const kind = choice === 'mailbox.org' || chinaChoice ? 'imap' : choice ?? (detected && !detectionFailed ? detected.kind : null) ?? urlKind ?? (start || detectionFailed ? 'imap' : null);
  const imapStart = useMemo(
    () => (chinaChoice ? imapStartForChoice(chinaChoice) : !choice && kind === 'imap' ? start : null),
    [chinaChoice, choice, kind, start],
  );
  const detection = useMemo(() => {
    if (!kind) return null;
    if (choice === 'mailbox.org') return detectFromTable('mailbox.org');
    if (imapStart) return detectionForStart(imapStart, email, detected);
    if (choice || !detected || detected.kind !== kind) return detectionForChoice(kind, email, detected);
    return detected;
  }, [kind, choice, imapStart, detected, email]);
  const funnelProvider = funnelProviderForKind(kind);
  const servers = serversFor(detection?.settings, manual);
  // A provider we have no name for goes by its server.
  // A Chinese choice goes by its own name until the address says more.
  const choiceName = imapStart?.choice && detection?.source === 'none' && (imapStart.choice === 'netease' || !detection.label) ? t(`kinds.${imapStart.choice}`) : '';
  const label = choiceName || providerNameIn(locale, detection?.label ?? '') || (detection?.settings && servers.imapHost.trim()) || (kind ? t(`kinds.${kind}`) : '');
  // And both are named when mail goes out through another one.
  const serverNames = [...new Set([servers.imapHost, detection?.label ? '' : servers.smtpHost].map((host) => host.trim()).filter(Boolean))].join(', ');
  const chooserVisible = showChooser || (detectionFailed && !choice && !urlKind && !start) || (locale === 'zh' && !kind && !email.trim());
  // Company mail picked first: the address finds the servers, so no empty form yet.
  const needsManual = kind === 'imap' && !detection?.settings && (Boolean(detected) || !imapStart);
  const ownGuide = panelGuide(kind, email, detection?.settings) ?? (imapStart && !detection?.settings ? companyGuide() : null);
  const guide = ownGuide && { ...ownGuide, provider: providerNameIn(locale, ownGuide.provider) };
  const appPasswordOnly = takesAppPassword(kind) || guide?.secret === 'app';

  // provider_selected once per panel shown, as the dashboard modal records it.
  useEffect(() => {
    if (!kind || selectedRef.current.has(kind)) return;
    selectedRef.current.add(kind);
    const legacy = ['gmail', 'outlook', 'fastmail', 'icloud', 'yahoo', 'zoho', 'yandex'].includes(funnelProvider) ? funnelProvider : 'generic_imap';
    postOnboardingAction('provider_selected', { provider: legacy, entry_point: 'first_run' });
  }, [kind, funnelProvider]);

  // Left here, they find this mailbox again in the dashboard's connect dialog.
  const rememberMailbox = (reason) => rememberConnectResume(connectIntentStorage(), { account: userEmail, workspace }, { address: email, kind, reason });
  useEffect(() => {
    if (!kind || phase !== 'form' || !isCompleteAddress(email)) return undefined;
    const timer = setTimeout(() => rememberMailbox(), 500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [email, kind, phase, workspace]);

  const asksAppPassword = kind === 'yahoo' || kind === 'aol';
  const answer = asksAppPassword && appPasswordAnswer?.kind === kind ? appPasswordAnswer.value : null;
  const passwordReady = !asksAppPassword || answer === 'yes';

  const formatWarning = appPasswordFormatWarning(kind, password);

  const differentInbox = useCallback(() => {
    setStart(null);
    setEmail('');
    setPassword('');
    heldRef.current = null;
    setDetected(null);
    setChoice(null);
    setShowChooser(false);
    setAppPasswordAnswer(null);
    setFailure(null);
    setFailures(0);
    setOutlookError(null);
    setManual(DEFAULT_MANUAL);
    setPhase('form');
    setTimeout(() => emailRef.current?.focus(), 0);
  }, []);

  const pick = (next) => {
    // Changing the destination must never send an old credential to a new host.
    setPassword('');
    heldRef.current = null;
    setReveal(false);
    setAdvanced(next === 'imap' && Boolean(detected?.settings));
    setManual(DEFAULT_MANUAL);
    // Nothing typed yet: typing clears the choice, and the panel has to stay.
    setStart(CHINA_CHOICES.includes(next) && !detected ? imapStartForChoice(next) : null);
    setChoice(next);
    setShowChooser(false);
    setFailure(null);
  };

  // The held message slides in under the pointer, so the second click of a
  // double click on Connect lands on it. It is not meant for its links.
  const ignoreDoubleClick = (e) => {
    if (!failure?.held || Date.now() - heldRef.current?.at >= DOUBLE_CLICK_MS) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const submit = async (readOnly = false) => {
    if (!detection || !isCompleteAddress(email)) {
      emailRef.current?.focus();
      return;
    }
    const secret = passwordForSubmit(kind, password);
    if (!secret) {
      passwordRef.current?.focus();
      return;
    }
    const localName = (found) => ({
      ...found,
      provider: providerNameIn(locale, found.provider),
      links: found.links.map((link) => ({ ...link, provider: providerNameIn(locale, link.provider) })),
    });
    const request = connectRequestFor({ detection, email, password: secret, readOnly, manual: { ...manual } });
    if (!request) return;
    const describe = (result) => localName(describeConnectFailure({
      result,
      kind,
      customDomain: detection.customDomain,
      // "firma.no did not accept that password", not "Other (IMAP) did not".
      providerLabel: (detection.label && label) || (kind === 'imap' ? emailDomain(email) : label),
      email,
      guide: guideAfterRefusal(guide, result.data?.auth_reason),
      imapHost: request.body.imapHost ?? detection.settings?.imapHost ?? null,
      smtpHost: request.body.smtpHost ?? detection.settings?.smtpHost ?? null,
      readOnly,
    }));

    // It cannot be this provider's app password, so the server would refuse it
    // and count a failed login. Say so first, with the same fix and links a
    // refusal shows. Once per password: Connect again on the same one sends it,
    // so this never stops a valid but unusual one (ConnectModal, shapeWarnedFor).
    // The second click of a double click is not "again".
    const now = Date.now();
    if (formatWarning && (heldRef.current?.secret !== secret || now - heldRef.current.at < DOUBLE_CLICK_MS)) {
      heldRef.current = { secret, at: now };
      const reason = formatWarning === 'account_password' ? 'account_password_used' : 'app_password_length';
      setFailure({ ...describe({ ok: false, status: 422, data: { error_code: 'auth_failed', auth_reason: reason } }), held: true });
      return;
    }

    setFailure(null);
    setPhase('connecting');
    setChecks({ server: Boolean(detection.settings) || !detection.customDomain, signedIn: false, read: false });

    let result;
    try {
      const res = await fetch(request.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(mobile ? { 'x-mcpemails-setup': 'mobile-inbox' } : {}) },
        body: JSON.stringify(request.body),
      });
      const data = await res.json().catch(() => null);
      result = { ok: res.ok, status: res.status, data };
    } catch {
      result = { network: true };
    }

    if (!result.ok) {
      const described = describe(result);
      rememberMailbox(resumeReasonFor(described));
      setFailure(described);
      setFailures((n) => n + 1);
      if (described.passwordProblem) {
        setPassword('');
        heldRef.current = null;
      }
      setPhase('form');
      setTimeout(() => (described.passwordProblem ? passwordRef.current : emailRef.current)?.focus(), 0);
      return;
    }

    // Signed in. The route verified both halves before saving.
    setChecks({ server: true, signedIn: true, read: false });
    const address = String(request.body.email);
    setConnected({ address, readOnly });
    clearConnectResume(connectIntentStorage());

    let proofData = null;
    try {
      const status = await refreshStatus?.();
      const item = status?.inboxes?.items?.find((i) => String(i.address).toLowerCase() === address);
      if (item?.id) {
        const res = await fetch('/api/onboarding/inbox-proof', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ inboxId: item.id }),
        });
        proofData = res.ok ? await res.json() : null;
      }
    } catch {
      proofData = null;
    }
    setChecks({ server: true, signedIn: true, read: Boolean(proofData?.available) });
    setProof(proofData?.available ? proofData : { available: false });
    setPhase('proof');
    if (mobile) onProof?.(address);
    else onProof?.();
  };

  if (phase === 'proof') {
    return (
      <section className="onb-panel" data-step={step} data-testid="onb-inbox-proof">
        <ProofCard address={connected.address} proof={proof} readOnly={connected.readOnly} onContinue={goNext} />
      </section>
    );
  }

  if (phase === 'connecting') {
    return (
      <section className="onb-panel" data-step={step}>
        <ConnectProgress address={email.trim().toLowerCase()} checks={checks} />
      </section>
    );
  }

  const microsoft = isMicrosoftKind(kind);
  const canSubmit = !(mobile && showChooser) && Boolean(kind) && !microsoft && !isUnsupportedKind(kind) && passwordReady && isCompleteAddress(email) && password.trim().length > 0
    && (kind !== 'imap' || Boolean(servers.imapHost.trim() && servers.smtpHost.trim()));
  const serverRows = (
    <div className="onb-servers" data-testid="onb-manual-servers">
      {needsManual && <p className="onb-muted">{t('imap.manualLead')}</p>}
      <ServerRow id="imap" label={t('imap.imapHost')} portLabel={t('imap.port')} host={servers.imapHost} port={servers.imapPort} ports={[993, 143]}
        onHost={(v) => setManual((m) => ({ ...m, imapHost: v }))} onPort={(v) => setManual((m) => ({ ...m, imapPort: v }))} />
      <ServerRow id="smtp" label={t('imap.smtpHost')} portLabel={t('imap.port')} host={servers.smtpHost} port={servers.smtpPort} ports={[465, 587]}
        onHost={(v) => setManual((m) => ({ ...m, smtpHost: v }))} onPort={(v) => setManual((m) => ({ ...m, smtpPort: v }))} />
    </div>
  );

  return (
    <section className="onb-panel" data-step={step} data-testid="onb-inbox-connect" {...continuation.webActions}>
      {onBack && (
        <button type="button" className="onb-link-btn onb-back" onClick={onBack} data-testid="onb-inbox-back">
          {tNav('back')}
        </button>
      )}
      <h1 className="onb-title">{t('title')}</h1>
      <p className="onb-muted">{t('lead')}</p>

      <form
        className="onb-form"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSubmit) submit(false);
        }}
      >
        <label className={mobile ? 'onb-label' : 'onb-label onb-sr'} htmlFor="onb-mailbox-address">{t('emailLabel')}</label>
        <input
          id="onb-mailbox-address"
          ref={emailRef}
          className="input"
          type="email"
          name="onb-mailbox-address"
          autoComplete="off"
          inputMode="email"
          spellCheck={false}
          placeholder={t('emailPlaceholder')}
          autoFocus={!mobile}
          value={email}
          onChange={(e) => {
            setDetected(null);
            setPassword('');
            heldRef.current = null;
            setReveal(false);
            setManual(DEFAULT_MANUAL);
            setAdvanced(false);
            setEmail(e.target.value);
            // Availability can change with the account. The ChatGPT guide also
            // asks whether they copied a password for this particular address.
            setAppPasswordAnswer((prev) => (
              prev?.value === 'no' || (passwordGuide && prev?.kind === 'yahoo') ? null : prev
            ));
            // A delegated address can have a custom domain. Preserve the
            // explicit work-account choice while its target is edited.
            if (!mobile || choice !== 'microsoft365') setChoice(null);
            setFailure(null);
            setOutlookError(null);
          }}
          data-testid="onb-email"
        />
        {suggestion && (
          <div className="onb-chips">
            <button type="button" className="onb-chip-btn" onClick={() => { differentInbox(); setEmail(suggestion); }} data-testid="onb-use-suggestion">
              {t('didYouMean', { address: suggestion })}
            </button>
          </div>
        )}
        {userEmail && !suggestion && email.trim().toLowerCase() !== userEmail.toLowerCase() && (
          <div className="onb-chips">
            <button type="button" className="onb-chip-btn" onClick={() => { differentInbox(); setEmail(userEmail); }} data-testid="onb-use-signup">
              {t('useSignup', { address: userEmail })}
            </button>
          </div>
        )}

        <p className="onb-detect" aria-live="polite" data-testid="onb-detected">
          {detecting
            ? t('detecting')
            : kind && !chooserVisible
              ? <span className="onb-detected"><span className="onb-detected-dot" aria-hidden="true" />{t('detected', { provider: label })}{' '}<button type="button" className="onb-link-btn" onClick={() => setShowChooser(true)}>{t('notRight')}</button></span>
              : null}
        </p>

        {chooserVisible && (
          <div className="onb-chooser" data-testid="onb-chooser">
            <p className="onb-muted">{t('chooseLead')}</p>
            <div className="onb-chips">
              {(locale === 'zh' ? CHOICES_ZH : CHOICES).map((k) => (
                <button key={k} type="button" className={`onb-chip-btn${(choice || imapStart?.choice || kind) === k ? ' is-selected' : ''}`} onClick={() => pick(k)} data-kind={k}>
                  {k === 'mailbox.org' ? k : t(`kinds.${k}`)}
                </button>
              ))}
            </div>
          </div>
        )}

        {kind && !(mobile && showChooser) && (
          <ProviderPanel
            key={kind}
            passwordGuide={passwordGuide}
            onProviderVisit={mobile ? () => { visitingProvider.current = true; } : undefined}
            kind={kind}
            label={label}
            email={email}
            settings={detection?.settings ?? null}
            server={imapStart && !isCompleteAddress(email) ? '' : serverNames}
            guide={guide}
            funnelProvider={funnelProvider}
            onDifferentInbox={differentInbox}
            outlookError={outlookError}
            returnTo={returnTo}
            appPasswordAnswer={answer}
            onAppPasswordAnswer={(value) => {
              setAppPasswordAnswer({ kind, value });
              if (value === 'yes') setTimeout(() => passwordRef.current?.focus(), 0);
            }}
          />
        )}

        {kind && !(mobile && showChooser) && !microsoft && !isUnsupportedKind(kind) && passwordReady && (
          <>
            {needsManual && serverRows}

            {mobile && kind === 'imap' && (
              <div className="mailbox-login">
                <span>{t('mobile.login', { address: manual.username.trim() || email.trim() })}</span>
                <button className="onb-link-btn" type="button" onClick={() => {
                  setAdvanced(true);
                  requestAnimationFrame(() => document.getElementById('onb-mailbox-login')?.focus());
                }}>{t('mobile.editLogin')}</button>
              </div>
            )}
            <label className="onb-label" htmlFor="onb-mailbox-secret">
              {t(guide?.secret === 'code' ? 'password.labelCode' : guide?.secret === 'either' ? 'password.labelEither' : appPasswordOnly ? 'password.labelApp' : 'password.labelMailbox')}
            </label>
            <div className="onb-secret">
              <input
                id="onb-mailbox-secret"
                ref={passwordRef}
                className="input"
                type={reveal ? 'text' : 'password'}
                name="onb-mailbox-secret"
                autoComplete="off"
                spellCheck={false}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (failure?.held) setFailure(null);
                }}
                aria-describedby="onb-secret-hint"
                data-testid="onb-password"
              />
              <button type="button" className="onb-link-btn" onClick={() => setReveal((r) => !r)}>
                {reveal ? t('password.hide') : t('password.show')}
              </button>
            </div>
            <p id="onb-secret-hint" className="onb-hint">{t('password.spaces')}</p>
            {formatWarning && !failure?.held && (
              <p className="onb-warn" data-testid="onb-format-warning">
                {formatWarning === 'account_password' ? t('password.warnAccount', { provider: label }) : t('password.warnLength')}{' '}
                {t('password.warnNote')}
              </p>
            )}

            <p className="onb-trust" data-testid="onb-trust">
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></svg>
              {appPasswordOnly ? t('trust.appPassword') : t('trust.mailboxPassword')}
            </p>

            {kind === 'imap' && (
              <div className="onb-advanced">
                <button type="button" className="onb-link-btn" aria-expanded={advanced} onClick={() => setAdvanced((a) => !a)}>{t('imap.advanced')}</button>
                {advanced && (
                  <>
                    {!needsManual && serverRows}
                    <label className="onb-label" htmlFor="onb-mailbox-login">{t('imap.username')}</label>
                    <input id="onb-mailbox-login" className="input" name="onb-mailbox-login" autoComplete="off" spellCheck={false}
                      value={manual.username} onChange={(e) => setManual((m) => ({ ...m, username: e.target.value }))} />
                  </>
                )}
              </div>
            )}

            {mobile && failure?.passwordProblem && kind === 'imap' && (
              <button type="button" className="onb-link-btn" onClick={() => {
                setAdvanced(true);
                requestAnimationFrame(() => document.getElementById('onb-mailbox-login')?.focus());
              }}>{t('mobile.editLogin')}</button>
            )}
            {failure && (
              <FailurePanel
                failure={failure}
                failures={failures}
                kind={kind}
                funnelProvider={funnelProvider}
                onReadOnly={() => submit(true)}
                onDifferentInbox={differentInbox}
                onSeePlans={onSeePlans}
                mobile={mobile}
                onClickCapture={ignoreDoubleClick}
              />
            )}

            <div className="onb-actions onb-actions-wide">
              <button type="submit" className="btn btn-primary" disabled={!canSubmit} data-testid="onb-connect">
                {t('connect')}
              </button>
            </div>
          </>
        )}
      </form>
      {continuation.control}
    </section>
  );
}

function ServerRow({ id, label, portLabel, host, port, ports, onHost, onPort }) {
  return (
    <div className="onb-server-row">
      <div className="onb-server-host">
        <label className="onb-label" htmlFor={`onb-${id}-host`}>{label}</label>
        <input id={`onb-${id}-host`} className="input" name={`onb-${id}-server`} autoComplete="off" spellCheck={false}
          value={host} onChange={(e) => onHost(e.target.value)} />
      </div>
      <div className="onb-server-port">
        <label className="onb-label" htmlFor={`onb-${id}-port`}>{portLabel}</label>
        <select id={`onb-${id}-port`} className="input" value={String(port)} onChange={(e) => onPort(Number(e.target.value))}>
          {[...new Set([...ports, port])].map((p) => <option key={p} value={String(p)}>{p}</option>)}
        </select>
      </div>
    </div>
  );
}
