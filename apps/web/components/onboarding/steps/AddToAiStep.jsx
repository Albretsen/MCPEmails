'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { customChatGPTSetup } from '@/lib/clients/custom-setup.mjs';
import { guidePath, startsWithAppList } from '@/lib/onboarding/clients.mjs';
import { ONBOARDING_KEY_SCOPES, addToAiDone, configSnippet, isPhone, offersApiKey, usesApiKey } from '@/lib/onboarding/connect-steps.mjs';
import { keyedSetup, setupAction, worksOnPhone } from '@/lib/onboarding/setup-action.mjs';
import { recordActivationEvent } from '@/lib/analytics/record-activation-event';
import { ClientList } from '../ClientChip';
import { useSetupContinuation } from '../../dashboard/SetupContinuation';
import { adaptiveCadence } from '../useOnboardingStatus';
import { createOnboardingKey, memory } from './assist-actions';
import { CopyField, EmailMeButton, copyText } from './ConnectParts';

/**
 * A6, add MCPEmails to the chosen AI app (plan A6, WP-F).
 *
 * One primary action per client, from setup-action.mjs: a link (Claude,
 * ChatGPT, Cursor), a command (Claude Code, Codex) or values to copy into the
 * app (Grok, WorkBuddy), all drawn by InstallAction. Clients that take an API
 * key (Cline, JetBrains, Qwen, curl) get a key created here with Standard
 * scopes and shown once, filled into the setup; "Other app" and Qwen Code
 * offer that beside the OAuth way. On a phone, what opens in the browser stays
 * as it is; everything that needs a computer gets "Email me this link", which
 * reopens this step there.
 *
 * `country` is where the workspace signed up. In mainland China, with no app
 * known, this step starts on "Other app" with the list of apps open, and
 * `onClientChange` swaps to the one picked.
 *
 * Links open in a new tab, so this dialog stays put. It polls the status and
 * moves on by itself once a connector grant or MCP handshake appears that is
 * newer than this step (addToAiDone); coming back to the tab checks at once.
 */
export function AddToAiStep({ step, status, setPolling, client, clientLabel, mcpUrl, goNext, country = null, onClientChange }) {
  const t = useTranslations('onboarding');
  const locale = useLocale();
  // Device class from the browser; the server render (and hydration) says desktop.
  const phone = useSyncExternalStore(subscribeNothing, phoneSnapshot, desktopSnapshot);
  const [showHere, setShowHere] = useState(false);
  // The OAuth client this person asked an API key for, or null.
  const [keyClient, setKeyClient] = useState(null);
  const keyed = offersApiKey(client) && (keyClient === client || memory.revealedKeys.has(client));
  // On the server's clock: only signals newer than this move the step on.
  const [openedAt] = useState(() => Date.parse(status?.serverTime ?? ''));
  const advanced = useRef(false);

  useEffect(() => {
    setPolling(adaptiveCadence);
    return () => setPolling(null);
  }, [setPolling]);

  useEffect(() => {
    if (advanced.current) return;
    if (addToAiDone(status, { client, openedAtMs: openedAt, keyed })) {
      advanced.current = true;
      goNext();
    }
  }, [status, client, goNext, openedAt, keyed]);

  const vars = { client: clientLabel };
  const action = setupAction(client, { locale, mcpUrl });
  const guide = guidePath(client, locale);
  // Nothing to wait for: this app cannot connect, so offer the ones that can.
  const unsupported = action?.kind === 'unsupported';
  const continuation = useSetupContinuation({
    surface: 'setup', assistant: client, statusWorkspaceId: status?.workspaceId,
    enabled: !keyed && action?.kind === 'link' && worksOnPhone(client, action) &&
      status?.inboxes?.items?.some(box => box.status === 'active'),
  });
  const appList = onClientChange && (
    <div data-testid="onb-app-list">
      <p className="onb-strong">{t('steps.add_to_ai.whichApp')}</p>
      <ClientList client={client} country={country} onChoose={onClientChange} />
    </div>
  );
  let body;
  if (phone && !showHere && !worksOnPhone(client, action)) {
    body = (
      <>
        <p className="onb-muted">{t('steps.add_to_ai.phone.otherBody', vars)}</p>
        <EmailMeButton kind="add_to_ai" client={client} label={t('actions.emailMe')} primary />
        <div className="onb-actions">
          <button type="button" className="onb-link-btn" onClick={() => setShowHere(true)}>{t('steps.add_to_ai.phone.showHere')}</button>
        </div>
      </>
    );
  } else if (usesApiKey(client)) {
    body = <ApiKeySetup key={client} client={client} clientLabel={clientLabel} mcpUrl={mcpUrl} />;
  } else {
    body = (
      <>
        {startsWithAppList(client, country) && appList}
        <InstallAction client={client} clientLabel={clientLabel} mcpUrl={mcpUrl} locale={locale} action={action} phone={phone}>
          {continuation.control}
        </InstallAction>
        {unsupported && appList}
        {offersApiKey(client) && (keyed
          ? <ApiKeySetup key={client} client={client} clientLabel={clientLabel} mcpUrl={mcpUrl} />
          : (
            <p className="onb-hint">
              <button type="button" className="onb-link-btn" onClick={() => setKeyClient(client)} data-testid="onb-use-key">{t('steps.add_to_ai.key.use')}</button>
            </p>
          ))}
      </>
    );
  }

  return (
    <section className="onb-panel" data-step={step} data-testid="onb-add-to-ai" {...continuation.webActions}>
      <h1 className="onb-title">{t('steps.add_to_ai.title', vars)}</h1>
      {!unsupported && <p className="onb-sub">{t('steps.add_to_ai.lead', vars)}</p>}
      {body}
      {guide && (
        <p className="onb-hint">
          <a href={guide} target="_blank" rel="noopener noreferrer" data-testid="onb-guide">{t('steps.add_to_ai.fullGuide')}</a>
        </p>
      )}
      {!unsupported && (
        <div className="onb-listen">
          <span className="onb-listen-status" role="status">
            <span className="onb-pulse" aria-hidden="true" />
            {t('ladder.waiting', vars)}
          </span>
          <button type="button" className="onb-link-btn" onClick={goNext} data-testid="onb-added">
            {t('steps.add_to_ai.continue')}
          </button>
        </div>
      )}
    </section>
  );
}

const subscribeNothing = () => () => {};
const phoneSnapshot = () => isPhone(navigator.userAgent);
const desktopSnapshot = () => false;

/**
 * A web link opens in a new tab so this dialog stays open; an app link
 * (cursor://, vscode:) opens the app and leaves no empty tab behind.
 */
function newTab(href) {
  return /^https?:/i.test(href) ? { target: '_blank', rel: 'noopener noreferrer' } : {};
}

/**
 * Draws a setup action (setup-action.mjs) of any kind: a button, a command, or
 * values to copy with a button that copies the main one and opens the app. A
 * client without an action gets its config file or the plain URL.
 */
function InstallAction({ client, clientLabel, mcpUrl, locale, action, phone, children }) {
  const t = useTranslations('onboarding');
  const vars = { client: clientLabel };
  const clicked = () => recordActivationEvent('install_link_clicked', { client });
  const urlField = <CopyField label={t('steps.add_to_ai.urlLabel')} value={mcpUrl} testId="onb-url" />;
  const after = action?.after
    ?? (action?.afterKey ? t(`steps.add_to_ai.apps.${action.afterKey}`)
      : client === 'claude' || client === 'cowork' ? t('steps.add_to_ai.claudeAfter')
        : action?.kind === 'command' ? null
          : t('steps.add_to_ai.linkAfter', vars));
  const values = action?.copy?.map((f) => (
    <CopyField key={f.key} label={f.label} value={f.value} language={f.key === 'json' ? 'json' : undefined} multiline={f.key === 'json' || f.key === 'prompt'} onCopy={clicked} testId={`onb-${client}-${f.key}`} />
  ));

  if (action?.kind === 'link') {
    const hasUrl = action.copy?.some((f) => f.key === 'url');
    // The Claude phone app cannot add connectors. The fragment keeps the link
    // in the browser on an iPhone; the copied link is the way round elsewhere.
    const claudePhone = phone && action.client === 'claude';
    return (
      <>
        <div className="onb-actions onb-actions-wide">
          <a className="btn btn-primary" href={claudePhone ? `${action.href}#no_universal_links` : action.href} {...newTab(action.href)} onClick={clicked} data-testid="onb-install-link">{action.label}</a>
          {action.alt && <a className="btn btn-secondary" href={action.alt.href} {...newTab(action.alt.href)} onClick={clicked}>{action.alt.label}</a>}
        </div>
        {children}
        {claudePhone && (
          <div data-testid="onb-phone-claude">
            <p className="onb-hint onb-after">{t('steps.add_to_ai.phone.claudeBody')}</p>
            <CopyField label={t('steps.add_to_ai.phone.copyLink')} value={action.href} onCopy={clicked} />
          </div>
        )}
        <p className="onb-hint onb-after">{after}</p>
        {action.note && <p className="onb-hint">{action.note}</p>}
        <details className="onb-details" open={action.client === 'claude' || Boolean(action.copy)}>
          <summary>{t('steps.add_to_ai.manual')}</summary>
          {client === 'chatgpt' && <ChatGPTSteps />}
          {values}
          {!hasUrl && urlField}
          {client === 'chatgpt' && <p className="onb-note">{t('steps.add_to_ai.chatgpt.note')}</p>}
          {action.config && <CopyField label="~/.cursor/mcp.json" language="json" value={action.config} multiline testId="onb-config" />}
        </details>
      </>
    );
  }
  if (action?.kind === 'command') {
    return (
      <>
        <CopyField label={action.label} language="bash" value={action.command} multiline={action.command.includes('\n')} testId="onb-command" onCopy={clicked} />
        <p className="onb-hint onb-after">{action.note ?? after ?? t('steps.add_to_ai.commandAfter', vars)}</p>
      </>
    );
  }
  if (action?.kind === 'copy') {
    // Started before the new tab takes the focus, which would refuse the copy.
    const copyAndOpen = () => { copyText(action.copyOnOpen); clicked(); };
    return (
      <>
        {action.facts?.map((f) => (
          <div className="onb-copy" key={f.labelKey} data-testid="onb-fact">
            <div className="onb-copy-label">{t(`steps.add_to_ai.facts.${f.labelKey}`)}</div>
            {f.value ?? t(`steps.add_to_ai.facts.${f.valueKey}`)}
          </div>
        ))}
        {values}
        {action.href && (
          <div className="onb-actions onb-actions-wide">
            <a className="btn btn-primary" href={action.href} {...newTab(action.href)} onClick={copyAndOpen} data-testid="onb-copy-open">{action.openLabel}</a>
          </div>
        )}
        <p className="onb-hint onb-after">{after}</p>
        {action.note && <p className="onb-hint">{action.note}</p>}
      </>
    );
  }
  if (action?.kind === 'unsupported') return <p className="onb-note" data-testid="onb-unsupported">{after}</p>;

  const custom = customChatGPTSetup(client, mcpUrl, locale);
  if (custom) {
    return (
      <>
        <div className="onb-actions">
          <a className="btn btn-primary" href={custom.href} {...newTab(custom.href)} onClick={clicked}>{custom.label}</a>
        </div>
        {urlField}
        <ol className="onb-steps" data-testid="onb-chatgpt-steps">
          {custom.steps.map(step => <li key={step}>{step}</li>)}
        </ol>
        <p className="onb-note">{custom.note}</p>
      </>
    );
  }
  const config = configSnippet(client, mcpUrl);
  if (config) {
    return (
      <>
        <p className="onb-muted">{t('steps.add_to_ai.configLead', { client: clientLabel, file: config.file })}</p>
        <CopyField language="json" value={config.text} multiline testId="onb-config" />
      </>
    );
  }
  return (
    <>
      <p className="onb-muted">{t('steps.add_to_ai.genericOauth', vars)}</p>
      {urlField}
    </>
  );
}

function ChatGPTSteps() {
  const t = useTranslations('onboarding');
  return (
    <ol className="onb-steps" data-testid="onb-chatgpt-steps">
      {['step1', 'step2', 'step3', 'step4'].map((k) => <li key={k}>{t(`steps.add_to_ai.chatgpt.${k}`)}</li>)}
    </ol>
  );
}

function ApiKeySetup({ client, clientLabel, mcpUrl }) {
  const t = useTranslations('onboarding');
  const [state, setState] = useState({ phase: 'creating', key: null, reason: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    createOnboardingKey(client, clientLabel, [...ONBOARDING_KEY_SCOPES]).then((res) => {
      if (!live) return;
      setState(res.ok ? { phase: 'ready', key: res.rawKey, reason: null } : { phase: 'failed', key: null, reason: res.reason });
    });
    return () => { live = false; };
  }, [client, clientLabel, attempt]);

  if (state.phase === 'creating') return <p className="onb-muted">{t('steps.add_to_ai.key.creating', { client: clientLabel })}</p>;
  if (state.phase === 'failed') {
    return (
      <div data-testid="onb-key-failed">
        <p className="onb-error" role="alert">{t(state.reason === 'limit' ? 'steps.add_to_ai.key.limit' : 'steps.add_to_ai.key.failed')}</p>
        <div className="onb-actions">
          <button type="button" className="btn btn-secondary" onClick={() => { setState({ phase: 'creating', key: null, reason: null }); setAttempt((n) => n + 1); }}>{t('steps.add_to_ai.key.retry')}</button>
        </div>
      </div>
    );
  }
  const header = `Authorization: Bearer ${state.key}`;
  const ready = <p className="onb-note">{t('steps.add_to_ai.key.ready', { client: clientLabel })}</p>;
  const keyedValue = keyedSetup(client, { mcpUrl, key: state.key });
  if (keyedValue) {
    // The key sits inside the command or the JSON, so there is one thing to copy.
    return (
      <div data-testid="onb-key-ready">
        {ready}
        <CopyField language={keyedValue.kind === 'command' ? 'bash' : 'json'} value={keyedValue.value} multiline testId="onb-key-value" />
        {client === 'qwen' && <p className="onb-hint">{t('steps.add_to_ai.apps.qwen')}</p>}
        {client === 'other' && <CopyField label={t('steps.add_to_ai.key.header')} value={header} testId="onb-key-header" />}
      </div>
    );
  }
  return (
    <div data-testid="onb-key-ready">
      {ready}
      {client === 'curl' ? (
        <p className="onb-muted">{t('steps.add_to_ai.curl')}</p>
      ) : (
        <ol className="onb-steps">
          {['step1', 'step2', 'step3'].map((k) => <li key={k}>{t(`steps.add_to_ai.${client}.${k}`)}</li>)}
        </ol>
      )}
      <CopyField label={t('steps.add_to_ai.urlLabel')} value={mcpUrl} />
      <CopyField label={client === 'curl' ? t('steps.add_to_ai.key.label') : t('steps.add_to_ai.key.header')} value={client === 'curl' ? state.key : header} testId="onb-key-value" />
    </div>
  );
}
