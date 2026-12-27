'use client';

import { CHATGPT_DIRECTORY_LISTING_URL } from '@/lib/connect/chatgpt.mjs';
import { useState, useSyncExternalStore } from 'react';
import { useLocale } from 'next-intl';
import { assistantCopy } from './assistant-copy.mjs';
import { MobileInbox } from './MobileInbox';
import { ClientLogo } from '../../../../components/onboarding/ClientLogo';
import { CopyField } from '../../../../components/onboarding/steps/ConnectParts';
import { claudeInstallHref, museInstallHref, cursorWebInstallHref, vscodeWebInstallHref } from '@/lib/clients/install-links.mjs';
import { customChatGPTSetup } from '@/lib/clients/custom-setup.mjs';
import { inboxCountCommand, clineCommand, mobileConfig, museSetupPrompt, desktopSteps, header, createKey, keyAdvice } from '@/lib/onboarding/mobile-guides.mjs';
import { openClientHref, usesApiKey } from '@/lib/onboarding/connect-steps.mjs';
import { CHIP_CLIENT_LABELS, PRIMARY_CHIP_CLIENTS as primary } from '@/lib/onboarding/clients.mjs';
import { setupAction, worksOnPhone } from '@/lib/onboarding/setup-action.mjs';

const subscribe = () => () => {};
const canUseShare = () => typeof navigator !== 'undefined' && typeof navigator.share === 'function';
const serverShare = () => false;

// Microsoft Copilot takes no server of ours, so there are no steps to show.
const clients = Object.fromEntries(Object.entries({ ...CHIP_CLIENT_LABELS, other: 'Other MCP assistant' }).filter(([id]) => id !== 'copilot'));
const connectors = 'https://claude.ai/customize/connectors';

function Logo({ client, size }) {
  if (client !== 'codex' && client !== 'other') return <ClientLogo client={client} size={size} />;
  return <span aria-hidden="true" className="setup-icon" style={{ width: size, height: size }}>{client === 'codex' ? '>_' : '•••'}</span>;
}

function Guide({ client, back, safari, server, existing }) {
  const locale = useLocale();
  const t = assistantCopy(locale);
  const [installed, setInstalled] = useState(existing);
  const [fallback, setFallback] = useState(false);
  const canShare = useSyncExternalStore(subscribe, canUseShare, serverShare);
  const share = async text => {
    try { await navigator.share({ title: 'MCPEmails', text }); }
    catch (error) { if (error?.name !== 'AbortError') setFallback(true); }
  };
  // The fragment excludes this URL from Claude's Apple app-site association.
  const addClaude = claudeInstallHref(server) + '#no_universal_links';
  const name = clients[client];
  const action = setupAction(client, { mcpUrl: server, locale });
  const json = action?.copy?.find((f) => f.key === 'json')?.value;
  // An assistant whose install page opens in the browser on this phone.
  const web = !['claude', 'chatgpt', 'muse'].includes(client) && worksOnPhone(client, action) ? action?.href : null;
  const chat = customChatGPTSetup(client, server, locale);
  const snippet = mobileConfig(client, server);
  const desktop = client === 'cursor' ? cursorWebInstallHref(server) : client === 'vscode' ? vscodeWebInstallHref(server) : null;
  const link = client === 'claude' ? addClaude : client === 'muse' ? museInstallHref(museSetupPrompt(server)) : chat?.href ?? openClientHref(client) ?? web;
  const cli = client === 'curl' ? inboxCountCommand(server) : client === 'cline' ? clineCommand(server) : action?.command;
  const command = cli ?? snippet?.text ?? desktop ?? json ?? server;
  const step = desktopSteps[client] ?? action?.after ?? (desktop ? 'Send this install link to your computer and open it there.' :
    action?.command ? 'On your computer, run this command in Terminal from your project folder.' :
    snippet ? 'Merge this configuration into ' + snippet.file + ' on your computer.' :
    'Add MCPEmails as a Streamable HTTP server using the address below.');
  const key = client === 'curl' ? 'Use API keys on your signed-in computer. Revoke the test key when finished.'
    : usesApiKey(client) ? [keyAdvice, 'For key access only: ' + createKey, header].join(' ') : '';
  const note = client === 'claude_code' ? 'Run claude mcp login mcpemails in that folder. For a terminal without a browser, use claude mcp login --no-browser mcpemails.'
    : action?.note;
  const shareSteps = [name, step, command, key, key && new URL('/dashboard/keys', server).href, note, desktop && server].filter(Boolean).join('\n\n');
  const closeHint = <p className="setup-hint">{safari ? t.retry : t.back}</p>;
  const copy = <CopyField label={desktop ? 'Installation link' : cli ? 'Terminal command' : snippet || json ? 'Configuration' : 'Server address'}
    value={command} multiline={!!snippet || !!json || command.includes('\n')} testId="setup-copy" />;
  return <>
    <button className="setup-back" type="button" onClick={back}>‹ All assistants</button>
    <Logo client={client} size={54} />
    <h1>Connect {name}</h1>
    {client === 'claude' ? <>
      <p><strong>{new URL(server).hostname}</strong> · {t.review}</p>
      <a className="btn btn-primary" href={link} data-testid="add-claude">Add MCPEmails to Claude</a>
      {closeHint}
      <div className="setup-existing">
        <strong>{t.existing}</strong>
        <a href={safari ? connectors + '#no_universal_links' : connectors} data-testid="existing-claude">Open Claude connectors ↗</a>
        <p>{t.duplicate}</p>
      </div>
      <p>{t.banner}</p>
    </> : client === 'chatgpt' ? <>
      <div className="assistant-choices">
        <button type="button" aria-pressed={!installed} onClick={() => setInstalled(false)}>{t.first}</button>
        <button type="button" aria-pressed={installed} onClick={() => setInstalled(true)}>{t.installed}</button>
      </div>
      {installed ? <>
        <p><strong>{chat ? 'MCPEmails STAGING' : 'Any Mailbox'}</strong></p>
        <p>{t.switch}</p>
      </> : chat ? <>
        <p>{t.app}</p>
        {copy}
        {canShare && <button className="btn btn-secondary" type="button" onClick={() =>
          share([t.app, chat.href, ...chat.steps, server, chat.note].join('\n\n'))}>{t.share}</button>}
        {fallback && <p>{chat.href}</p>}
        <ol>{chat.steps.map(step => <li key={step}>{step}</li>)}</ol>
        <p>{chat.note} <a href={chat.guide}>{t.help}</a></p>
      </> : <p>{t.directory}</p>}
      <a className="btn btn-primary" href={chat?.href ?? CHATGPT_DIRECTORY_LISTING_URL}>Open ChatGPT Plugins</a>
      {closeHint}
      {installed && <aside className="setup-existing" data-testid="chatgpt-linked">
        <strong>“{t.linked}”</strong>
        <p>{t.cancel}</p>
        <CopyField label="ChatGPT" value={t.count} testId="chatgpt-count" multiline />
        <p>{t.change}</p>
      </aside>}
    </> : <>
      {client === 'muse' ? <>
        <p>{t.muse}</p>
        {copy}
        <CopyField label="Setup prompt" value={museSetupPrompt(server)} multiline testId="setup-prompt" />
        <a className="btn btn-primary" href={link}>Open Muse</a>
        {closeHint}
      </> : <p>{step}</p>}
      {web && <a className="btn btn-primary" href={web} data-testid="open-web">{action.label}</a>}
      {key && <p>{key}</p>}
      {note && <p>{note}</p>}
      {(desktop || client === 'cline') && <CopyField label="Server address" value={server} testId="setup-server" />}
      {safari && !link && <p className="setup-hint">Close this window to return to MCPEmails.</p>}
    </>}
    {client === 'claude' ? <details className="setup-manual">
      <summary>Manual setup</summary>
      <p>{t.manual}</p>
      {copy}
    </details> : client !== 'chatgpt' && client !== 'muse' && copy}
    {!link && canShare && <button className="btn btn-secondary" type="button" onClick={() => share(shareSteps)}>{t.share}</button>}
  </>;
}

function Assistant({ safari, server, initialClient }) {
  const [client, choose] = useState(['claude', 'chatgpt', 'muse', 'chatgpt_existing'].includes(initialClient) ? initialClient : null);
  if (client) return <Guide server={server} safari={safari} client={client === 'chatgpt_existing' ? 'chatgpt' : client} existing={client === 'chatgpt_existing'} back={() => { choose(null); window.scrollTo(0, 0); }} />;
  const item = id => <button key={id} type="button" data-testid={'choose-' + id}
    onClick={() => { choose(id); window.scrollTo(0, 0); }}>
    <Logo client={id} size={36} />{clients[id]}<span aria-hidden="true">›</span>
  </button>;
  return <>
    <h1>Choose your assistant</h1>
    <p>Get the setup steps for the app you use. You’ll choose what to share before granting access.</p>
    <div className="setup-options">
      {primary.map(item)}
      <details><summary>More assistants</summary>
        {Object.keys(clients).filter(id => !primary.includes(id)).map(item)}
      </details>
    </div>
  </>;
}

export function MobileSetup({ scheme, server, task, returned, safari, initialClient }) {
  return <main className="onb-root mobile-setup" data-testid={'mobile-' + task}>
    <div className="setup-sheet">
      <div className="setup-brand">
        <img src="/logo-mark.svg" width="36" height="36" alt="" /> MCPEmails
        {scheme === 'mcpemails-dev' && <span className="setup-stage" role="note" aria-label="Staging environment">STAGING</span>}
      </div>
      {task === 'assistant' ? <>
        <Assistant initialClient={initialClient} server={server} safari={safari} />
        {!safari && <a className="setup-return" href={scheme + '://browser/complete'}>Return to MCPEmails</a>}
      </> : <MobileInbox scheme={scheme} safari={safari} returned={returned} />}
    </div>
  </main>;
}
