import { html, type Html } from '../html.ts';
import { resource } from '../config.ts';
import { NEVER_ASKS, PROVIDERS } from './shared.ts';
import { KIND_LABEL, toolsOfKind, type ToolKind } from './tools.ts';

const KINDS: ToolKind[] = ['reads', 'changes', 'sends', 'deletes'];

export const homeMeta = {
  title: 'MCPEmails Mailboxes: Microsoft, Fastmail and Zoho mail in Claude',
  description: 'A connector that lets Claude read, draft, organize, send and delete email in the Microsoft, Fastmail and Zoho mailboxes you sign in to.',
};

export function homeBody(): Html {
  return html`
<h1>MCPEmails Mailboxes</h1>
<p>MCPEmails Mailboxes is a connector that lets Claude read, draft, organize, send and delete email in the Microsoft, Fastmail and Zoho mailboxes you sign in to.</p>

<h2>How it works</h2>
<ol>
<li>In Claude, add a connector with the address <code>${resource()}</code>.</li>
<li>Sign in to MCPEmails with Google or with a code sent to your email address. If the address has no MCPEmails account, signing in creates a free one.</li>
<li>Sign in to your mailbox on Microsoft's, Fastmail's or Zoho's own page, then choose which mailboxes Claude gets and what it may do in them. Reading is always included. Sending, drafts and organizing can be left out, and deleting is off until you tick it.</li>
</ol>
<p>The <a href="/docs">documentation</a> has every step.</p>

<h2>Mailboxes that work</h2>
<ul>${PROVIDERS.map((p) => html`<li><strong>${p.name}</strong>: ${p.covers}</li>`)}</ul>
<p>A free MCPEmails account includes one mailbox and a monthly usage allowance. Paid plans include more mailboxes and use, described on the <a href="https://mcpemails.com/pricing">MCPEmails pricing page</a>. Mailboxes on the same account can be used in the same conversation.</p>

<h2>What Claude can do</h2>
<p>The connector has ${String(KINDS.reduce((n, kind) => n + toolsOfKind(kind).length, 0))} tools. Each one does a single thing.</p>
<table>
<tr><th>Kind</th><th>Tools</th></tr>
${KINDS.map((kind) => html`<tr><td>${KIND_LABEL[kind]}</td><td>${toolsOfKind(kind).map((tool, i) => html`${i > 0 && ', '}<code>${tool.name}</code>`)}</td></tr>`)}
</table>
<p>What each tool does is listed in the <a href="/docs#tools">documentation</a>.</p>

<h2>What is never done</h2>
<ul>
<li>${NEVER_ASKS} You sign in to a mailbox only on your provider's own page.</li>
<li>Nothing is sent unless you gave the send permission and Claude calls a send tool.</li>
<li>No message is deleted unless you gave the delete permission and Claude calls a delete tool. Deleting drafts and empty folders is part of the drafts and organize permissions.</li>
<li>Claude reaches only the mailboxes you ticked when you approved the connection.</li>
<li>The mail Claude reads is fetched from your provider for that request and is not stored by MCPEmails. An email sent through the connector is handed to your provider and is not stored. The <a href="/privacy#not-stored">privacy policy</a> has the details.</li>
</ul>

<p><a href="/docs">Documentation</a> · <a href="/privacy">Privacy</a> · <a href="/support">Support</a></p>`;
}
