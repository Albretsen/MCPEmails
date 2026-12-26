import { html, type Html } from '../html.ts';
import { resource } from '../config.ts';
import { NEVER_ASKS, PROVIDERS, SECURITY_EMAIL, SUPPORT_EMAIL } from './shared.ts';
import {
  INBOX_CATALOG, INBOX_SCOPES, KIND_LABEL, SCOPE_LABEL, SCOPE_MEANING, SEND_MAX_BYTES,
  formatMb, toolKind, toolLimits, toolsOfScope,
} from './tools.ts';

export const docsMeta = {
  title: 'Documentation: MCPEmails Mailboxes',
  description: 'How to connect Microsoft, Fastmail and Zoho mailboxes to Claude with MCPEmails Mailboxes, what each tool does, and how to remove access.',
};

/** The name Claude Code knows the connector by in the commands below. */
const CLI_NAME = 'mcpemails-mailboxes';

const EXAMPLES: ReadonlyArray<readonly [string, string]> = [
  ['What arrived in my work mailbox since yesterday that needs an answer from me?',
    'Claude lists and reads recent messages with email_list, email_search and email_read. Nothing is changed and messages stay unread.'],
  ['Find the invoice from the print shop in any of my mailboxes and tell me the total.',
    'Claude calls inbox_list, searches each mailbox with email_search, and reads the PDF with email_extract.'],
  ['Draft a reply to the last message from Dana saying Thursday works. Do not send it.',
    'Claude finds the message and saves a reply with draft_reply. The draft is in the Drafts folder of that mailbox for you to check.'],
  ['Send the draft we just wrote.',
    'Claude calls draft_send. The email leaves the mailbox. This needs the send permission.'],
  ['Move every newsletter from last month to a folder called Reading, and delete the ones from 2023.',
    'Claude creates the folder with folder_create, moves messages with email_move_batch, and moves the old ones to Trash with email_delete_batch.'],
];

export function docsBody(): Html {
  const url = resource();
  return html`
<h1>Documentation</h1>
<p>MCPEmails Mailboxes connects the Microsoft, Fastmail and Zoho mailboxes you sign in to with Claude. This page covers setup, permissions, every tool, and how to remove access.</p>
<p class="soft">On this page: <a href="#need">What you need</a> · <a href="#claude">Connect in Claude</a> · <a href="#claude-code">Connect in Claude Code</a> · <a href="#mailbox">Mailbox sign-in</a> · <a href="#permissions">Permissions</a> · <a href="#tools">Tools</a> · <a href="#limits">Limits</a> · <a href="#examples">Examples</a> · <a href="#sending">Sending and deleting</a> · <a href="#manage">Add, remove, sign in again</a> · <a href="#disconnect">Disconnect and revoke</a> · <a href="#troubleshooting">Troubleshooting</a> · <a href="#security">Security</a> · <a href="#contact">Contact</a></p>

<h2 id="need">What you need</h2>
<ul>
<li>Claude on the web, the Claude desktop app, or Claude Code.</li>
<li>An email address where you can receive a sign-in code. It becomes your MCPEmails account.</li>
<li>At least one mailbox at one of these providers:
<ul>${PROVIDERS.map((p) => html`<li><strong>${p.name}</strong>: ${p.covers}</li>`)}</ul></li>
</ul>
<p>${NEVER_ASKS} Every mailbox sign-in happens on the provider's own page.</p>

<h2 id="claude">Connect in Claude (web and desktop)</h2>
<ol>
<li>Open <strong>Settings</strong>, then <strong>Connectors</strong>.</li>
<li>Choose <strong>Add custom connector</strong>. Enter the name <code>MCPEmails Mailboxes</code> and the address <code>${url}</code>, then choose <strong>Add</strong>.</li>
<li>Choose <strong>Connect</strong>. A browser page on this site opens.</li>
<li>Enter your email address, then the code MCPEmails sends to it.</li>
<li>Choose <strong>Microsoft</strong>, <strong>Fastmail</strong> or <strong>Zoho</strong> and sign in on that provider's page. Repeat for each mailbox you want.</li>
<li>Tick the mailboxes and the permissions Claude should get, then approve. You return to Claude with the connector connected.</li>
</ol>

<h2 id="claude-code">Connect in Claude Code</h2>
<p>Run this in a terminal:</p>
<p><code>claude mcp add --transport http ${CLI_NAME} ${url}</code></p>
<p>Then start Claude Code, run <code>/mcp</code>, pick <code>${CLI_NAME}</code> and choose to authenticate. Your browser opens the same sign-in pages as above.</p>

<h2 id="mailbox">Mailbox sign-in</h2>
<h3>Microsoft</h3>
<p>You sign in on Microsoft's page and Microsoft shows the access it will grant: read and write access to your mail, sending mail as you, and keeping that access until you remove it. Personal accounts and Microsoft 365 work or school accounts both work.</p>
<p>Many organisations require an administrator to approve a new app. If Microsoft shows a message that administrator approval is needed, ask your Microsoft 365 administrator to approve the app named MCPEmails for your organisation, then sign in again. Until that is done the mailbox cannot be connected.</p>
<h3>Fastmail</h3>
<p>You sign in on Fastmail's page and approve access to mail. That is the only access requested. Contacts, calendars and files are not included.</p>
<h3>Zoho</h3>
<p>You sign in on Zoho's page for your region and approve access to Zoho Mail. Zoho must allow mail access from other apps for the mailbox. Zoho's free plan does not include it, and on other plans an administrator can switch it off. When it is off, the sign-in completes at Zoho but the mailbox is not connected.</p>

<h2 id="permissions">Permissions</h2>
<p>When you approve the connection you see five permissions. Each can be unticked, and Claude then cannot call the tools under it. The mailboxes are ticked the same way: a connection reaches only the mailboxes ticked when it was approved.</p>
<table>
<tr><th>Permission</th><th>Allows</th><th>Tools</th></tr>
${INBOX_SCOPES.map((scope) => html`<tr><td><strong>${SCOPE_LABEL[scope]}</strong><br><code>${scope}</code></td><td>${SCOPE_MEANING[scope]}</td><td>${toolsOfScope(scope).map((tool, i) => html`${i > 0 && ', '}<code>${tool.name}</code>`)}</td></tr>`)}
</table>
<p>To change permissions later, disconnect the connector in Claude and connect it again.</p>

<h2 id="tools">Tools</h2>
<p>These are all ${String(INBOX_CATALOG.length)} tools. The table is generated from the list the connector serves to Claude.</p>
<table>
<tr><th>Tool</th><th>What it does</th><th>Kind</th></tr>
${INBOX_CATALOG.map((tool) => html`<tr id="tool-${tool.name}"><td><code>${tool.name}</code><br><span class="soft">${tool.title}</span></td><td>${tool.description}${toolLimits(tool).length > 0 && html`<br><span class="soft">${toolLimits(tool).join('. ')}.</span>`}</td><td>${KIND_LABEL[toolKind(tool)]}</td></tr>`)}
</table>
<p>No tool changes who has access to a mailbox, changes mailbox settings or rules, creates or changes calendar events or contacts, schedules anything to run later, or makes a payment.</p>

<h2 id="limits">Limits</h2>
<ul>
<li>The limits of each tool, such as how many messages one call can list, read, move or delete, are in the table above.</li>
<li>Files attached to one email or draft can total ${formatMb(SEND_MAX_BYTES)}, in at most 20 files. Your provider can set a lower limit.</li>
<li>Claude limits how much a single tool result can hold, so very large attachments may not fit in a conversation.</li>
</ul>

<h2 id="examples">Example prompts</h2>
<table>
<tr><th>You ask</th><th>What happens</th></tr>
${EXAMPLES.map(([prompt, result]) => html`<tr><td>${prompt}</td><td>${result}</td></tr>`)}
</table>

<h2 id="sending">How sending and deleting behave</h2>
<ul>
<li><strong>Sending.</strong> <code>email_send</code>, <code>email_reply</code>, <code>email_forward</code> and <code>draft_send</code> send from your mailbox as you. A sent email cannot be recalled. The send tools exist only when the send permission was ticked.</li>
<li><strong>Drafts are not sends.</strong> <code>draft_create</code>, <code>draft_reply</code> and <code>draft_update</code> save to the Drafts folder and send nothing.</li>
<li><strong>Deleting messages.</strong> <code>email_delete</code> and <code>email_delete_batch</code> move messages to Trash. They delete permanently only when Claude sets <code>permanent</code> to true, and that cannot be undone. Moving a message to Trash with <code>email_move</code> or <code>email_move_batch</code> also needs the delete permission.</li>
<li><strong>Deleting drafts and folders.</strong> <code>draft_delete</code> removes a draft for good. <code>folder_delete</code> removes a folder, and depending on the provider the messages in it are deleted with it without passing through Trash.</li>
<li><strong>Confirmation.</strong> Every tool that sends, deletes or overwrites is marked as such, so Claude can ask you before it runs one. Whether it asks is a setting in Claude. The connector itself does not ask a second time.</li>
<li><strong>Retries.</strong> A changing call can carry an idempotency key. An identical call with the same key within 24 hours runs only once, so a retry after a lost connection does not send twice. <code>send_status</code> reports whether an earlier send went out.</li>
</ul>

<h2 id="manage">Add, remove or sign in to a mailbox again</h2>
<ul>
<li><strong>Add.</strong> Open <a href="/connect">Mailboxes</a>, choose the provider and sign in on its page. Then disconnect and connect the connector again in Claude and tick the new mailbox, because a connection reaches only the mailboxes ticked when it was approved.</li>
<li><strong>Remove.</strong> Open <a href="/connect">Mailboxes</a> and choose Remove next to the mailbox. MCPEmails erases the sign-in tokens it held for it, and Claude can no longer reach it.</li>
<li><strong>Sign in again.</strong> A provider can end a sign-in, for example after a security change on your account. Tools for that mailbox then answer that it needs to be signed in again. Open <a href="/connect">Mailboxes</a> and sign in on the provider's page. You do not need to reconnect Claude.</li>
</ul>

<h2 id="disconnect">Disconnect and revoke access</h2>
<h3>In Claude</h3>
<p>Open <strong>Settings</strong>, then <strong>Connectors</strong>, open MCPEmails Mailboxes and choose <strong>Disconnect</strong> or <strong>Remove</strong>. In Claude Code, run <code>claude mcp remove ${CLI_NAME}</code>.</p>
<p>Disconnecting in Claude stops Claude from using the connector. To also end MCPEmails' access to the mailbox, remove the mailbox on <a href="/connect">Mailboxes</a> or revoke access at the provider.</p>
<h3>At Microsoft</h3>
<p>For a personal account, open <a href="https://account.live.com/consent/Manage" rel="noopener noreferrer">Microsoft account permissions</a> and remove MCPEmails. For a work or school account, open <a href="https://myapps.microsoft.com" rel="noopener noreferrer">My Apps</a> and remove it there. If an administrator approved MCPEmails for the whole organisation, only an administrator can remove that approval.</p>
<h3>At Fastmail</h3>
<p>In Fastmail, open Settings, then Privacy &amp; Security, then Connected apps &amp; API tokens, and remove MCPEmails.</p>
<h3>At Zoho</h3>
<p>In Zoho Accounts, open Sessions, then Connected Apps, and remove MCPEmails.</p>
<p>Revoking at the provider takes effect without any action from us. The mailbox then shows as needing sign-in until you remove it or sign in again.</p>

<h2 id="troubleshooting">Troubleshooting</h2>
<table>
<tr><th>What you see</th><th>What to do</th></tr>
<tr><td>Claude says the connector needs to be connected or authenticated again.</td><td>Choose Connect on the connector in Claude and approve again. Your mailboxes stay connected in MCPEmails.</td></tr>
<tr><td>Claude says no mailbox is connected.</td><td>Open <a href="/connect">Mailboxes</a>, add a mailbox, then disconnect and connect the connector again in Claude and tick it.</td></tr>
<tr><td>A mailbox you added does not show up in Claude.</td><td>The connection was approved before the mailbox existed. Disconnect and connect again in Claude and tick the mailbox.</td></tr>
<tr><td>A tool answers that the mailbox needs to be signed in again.</td><td>Open <a href="/connect">Mailboxes</a> and sign in on the provider's page.</td></tr>
<tr><td>Claude says it lacks a permission, or a send or delete tool is missing.</td><td>That permission was unticked. Disconnect and connect again in Claude and tick it.</td></tr>
<tr><td>Microsoft says administrator approval is needed.</td><td>Ask your Microsoft 365 administrator to approve the app named MCPEmails, then sign in again.</td></tr>
<tr><td>Zoho sign-in finishes but the mailbox is not connected.</td><td>Mail access from other apps is off for the mailbox or not part of its Zoho plan. Ask your Zoho administrator, or check the mail access settings in Zoho Mail.</td></tr>
<tr><td>The sign-in code does not arrive.</td><td>Check the spam folder and that the address is spelled correctly, then ask for a new code.</td></tr>
<tr><td>A send is refused because of size.</td><td>Attachments can total ${formatMb(SEND_MAX_BYTES)}, and your provider can set a lower limit. Send fewer or smaller files.</td></tr>
<tr><td>Something else.</td><td>Write to <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>. The <a href="/support">support page</a> lists what to include.</td></tr>
</table>

<h2 id="security">Security notes</h2>
<ul>
<li>${NEVER_ASKS} MCPEmails receives sign-in tokens from Microsoft, Fastmail or Zoho and stores them encrypted with AES-256-GCM. The key is kept apart from the database.</li>
<li>The tokens Claude holds for this connector are stored by MCPEmails only as SHA-256 hashes, and they work only at <code>${url}</code>. An access token is valid for one hour and Claude renews it by itself. A connection that is not used for 180 days ends, and Claude then asks you to connect again.</li>
<li>Mail is fetched from your provider when Claude calls a tool and returned in the same response. MCPEmails keeps no copy of the mail Claude reads.</li>
<li>An email can contain text written to steer an AI assistant. MCPEmails does not scan mail for such text and does not block it. Read what Claude proposes before you approve a send or a delete, and untick the send and delete permissions if you do not need them.</li>
<li>Each tool call is recorded with the tool name, the mailbox, the time and whether it succeeded. Subjects, bodies and recipients are not recorded.</li>
<li>Report a vulnerability to <a href="mailto:${SECURITY_EMAIL}">${SECURITY_EMAIL}</a>.</li>
</ul>
<p>The <a href="/privacy">privacy policy</a> says what is stored and for how long.</p>

<h2 id="contact">Contact</h2>
<p>Write to <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>, or see <a href="/support">Support</a>. MCPEmails Mailboxes is provided by Albretsen AS, Norway, under these <a href="/terms">terms</a>.</p>`;
}
