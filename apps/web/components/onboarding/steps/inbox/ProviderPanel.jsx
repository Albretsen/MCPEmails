'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useClosedGaps } from '../../../i18n/useClosedGaps';
import { isCompleteAddress, panelLinks, panelNoteKey } from '@/lib/onboarding/inbox-detect';
import { recordActivationEvent } from '@/lib/analytics/record-activation-event';
import { useYahooNotify } from '@/lib/onboarding/use-yahoo-notify.mjs';

/**
 * A4: the provider's steps, shown up front and never collapsed. Every external
 * link records `app_password_link_clicked {provider, link}` so "never went to
 * Google" can be told apart from "went and got stuck" (report 33).
 *
 * Props: kind, label (provider name), email, settings (detected servers),
 * server (the servers that will be used, named here unless label says it all),
 * guide (the provider's own steps, panelGuide), funnelProvider,
 * onDifferentInbox, outlookError (code from the Microsoft return, or null),
 * appPasswordAnswer / onAppPasswordAnswer (Yahoo and AOL: null until they say
 * whether the option is there, then 'yes' or 'no').
 */
export function ProviderPanel({ passwordGuide = false, onProviderVisit, kind, label, email, settings, server = '', guide = null, funnelProvider, onDifferentInbox, outlookError = null, returnTo = null, appPasswordAnswer = null, onAppPasswordAnswer }) {
  const t = useClosedGaps(useTranslations('onboarding.steps.inbox'));
  const links = panelLinks(kind, email, settings);
  const provider = label || t(`kinds.${kind}`);

  const track = (link) => recordActivationEvent('app_password_link_clicked', { provider: funnelProvider, link });
  const ext = (link, url, text) => (url ? (
    <a className="onb-ext-link" href={url} target="_blank" rel="noopener noreferrer" onClick={() => { track(link); onProviderVisit?.(); }} data-link={link}>
      {text} <span aria-hidden="true">↗</span>
    </a>
  ) : null);

  const guidedYahoo = passwordGuide && kind === 'yahoo';
  const guideNote = passwordGuide
    ? <p className="onb-strong">{t('password.chatGptGuide')}</p>
    : null;

  if (kind === 'gmail' || kind === 'google_workspace') {
    return (
      <div className="onb-provider" data-kind={kind}>
        {guideNote}
        <ol className="onb-checklist">
          <li><strong>{t('gmail.step1Title')}</strong> {t('gmail.step1Body')} {ext('two_step', links.two_step, t('gmail.step1Link'))}</li>
          <li><strong>{t('gmail.step2Title')}</strong> {t('gmail.step2Body')} {ext('app_passwords', links.app_passwords, t('gmail.step2Link'))}</li>
          <li><strong>{t('gmail.step3Title')}</strong></li>
        </ol>
        {kind === 'google_workspace' && <p className="onb-note">{t('gmail.workspace')}</p>}
        <div className="onb-note" data-testid="onb-gmail-missing">
          <strong>{t('gmail.missingTitle')}</strong> {t('gmail.missingBody')}{' '}
          <button type="button" className="onb-link-btn" onClick={onDifferentInbox}>{t('fail.different')}</button>
        </div>
      </div>
    );
  }

  if (kind === 'icloud') {
    return (
      <div className="onb-provider" data-kind={kind}>
        <ol className="onb-checklist">
          <li><strong>{t('icloud.step1Title')}</strong> {ext('app_passwords', links.app_passwords, t('icloud.step1Link'))}</li>
          <li><strong>{t('icloud.step2Title')}</strong> {t('icloud.step2Body')}</li>
          <li><strong>{t('icloud.step3Title')}</strong> {t('icloud.step3Body')}</li>
        </ol>
        <p className="onb-note"><strong>{t('icloud.missingTitle')}</strong> {t('icloud.missingBody')}</p>
      </div>
    );
  }

  if (kind === 'yahoo' || kind === 'aol') {
    return (
      <div className="onb-provider" data-kind={kind}>
        {guidedYahoo && guideNote}
        <ol className="onb-checklist">
          <li><strong>{t('yahoo.step1Title', { provider })}</strong> {ext('app_passwords', links.app_passwords, t('yahoo.step1Link'))}</li>
          {(appPasswordAnswer === 'yes' || (guidedYahoo && !appPasswordAnswer)) && (
            <li><strong>{t('yahoo.step2Title')}</strong> {t('yahoo.step2Body')}</li>
          )}
          {appPasswordAnswer === 'yes' && <li><strong>{t('yahoo.step3Title')}</strong></li>}
        </ol>
        {/* Yahoo no longer offers app passwords on many accounts (help.yahoo.com
            SLN15241). Ask before showing a password field they cannot fill. */}
        {!appPasswordAnswer && (
          <div className="onb-note" data-testid="onb-yahoo-ask">
            <p className="onb-strong">{t(guidedYahoo ? 'yahoo.copiedTitle' : 'yahoo.askTitle')}</p>
            <div className="onb-actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onAppPasswordAnswer?.('yes')} data-testid="onb-yahoo-yes">{t(guidedYahoo ? 'yahoo.copiedYes' : 'yahoo.askYes')}</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onAppPasswordAnswer?.('no')} data-testid="onb-yahoo-no">{t(guidedYahoo ? 'yahoo.optionMissing' : 'yahoo.askNo')}</button>
            </div>
          </div>
        )}
        {appPasswordAnswer === 'no' && (
          <YahooMissing kind={kind} provider={provider} onDifferentInbox={onDifferentInbox} onFound={() => onAppPasswordAnswer?.('yes')} />
        )}
      </div>
    );
  }

  if (kind === 'gmx' || kind === 'web_de') {
    return (
      <div className="onb-provider" data-kind={kind}>
        <ol className="onb-checklist">
          <li><strong>{t('gmx.step1Title', { provider })}</strong> {t('gmx.step1Body')} {ext('imap_setting', links.imap_setting, t('gmx.step1Link'))}</li>
          <li><strong>{t('gmx.step2Title')}</strong> {t('gmx.step2Body', { provider })} {ext('app_passwords', links.app_passwords, t('gmx.step2Link'))}</li>
          <li><strong>{t('gmx.step3Title')}</strong></li>
        </ol>
        <p className="onb-note"><strong>{t('gmx.missingTitle')}</strong> {t('gmx.missingBody', { provider })}</p>
      </div>
    );
  }

  if (kind === 'outlook' || kind === 'microsoft365') {
    return <MicrosoftPanel email={email} kind={kind} funnelProvider={funnelProvider} outlookError={outlookError} returnTo={returnTo} />;
  }

  if (kind === 'microsoft365_china') {
    return (
      <div className="onb-provider" data-kind={kind}>
        <p className="onb-strong">{t('microsoftChina.title')}</p>
        <p className="onb-muted">{t('microsoftChina.body')}</p>
        <button type="button" className="btn btn-secondary" onClick={onDifferentInbox}>{t('fail.different')}</button>
      </div>
    );
  }

  if (kind === 'proton') {
    return (
      <div className="onb-provider" data-kind={kind}>
        <p className="onb-strong">{t('proton.title')}</p>
        <p className="onb-muted">{t('proton.body')}</p>
        <button type="button" className="btn btn-secondary" onClick={onDifferentInbox}>{t('fail.different')}</button>
      </div>
    );
  }

  // Fastmail, Zoho, Yandex and any other IMAP mailbox: the provider's own
  // steps when it has some, and only then the general advice, which is wrong
  // for a provider that refuses the mailbox password.
  const noteKey = panelNoteKey(settings);
  const single = noteKey ?? (kind === 'fastmail' ? 'fastmail' : null);
  const steps = guide
    ? guide.steps.map(({ key, link }) => ({
        text: t(`guide.${key}`, { provider: guide.provider }),
        link: link && ext(link.id, link.url, t(link.help ? 'fail.link.providerHelp' : link.id === 'app_passwords' ? 'imap.appPasswordLink' : 'guide.open', { provider: guide.provider })),
      }))
    : single
      ? [{ text: t(`imap.${single}`), link: ext('app_passwords', links.app_passwords, t('imap.appPasswordLink', { provider })) }]
      : [{ text: t('imap.step1') }, { text: t('imap.step2') }];
  return (
    <div className="onb-provider" data-kind={kind}>
      <ol className="onb-checklist">
        {steps.map(({ text, link }) => <li key={text}>{text} {link}</li>)}
      </ol>
      {settings && server && server !== label && <p className="onb-note">{t('imap.servers', { host: server })}</p>}
    </div>
  );
}

/** No app password option on this Yahoo or AOL account: what is left to do. */
function YahooMissing({ kind, provider, onDifferentInbox, onFound }) {
  const t = useClosedGaps(useTranslations('onboarding.steps.inbox'));
  const { status, request } = useYahooNotify(kind);
  return (
    <div className="onb-note" data-testid="onb-yahoo-missing">
      <p className="onb-strong">{t('yahoo.missingTitle', { provider })}</p>
      <p className="onb-muted">{t('yahoo.missingBody')}</p>
      <p className="onb-muted" role="status" data-testid="onb-yahoo-notify-status">
        {status === 'done' ? t('yahoo.notifyDone', { provider }) : t('yahoo.notifyBody', { provider })}
      </p>
      {status === 'error' && <p className="onb-fail" role="alert">{t('yahoo.notifyError')}</p>}
      <div className="onb-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={onDifferentInbox} data-testid="onb-yahoo-different">{t('fail.different')}</button>
        {status !== 'done' && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={request} disabled={status === 'saving'} data-testid="onb-yahoo-notify">{t('yahoo.notify')}</button>
        )}
        <button type="button" className="onb-link-btn" onClick={onFound} data-testid="onb-yahoo-found">{t('yahoo.foundIt')}</button>
      </div>
    </div>
  );
}

function MicrosoftPanel({ email, kind, funnelProvider, outlookError, returnTo = null }) {
  const t = useClosedGaps(useTranslations('onboarding.steps.inbox'));
  const [shared, setShared] = useState(false);
  const [admin, setAdmin] = useState({ state: 'idle', url: '' });
  const [copied, setCopied] = useState(false);
  const showAdmin = kind === 'microsoft365' || outlookError === 'admin_consent_required';

  const getAdminLink = async () => {
    recordActivationEvent('app_password_link_clicked', { provider: funnelProvider, link: 'admin_consent' });
    setAdmin({ state: 'loading', url: '' });
    try {
      const res = await fetch(shared ? '/auth/outlook/admin-consent/link?shared=1' : '/auth/outlook/admin-consent/link', { headers: { Accept: 'application/json' } });
      const data = res.ok ? await res.json() : null;
      if (typeof data?.url === 'string') setAdmin({ state: 'ready', url: data.url });
      else setAdmin({ state: 'error', url: '' });
    } catch {
      setAdmin({ state: 'error', url: '' });
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(admin.url);
      setCopied(true);
    } catch {
      // Selecting the field is the fallback; the link is on screen either way.
    }
  };

  const connect = () => {
    // A whole-document navigation: /auth/outlook answers with a redirect to
    // Microsoft. `from=onboarding` brings the user back to this flow;
    // `return_to` (the OAuth consent screen's inbox step) back to that exact
    // /authorize URL (lib/onboarding/outlook-return.ts).
    const start = returnTo
      ? `/auth/outlook?from=onboarding&return_to=${encodeURIComponent(returnTo)}`
      : '/auth/outlook?from=onboarding';
    window.location.href = shared ? start + '&shared=' + encodeURIComponent(email.trim()) : start;
  };

  return (
    <div className="onb-provider" data-kind={kind}>
      {outlookError && (
        <p className="onb-fail" role="alert" data-testid="onb-outlook-error">
          {t(`outlookError.${outlookError === 'admin_consent_required' || outlookError === 'outlook_cancelled' ? outlookError : 'generic'}`)}
        </p>
      )}
      <ol className="onb-checklist">
        <li><strong>{t('microsoft.step1Title')}</strong></li>
        <li><strong>{t('microsoft.step2Title')}</strong></li>
      </ol>
      <p className="onb-note">{t('microsoft.note')}</p>
      {returnTo === '/onboarding/mobile/inbox' && kind === 'microsoft365' && <>
        <label className="shared-choice">
          <input type="checkbox" checked={shared} disabled={admin.state === 'loading'} onChange={event => {
            // Microsoft's admin consent is scope-specific. A personal grant
            // cannot authorize the delegated permissions (or vice versa).
            setAdmin({ state: 'idle', url: '' });
            setCopied(false);
            setShared(event.target.checked);
          }} />
          {t('mobile.shared')}
        </label>
        {shared && <p className="onb-note">{t('mobile.sharedNote')}</p>}
      </>}
      {showAdmin && (
        <div className="onb-note" data-testid="onb-admin-note">
          <strong>{t('microsoft.adminTitle')}</strong> {t('microsoft.adminBody')}
          <div className="onb-actions">
            {admin.state !== 'ready' && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={getAdminLink} disabled={admin.state === 'loading'}>
                {t('microsoft.adminLink')}
              </button>
            )}
            {admin.state === 'ready' && (
              <>
                <input className="input onb-admin-url" readOnly value={admin.url} onFocus={(e) => e.target.select()} aria-label={t('microsoft.adminLink')} />
                <button type="button" className="btn btn-secondary btn-sm" onClick={copy}>
                  {copied ? t('microsoft.adminCopied') : t('microsoft.adminCopy')}
                </button>
              </>
            )}
          </div>
          {admin.state === 'error' && <p className="onb-fail">{t('microsoft.adminError')}</p>}
        </div>
      )}
      <div className="onb-actions">
        <button type="button" className="btn btn-primary" onClick={connect} disabled={shared && !isCompleteAddress(email)} data-testid="onb-microsoft-connect">
          {t('microsoft.connect')}
        </button>
      </div>
    </div>
  );
}
