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

/**
 * The one place this site says how other MCPEmails products connect a mailbox.
 * The pages test removes it, like NEVER_ASKS, before it looks for the word.
 */
export const APP_PASSWORD_MAILBOXES = 'Other MCPEmails products can also connect a mailbox with an app password. A mailbox connected that way is never available on this connector, and this site has no field for a mailbox password.';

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
<p class="soft">On this page: <a href="#need">What you need</a> · <a href="#claude">Connect in Claude</a> · <a href="#claude-code">Connect in Claude Code</a> · <a href="#account">Your MCPEmails account</a> · <a href="#mailbox">Mailbox sign-in</a> · <a href="#permissions">Permissions</a> · <a href="#tools">Tools</a> · <a href="#limits">Limits</a> · <a href="#examples">Examples</a> · <a href="#sending">Sending and deleting</a> · <a href="#manage">Add, remove, sign in again</a> · <a href="#disconnect">Disconnect and revoke</a> · <a href="#troubleshooting">Troubleshooting</a> · <a href="#security">Security</a> · <a href="#contact">Contact</a></p>

<h2 id="need">What you need</h2>
<ul>
<li>Claude on the web, the Claude desktop app, or Claude Code.</li>
<li>An MCPEmails account. You sign in with Google or with a code sent to your email address. If the address has no account yet, signing in creates a free one. What a free account includes is under <a href="#limits">Limits</a>.</li>
<li>At least one mailbox at one of these providers:
<ul>${PROVIDERS.map((p) => html`<li><strong>${p.name}</strong>: ${p.covers}</li>`)}</ul></li>
</ul>
<p>${NEVER_ASKS} Every mailbox sign-in happens on the provider's own page.</p>

<h2 id="claude">Connect in Claude (web and desktop)</h2>
<ol>
<li>Open Claude's <a href="https://claude.ai/customize/connectors">connectors page</a>.</li>
<li>Choose <strong>Add</strong>, then <strong>Add custom connector</strong>. Enter the address <code>${url}</code>, choose <strong>Continue</strong>, check that the name is MCPEmails Mailboxes, then choose <strong>Add</strong>.</li>
<li>Choose <strong>Connect</strong>. A browser page on this site opens.</li>
<li>Sign in to MCPEmails. Choose <strong>Continue with Google</strong>, or enter your email address and then the code MCPEmails sends to it.</li>
<li>Choose <strong>Continue with Microsoft</strong>, <strong>Fastmail</strong> or <strong>Zoho</strong> and sign in on that provider's page. If your account includes more than one mailbox, open <strong>Connect or sign in to another mailbox</strong> on the page that follows to add the next one.</li>
<li>Tick the mailboxes and the permissions Claude should get, then choose <strong>Allow</strong>. You return to Claude with the connector connected.</li>
</ol>

<h2 id="claude-code">Connect in Claude Code</h2>
<p>Run this in a terminal:</p>
<p><code>claude mcp add --transport http ${CLI_NAME} ${url}</code></p>
<p>Then start Claude Code, run <code>/mcp</code>, pick <code>${CLI_NAME}</code> and choose to authenticate. Your browser opens the same sign-in pages as above.</p>

<h2 id="account">Your MCPEmails account</h2>
<ul>
<li><strong>Two ways to sign in.</strong> Google, or a code sent to your email address. A code works for one hour and only once. After too many tries the page asks you to wait an hour.</li>
<li><strong>New here.</strong> If the address has no MCPEmails account, signing in creates a free one. A free account includes one mailbox and a monthly usage allowance, described under <a href="#limits">Limits</a>. The setup emails MCPEmails otherwise sends to new accounts are switched off for an account created here. The <a href="/privacy#stored">privacy policy</a> lists what is recorded about the signup.</li>
<li><strong>Already a customer.</strong> Sign in with the address of your MCPEmails account. It is the same account. Mailboxes you connected to it by signing in on Microsoft's, Fastmail's or Zoho's own page are listed here as well. ${APP_PASSWORD_MAILBOXES}</li>
<li><strong>An account whose address was never confirmed.</strong> An account created elsewhere in MCPEmails without a confirmed address cannot be opened with a code. The page asks you to continue with Google instead. That confirms the address. It also signs the account out everywhere and turns off the keys and app connections made before. If the address is not a Google account, write to <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>.</li>
<li><strong>Organisation sign-in.</strong> An address that has to sign in to MCPEmails through its organisation's own sign-in cannot sign in on this site.</li>
<li><strong>Shared accounts.</strong> If you are a member of someone else's MCPEmails account, your role there decides whether you can connect or remove a mailbox, and it can limit the permissions you can give to reading.</li>
</ul>

<h2 id="mailbox">Mailbox sign-in</h2>
<h3>Microsoft</h3>
<p>You sign in on Microsoft's page and Microsoft shows the access it will grant: read and write access to your mail, sending mail as you, and keeping that access until you remove it. Personal accounts and Microsoft 365 work or school accounts both work.</p>
<p>Many organisations require an administrator to approve a new app. If Microsoft shows a message that administrator approval is needed, ask your Microsoft 365 administrator to approve the app named MCPEmails for your organisation, then sign in again. Until that is done the mailbox cannot be connected.</p>
<h3>Fastmail</h3>
<p>You sign in on Fastmail's page and approve access to mail. That is the only access requested. Contacts, calendars and files are not included.</p>
<h3>Zoho</h3>
<p>You sign in on Zoho's page for your region and approve access to Zoho Mail. Zoho must allow mail access from other apps for the mailbox. Zoho's free plan does not include it, and on other plans an administrator can switch it off. When it is off, the sign-in completes at Zoho but the mailbox is not connected.</p>

<h2 id="permissions">Permissions</h2>
<p>When you approve the connection you see five permissions. Read mail is always part of a connection and cannot be unticked. The other four can each be left out. Delete mail starts unticked, and the other three start ticked. Claude still sees every tool in its list, but a call to a tool whose permission was left out is refused and nothing is done. The mailboxes are ticked the same way: a connection reaches only the mailboxes ticked when it was approved. A mailbox that needs a new sign-in cannot be ticked until you have signed in to it again.</p>
<table>
<tr><th>Permission</th><th>Allows</th><th>Tools</th></tr>
${INBOX_SCOPES.map((scope) => html`<tr><td><strong>${SCOPE_LABEL[scope]}</strong><br><code>${scope}</code></td><td>${SCOPE_MEANING[scope]}</td><td>${toolsOfScope(scope).map((tool, i) => html`${i > 0 && ', '}<code>${tool.name}</code>`)}</td></tr>`)}
</table>
<p>No message is deleted unless you gave the delete permission and Claude calls a delete tool. Deleting drafts is part of the drafts permission, and deleting empty folders is part of the organize permission.</p>
<p id="again">To change permissions or mailboxes later, connect Claude again: open <a href="/connect">Mailboxes</a>, choose <strong>Disconnect</strong> next to <strong>claude.ai</strong> under <strong>Apps with access</strong>, then choose <strong>Connect</strong> on the connector in Claude.</p>

<h2 id="tools">Tools</h2>
<p>These are all ${String(INBOX_CATALOG.length)} tools. The table is generated from the list the connector serves to Claude.</p>
<table>
<tr><th>Tool</th><th>What it does</th><th>Kind</th></tr>
${INBOX_CATALOG.map((tool) => html`<tr id="tool-${tool.name}"><td><code>${tool.name}</code><br><span class="soft">${tool.title}</span></td><td>${tool.description}${toolLimits(tool).length > 0 && html`<br><span class="soft">${toolLimits(tool).join('. ')}.</span>`}</td><td>${KIND_LABEL[toolKind(tool)]}</td></tr>`)}
</table>
<p>No tool changes who has access to a mailbox, changes mailbox settings or rules, creates or changes calendar events or contacts, schedules anything to run later, or makes a payment.</p>

<h2 id="limits">Limits</h2>
<ul>
<li><strong>Mailboxes.</strong> A free MCPEmails account includes one mailbox. Every mailbox on the account counts, also one connected in another MCPEmails product.</li>
<li><strong>Usage allowance.</strong> A free account includes a monthly usage allowance. When it is used up, listing, searching, reading, organizing, drafting and sending are refused until it resets at the start of the next month, and Claude says when that is. A new account is not counted for its first days.</li>
<li><strong>Paid plans.</strong> Paid plans include more mailboxes and use. They are described on the <a href="https://mcpemails.com/pricing">MCPEmails pricing page</a>. That page also lists providers and features of other MCPEmails products that are not part of this connector.</li>
<li>The limits of each tool, such as how many messages one call can list, read, move or delete, are in the table above.</li>
<li>Files attached to one email or draft can total ${formatMb(SEND_MAX_BYTES)}, in at most 20 files. Your provider can set a lower limit.</li>
<li><code>email_attachment</code> returns a file of up to about 10 MB in Claude. A larger file is refused, and you get it by opening the message in your mail app. <code>email_extract</code> reads the text of files up to 25 MB.</li>
</ul>

<h2 id="examples">Example prompts</h2>
<table>
<tr><th>You ask</th><th>What happens</th></tr>
${EXAMPLES.map(([prompt, result]) => html`<tr><td>${prompt}</td><td>${result}</td></tr>`)}
</table>

<h2 id="sending">How sending and deleting behave</h2>
<ul>
<li><strong>Sending.</strong> <code>email_send</code>, <code>email_reply</code>, <code>email_forward</code> and <code>draft_send</code> send from your mailbox as you. A sent email cannot be recalled. A send tool is refused when the send permission was left out.</li>
<li><strong>A sent email is not stored.</strong> An email sent through the connector is handed to your provider and is not stored by MCPEmails. The connector never keeps an email to send it later.</li>
<li id="refused"><strong>Sends that are refused.</strong> A mailbox whose owner turned on review of outgoing mail in MCPEmails cannot send through this connector, because the connector cannot give the approval. The same goes for an email that a recipient rule of the MCPEmails account stops for review, and for a mailbox set to ask for a confirmation in the chat before each send. The same text sent to many recipients in a short time is refused as well. In each case nothing is sent, and Claude can save the email as a draft instead.</li>
<li><strong>Drafts are not sends.</strong> <code>draft_create</code>, <code>draft_reply</code> and <code>draft_update</code> save to the Drafts folder and send nothing.</li>
<li><strong>Deleting messages.</strong> <code>email_delete</code> and <code>email_delete_batch</code> move messages to Trash. They delete permanently only when Claude sets <code>permanent</code> to true, and that cannot be undone. Moving or copying a message to Trash with <code>email_move</code>, <code>email_move_batch</code> or <code>email_copy</code> also needs the Delete mail permission. On Fastmail and Zoho, so does moving or copying a message into Drafts.</li>
<li><strong>Bulk changes.</strong> A mailbox that is set in MCPEmails to review bulk changes first refuses <code>email_move_batch</code> and <code>email_delete_batch</code>, and nothing is changed. The connector cannot give that review. Make the change in your mail app, or have the mailbox owner change the setting in MCPEmails.</li>
<li><strong>Deleting drafts and folders.</strong> <code>draft_delete</code> removes a draft for good. <code>folder_delete</code> removes a folder, and depending on the provider the messages in it are deleted with it without passing through Trash. Deleting a folder that holds mail needs the delete permission as well.</li>
<li><strong>Confirmation.</strong> Every tool that sends, deletes or overwrites is marked as such, so Claude can ask you before it runs one. Whether it asks is a setting in Claude. The connector itself does not ask a second time.</li>
<li><strong>Retries.</strong> Every changing call except the folder tools can carry an idempotency key. An identical call with the same key within 24 hours runs only once, so a retry after a lost connection does not send twice. <code>send_status</code> reports whether an earlier send went out.</li>
</ul>

<h2 id="manage">Add, remove or sign in to a mailbox again</h2>
<ul>
<li><strong>Add.</strong> Open <a href="/connect">Mailboxes</a>, choose the provider and sign in on its page. Then <a href="#again">connect Claude again</a> and tick the new mailbox, because a connection reaches only the mailboxes ticked when it was approved. How many mailboxes an account includes is under <a href="#limits">Limits</a>.</li>
<li><strong>Already connected.</strong> If the address is already connected to your MCPEmails account with an app password, or through a different provider, the sign-in here changes nothing and the page says so. For a Fastmail or Zoho mailbox connected with an app password the page then offers to switch it to sign-in on the provider's own page. It stays the same mailbox in your account, and the other apps that use it keep working.</li>
<li><strong>Remove.</strong> Open <a href="/connect">Mailboxes</a>, choose Remove next to the mailbox and confirm. This removes the mailbox from your whole MCPEmails account, for everyone and every app that uses it there, not only from this connector. Emails scheduled to be sent from it are cancelled, and MCPEmails erases the sign-in tokens it held for it. Nothing in the mailbox itself changes. To stop only one app, such as Claude, use Disconnect under <a href="#disconnect">Apps with access</a> instead.</li>
<li><strong>Sign in again.</strong> A provider can end a sign-in, for example after a security change on your account. Tools for that mailbox then answer that it needs to be signed in again. Open <a href="/connect">Mailboxes</a> and sign in on the provider's page. You do not need to reconnect Claude.</li>
</ul>

<h2 id="disconnect">Disconnect and revoke access</h2>
<h3>In Claude</h3>
<p>Open Claude's <a href="https://claude.ai/customize/connectors/yours">list of your connectors</a>, select MCPEmails Mailboxes, open its menu and choose <strong>Remove</strong>. In Claude Code, run <code>claude mcp remove ${CLI_NAME}</code>.</p>
<p>Removing the connector stops Claude from using the connector. Your mailboxes stay connected to your MCPEmails account. To also end MCPEmails' access to a mailbox, remove the mailbox on <a href="/connect">Mailboxes</a>, which removes it from the whole account, or revoke access at the provider.</p>
<h3>On this site</h3>
<p>Open <a href="/connect">Mailboxes</a>. The list <strong>Apps with access</strong> shows every app that can use this connector for you. Choose <strong>Disconnect</strong> next to an app to end its access at once. Your mailboxes stay connected, and other apps keep their access.</p>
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
<tr><td>Claude says no mailbox is connected.</td><td>Open <a href="/connect">Mailboxes</a>, add a mailbox, then <a href="#again">connect Claude again</a> and tick it.</td></tr>
<tr><td>A mailbox you added does not show up in Claude.</td><td>The connection was approved before the mailbox existed. <a href="#again">Connect Claude again</a> and tick the mailbox.</td></tr>
<tr><td>A tool answers that the mailbox needs to be signed in again.</td><td>Open <a href="/connect">Mailboxes</a> and sign in on the provider's page.</td></tr>
<tr><td>Claude says the connection does not have the permission a call needs.</td><td>That permission was left out when the connection was approved. Delete mail is unticked unless you tick it. <a href="#again">Connect Claude again</a> and tick it.</td></tr>
<tr><td>Claude says an email needs an approval that this connection cannot give.</td><td>The send was <a href="#refused">refused</a> and nothing was sent. Ask Claude to save a draft and send it from your mail app.</td></tr>
<tr><td>Claude says the mailbox is set to review bulk changes first.</td><td>Nothing was changed, and the connector cannot give that review. Make the change in your mail app, or have the mailbox owner change the setting in MCPEmails.</td></tr>
<tr><td>Claude says the mailbox asks for a confirmation before each send.</td><td>That is a setting of the MCPEmails account for this mailbox, and this connector cannot give the confirmation. Ask Claude to save a draft and send it from your mail app.</td></tr>
<tr><td>Claude says a file is too large to return.</td><td><code>email_attachment</code> returns up to about 10 MB in Claude. Open the message in your mail app to get the file, or ask for its text with <code>email_extract</code>.</td></tr>
<tr><td>The sign-in page says the account needs one more check.</td><td>The account was created elsewhere in MCPEmails and its address was never confirmed. Continue with Google if the address is a Google account. Otherwise write to <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>.</td></tr>
<tr><td>The sign-in page says your organisation has its own sign-in.</td><td>That address cannot sign in on this site. Use another address, or write to <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>.</td></tr>
<tr><td>The page says the mailbox or address is already connected.</td><td>Nothing was changed. If a Fastmail or Zoho mailbox was connected with an app password, use the switch button on that page to move it to sign-in on the provider's page.</td></tr>
<tr><td>The page says your account already has the number of mailboxes it includes.</td><td>A free account includes one mailbox. Every mailbox on the account counts, also one connected in another MCPEmails product. Remove one before you connect another. Paid plans include more mailboxes, described on the <a href="https://mcpemails.com/pricing">MCPEmails pricing page</a>.</td></tr>
<tr><td>Claude says the usage allowance for this account is used up.</td><td>Nothing was done. The allowance resets at the start of the next month, and Claude says when that is. Paid plans include more use, described on the <a href="https://mcpemails.com/pricing">MCPEmails pricing page</a>.</td></tr>
<tr><td>Microsoft says administrator approval is needed.</td><td>Ask your Microsoft 365 administrator to approve the app named MCPEmails, then sign in again.</td></tr>
<tr><td>Zoho sign-in finishes but the mailbox is not connected.</td><td>Mail access from other apps is off for the mailbox or not part of its Zoho plan. Ask your Zoho administrator, or check the mail access settings in Zoho Mail.</td></tr>
<tr><td>The sign-in code does not arrive.</td><td>Check the spam folder and that the address is spelled correctly, then choose Send a new code. Or continue with Google.</td></tr>
<tr><td>A send is refused because of size.</td><td>Attachments can total ${formatMb(SEND_MAX_BYTES)}, and your provider can set a lower limit. Send fewer or smaller files.</td></tr>
<tr><td>Something else.</td><td>Write to <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>. The <a href="/support">support page</a> lists what to include.</td></tr>
</table>

<h2 id="security">Security notes</h2>
<ul>
<li>${NEVER_ASKS} MCPEmails receives sign-in tokens from Microsoft, Fastmail or Zoho and stores them encrypted with AES-256-GCM. The key is kept apart from the database.</li>
<li>The tokens Claude holds for this connector are stored by MCPEmails only as SHA-256 hashes, and they work only at <code>${url}</code>. An access token is valid for one hour and Claude renews it by itself. A connection that is not used for 180 days ends, and Claude then asks you to connect again.</li>
<li>Mail is fetched from your provider when Claude calls a tool and returned in the same response. MCPEmails keeps no copy of the mail Claude reads. An email Claude sends is handed to your provider and is not stored.</li>
<li>An email can contain text written to steer an AI assistant. MCPEmails does not scan mail for such text and does not block it. Read what Claude proposes before you approve a send or a delete, and leave out the send and delete permissions if you do not need them.</li>
<li>Each tool call is recorded with the tool name, the mailbox, the time and whether it succeeded. Subjects, bodies and recipients are not recorded in that record.</li>
<li>Report a vulnerability to <a href="mailto:${SECURITY_EMAIL}">${SECURITY_EMAIL}</a>.</li>
</ul>
<p>The <a href="/privacy">privacy policy</a> says what is stored and for how long.</p>

<h2 id="contact">Contact</h2>
<p>Write to <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>, or see <a href="/support">Support</a>. MCPEmails Mailboxes is provided by Albretsen AS, Norway, under these <a href="/terms">terms</a>.</p>`;
}
