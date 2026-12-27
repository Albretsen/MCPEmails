'use client';

import { Fragment, useState, useSyncExternalStore } from 'react';
import { Link } from '@/i18n/navigation';
import { MIcon } from '../MarketingPrimitives';
import { isPhone } from '@/lib/onboarding/connect-steps.mjs';
import { trackProductEvent } from '@/lib/analytics.mjs';

/**
 * The hero buttons of a /docs/<client> page, with the client's one-click
 * install (docsPageInstallAction) up front when it has one.
 *
 * A link (Claude, Cursor, VS Code) becomes the primary button, and signup
 * moves to second. Installing first is the connector path: the client opens
 * our sign-in, which creates the account and connects the inbox, and those
 * signups make their first call more often than web signups do. A command
 * (Claude Code, Codex, Gemini CLI) shows under the usual buttons, ready to
 * copy. On a phone an app link (cursor:, vscode:) has nothing to open, so the
 * page keeps its plain buttons there; Claude's https link still works.
 *
 * A client with no link that fills in its form (kind 'copy') gets the values to
 * paste, each with a copy button. When those go into a web page (Grok), the
 * primary button copies the main one and opens that page. An app that runs on
 * computers only (`desktop`) shows one line saying so on a phone.
 *
 * Second links (`alt`, `more`) stand in the line under the button. Each decides
 * by itself whether it opens a new tab: GitHub Copilot's page has two web links
 * and one app link.
 *
 * The only client component on the page: the rest stays server-rendered.
 */
export default function DocsInstallCta({ action, command, clientName, signupHref, labels }) {
  const phone = useSyncExternalStore(subscribeNothing, phoneSnapshot, desktopSnapshot);
  const clicked = () => trackProductEvent('install_link_clicked', { client: action.client, surface: 'docs' });
  const showLink = action.kind === 'link' && (isWeb(action.href) || !phone);

  const plain = (
    <>
      <a className="btn btn-primary btn-lg" href={signupHref}>{labels.ctaPrimary}</a>
      <Link className="btn btn-secondary btn-lg" href="/docs">{labels.ctaSecondary}</Link>
    </>
  );

  if (action.desktop && phone) {
    return (
      <>
        <div className="hero-cta" style={{ marginTop: 24 }}>{plain}</div>
        <p className="docs-install-after">{action.phoneNote}</p>
      </>
    );
  }

  const values = action.copy && <CopyValues title={action.kind === 'copy' && !action.href ? action.label : null} fields={action.copy} labels={labels} onCopy={clicked} />;
  const after = (action.after ?? labels.after).replace('{client}', clientName);

  if (showLink) {
    return (
      <>
        <div className="hero-cta" style={{ marginTop: 24 }}>
          <a
            className="btn btn-primary btn-lg"
            href={action.href}
            {...newTab(action.href)}
            onClick={clicked}
            data-testid="docs-install-link"
          >
            {action.label}
          </a>
          <a className="btn btn-secondary btn-lg" href={signupHref}>{labels.ctaPrimary}</a>
        </div>
        <p className="docs-install-after">
          {after}
          {[action.alt, ...(action.more ?? [])].filter(Boolean).map((link, i) => (
            <Fragment key={link.href}>
              {i ? ' · ' : ' '}
              <a href={link.href} {...newTab(link.href)} onClick={clicked}>{link.label}</a>
            </Fragment>
          ))}
        </p>
        {action.note && <p className="docs-install-after">{action.note}</p>}
        {values}
      </>
    );
  }

  if (action.kind === 'copy') {
    // The copy must start before the new tab takes the focus.
    const copyAndOpen = () => {
      navigator.clipboard?.writeText(action.copyOnOpen).catch(() => {});
      clicked();
    };
    return (
      <>
        <div className="hero-cta" style={{ marginTop: 24 }}>
          {action.href ? (
            <>
              <a className="btn btn-primary btn-lg" href={action.href} {...newTab(action.href)} onClick={copyAndOpen} data-testid="docs-install-open">
                {action.openLabel}
              </a>
              <a className="btn btn-secondary btn-lg" href={signupHref}>{labels.ctaPrimary}</a>
            </>
          ) : plain}
        </div>
        {values}
        <p className="docs-install-after">{after}</p>
        {action.note && <p className="docs-install-after">{action.note}</p>}
      </>
    );
  }

  if (action.kind === 'command' && !phone) {
    return (
      <>
        <div className="hero-cta" style={{ marginTop: 24 }}>{plain}</div>
        <div className="docs-code-wrap docs-install-command" data-testid="docs-install-command">
          <div className="docs-code-bar">
            <span className="docs-code-lang">{labels.command}</span>
            <DocsCopyButton text={action.command} labels={labels} onCopy={clicked} />
          </div>
          <pre className="docs-pre"><code>{command ?? action.command}</code></pre>
        </div>
        {action.note && <p className="docs-install-after">{action.note}</p>}
      </>
    );
  }

  return <div className="hero-cta" style={{ marginTop: 24 }}>{plain}</div>;
}

const isWeb = (href) => /^https?:/i.test(href ?? '');
/** A web page opens in a new tab. An app link (vscode:) must not: it would leave an empty one behind. */
const newTab = (href) => (isWeb(href) ? { target: '_blank', rel: 'noopener noreferrer' } : {});

/** The values to paste, one row each. A message reads as text, a URL or JSON as code. Also under the steps of the mailbox guides. */
export function CopyValues({ title, fields, labels, onCopy }) {
  return (
    <div className="docs-install-copy" data-testid="docs-install-copy">
      {title && <div className="docs-install-copy-title">{title}</div>}
      {fields.map((f) => (
        <div className="docs-install-copy-row" key={f.key}>
          <span className="docs-install-copy-label">{f.label}</span>
          {f.code ? <code>{f.value}</code> : <p>{f.value}</p>}
          <DocsCopyButton text={f.value} labels={labels} what={f.label} onCopy={onCopy} />
        </div>
      ))}
    </div>
  );
}

const subscribeNothing = () => () => {};
const phoneSnapshot = () => isPhone(navigator.userAgent);
const desktopSnapshot = () => false;

export function DocsCopyButton({ text, labels, what, onCopy }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // No clipboard permission: the command is on screen to select by hand.
    }
    onCopy?.();
  };
  return (
    <button
      type="button"
      className="copy-btn"
      onClick={copy}
      style={{ marginLeft: 'auto' }}
      aria-label={what ? `${copied ? labels.copied : labels.copy}: ${what}` : undefined}
    >
      <MIcon name="copy" size={12} color="var(--fg-3)" />
      {copied ? labels.copied : labels.copy}
    </button>
  );
}
