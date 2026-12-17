'use client';

import { useState } from 'react';
import { InboxStep } from '../../../../components/onboarding/steps/InboxStep';
import { ClientLogo } from '../../../../components/onboarding/ClientLogo';
import { CopyField } from '../../../../components/onboarding/steps/ConnectParts';
import { getInstallAction, claudeInstallHref, cursorWebInstallHref, vscodeWebInstallHref } from '@/lib/clients/install-links.mjs';
import { customChatGPTSetup } from '@/lib/clients/custom-setup.mjs';
import { configSnippet, openClientHref, usesApiKey } from '@/lib/onboarding/connect-steps.mjs';
import { CHIP_CLIENT_LABELS } from '@/lib/onboarding/clients.mjs';

const server = 'https://staging.mcpemails.com/api/mcp';
const clients = { ...CHIP_CLIENT_LABELS, codex: 'Codex', other: 'Other MCP assistant' };
const primary = ['claude', 'chatgpt', 'cursor', 'vscode', 'claude_code', 'codex', 'gemini'];
// Claude's Apple app-site association explicitly excludes this fragment.
// Without it, the prefilled modal opens the native app, even via a redirect.
const addClaude = claudeInstallHref(server) + '#no_universal_links';
const connectors = 'https://claude.ai/customize/connectors';

function Logo({ client, size }) {
  if (client !== 'codex' && client !== 'other') return <ClientLogo client={client} size={size} />;
  return <span aria-hidden="true" className="setup-icon" style={{ width: size, height: size }}>{client === 'codex' ? '>_' : '•••'}</span>;
}

function Guide({ client, back, safari }) {
  const name = clients[client];
  const action = getInstallAction(client, { mcpUrl: server });
  const chat = customChatGPTSetup(client, server, 'en');
  const snippet = configSnippet(client, server);
  const desktop = client === 'cursor' ? cursorWebInstallHref(server) : client === 'vscode' ? vscodeWebInstallHref(server) : null;
  const link = client === 'claude' ? addClaude : chat?.href ?? openClientHref(client);
  const command = action?.command ?? snippet?.text ?? desktop ?? server;
  const copy = <CopyField label={desktop ? 'Installation link' : action?.command ? 'Terminal command' : snippet ? 'Configuration' : 'Server address'}
    value={command} multiline={!!snippet} testId="setup-copy" />;
  return <>
    <button className="setup-back" type="button" onClick={back}>‹ All assistants</button>
    <Logo client={client} size={54} />
    <h1>Connect {name}</h1>
    {client === 'claude' ? <>
      <p>Open Claude in this browser. The MCPEmails server address is filled in for you.</p>
      <ol>
        <li>Choose <strong>Continue</strong>, then <strong>Sign in now</strong> and <strong>Add</strong>.</li>
        <li>Choose the inboxes and permissions you want to share. Review access before allowing it.</li>
      </ol>
      <a className="btn btn-primary" href={link} data-testid="add-claude">Add MCPEmails to Claude</a>
      <div className="setup-existing">
        <strong>Already added MCPEmails?</strong>
        <p>Find MCPEmails in your connectors and choose <strong>Connect</strong>.</p>
        <a href={safari ? connectors + '#no_universal_links' : connectors} data-testid="existing-claude">Open Claude connectors ↗</a>
      </div>
    </> : chat ? <>
      <ol>{chat.steps.map(step => <li key={step}>{step}</li>)}</ol>
      <a className="btn btn-primary" href={link}>Open ChatGPT Plugins</a>
      <p>{chat.note}</p>
    </> : <>
      {client === 'muse' ? <>
        <p>Open Muse and add MCPEmails as a Streamable HTTP connector with OAuth. Use the address below.</p>
        <a className="btn btn-primary" href={link}>Open Muse</a>
      </> : <p>{desktop ? 'Send this install link to your computer and open it there.' :
        action?.command ? 'On your computer, run this command in Terminal.' :
        snippet ? 'Merge this configuration into ' + snippet.file + ' on your computer.' :
        'Add MCPEmails as a Streamable HTTP server using the address below.'}</p>}
      {usesApiKey(client) && <p>Create a key in API keys on your computer with only the permissions you need. Keep the key private and use it as a Bearer token.</p>}
      {action?.note && <p>{action.note}</p>}
    </>}
    {client === 'claude' ? <details className="setup-manual">
      <summary>Manual setup</summary>
      <p>In Claude, open Customize → Connectors → Add → Custom → Web. Enter MCPEmails and paste the server address.</p>
      {copy}
    </details> : copy}
    {!link && <button className="btn btn-secondary" type="button" onClick={async () => {
      try { await navigator.share({ title: 'MCPEmails for ' + name, text: command }); } catch { /* Copy stays available. */ }
    }} hidden={typeof navigator !== 'undefined' && !navigator.share}>Share setup details</button>}
    {safari && <p className="setup-hint">{client === 'claude' || client === 'chatgpt'
      ? 'This window closes when MCPEmails confirms the connection. If sign-in needs another app, close this window and choose Open in external browser in Settings.'
      : 'Close this window to return to MCPEmails.'}</p>}
    {link && !safari && <p className="setup-hint">Stay in this browser for sign-in. After connecting, close this tab to return to MCPEmails.</p>}
  </>;
}

function Assistant({ safari }) {
  const [client, choose] = useState(null);
  if (client) return <Guide safari={safari} client={client} back={() => choose(null)} />;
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
    {safari && <p className="setup-hint">Connect Claude or ChatGPT here and this window closes when MCPEmails confirms the connection. For other assistants, close it to return to MCPEmails.</p>}
  </>;
}

export function MobileSetup({ task, returned, safari }) {
  const [done, setDone] = useState(false);
  return <main className="onb-root mobile-setup" data-testid={'mobile-' + task}>
    <div className="setup-sheet">
      <div className="setup-brand">
        <img src="/logo-mark.svg" width="36" height="36" alt="" /> MCPEmails
        <span className="setup-stage" role="note" aria-label="Staging environment">STAGING</span>
      </div>
      {task === 'assistant' ? <Assistant safari={safari} /> : done || returned ? <>
        <h1>{done ? 'Inbox connected' : 'Back from Microsoft'}</h1>
        <p>Return to MCPEmails to check the connection and continue setup.</p>
      </> : <InboxStep step="inbox" returnTo="/onboarding/mobile/inbox" onProof={() => setDone(true)} />}
      {safari && task !== 'assistant' && <p className="setup-hint">Close this window to return to MCPEmails.</p>}
      {!safari && <a className="setup-return" href="mcpemails-dev://browser/complete">Return to MCPEmails</a>}
    </div>
  </main>;
}
