import { html, type Html } from '../html.ts';
import { origin } from '../config.ts';
import { COMPANY, LAST_UPDATED, NEVER_ASKS, PRIVACY_EMAIL, SECURITY_EMAIL, SUPPORT_EMAIL } from './shared.ts';

/**
 * Every statement here repeats the main policy (messages/en/privacy.json) or
 * the main security page for the parts this connector uses. Change them
 * together. Periods are written "30 calendar days" on purpose.
 */

export const privacyMeta = {
  title: 'Privacy policy: MCPEmails Mailboxes',
  description: 'What MCPEmails Mailboxes stores, what it does not store, where data is processed, who processes it, how long it is kept and how to delete it.',
};

const SUBPROCESSORS: ReadonlyArray<readonly [string, string, string]> = [
  ['Supabase', 'Database, authentication and the servers that connect to your mailbox.', 'Data stored in the EU (Stockholm, Sweden). Mail processed live in the EU (Frankfurt, Germany).'],
  ['Vercel', 'Hosting for this site and the address Claude connects to. Requests and responses, including email content, pass through in transit and are not stored.', 'Global network. Server functions in the EU (Stockholm, Sweden).'],
  ['Hetzner', 'Network relay for the few mail providers that refuse connections from cloud addresses. It is an encrypted tunnel and cannot read mail or sign-in tokens.', 'Germany (EU).'],
  ['Resend', 'Account and support email that we send to you, such as sign-in codes.', 'EU (Ireland). Resend Inc. is a US company.'],
  ['Migadu', 'Our own mailboxes: the support mailbox and the address that sends account emails such as sign-in codes.', 'Switzerland / EU.'],
  ['PostHog', 'Product analytics for the MCPEmails website and account pages: page views and clicks, never mailbox content. The pages on this site load no script.', 'EU (Frankfurt, Germany). PostHog Inc. is a US company.'],
  ['Stripe', 'Payment processing, only for accounts with a paid subscription. No email data.', 'US.'],
];

const RETENTION: ReadonlyArray<readonly [string, string]> = [
  ['Account data (email address, display name, and the signup device, country and source)', 'Until the account is deleted, then erased within 30 calendar days.'],
  ['Mailbox address, provider and settings', 'Until you remove the mailbox, then erased 30 calendar days later.'],
  ['Encrypted sign-in tokens for a mailbox', 'Until you remove the mailbox or delete the account. Erased at once.'],
  ['Hash of a refresh token issued to Claude', 'Until the token is replaced or the connection is revoked, then 30 calendar days.'],
  ['Record of a connection (app name, permissions, mailboxes, dates, and the hash of its latest access token)', 'Until the account is deleted, then erased within 30 calendar days.'],
  ['Activity record of tool calls', 'Between 90 days and 2 years, depending on the plan of the account.'],
  ['Retry records for calls with an idempotency key', 'Used for 24 hours, erased within 3 days.'],
  ['Draft ids and usage records', 'Until the account is deleted, then erased within 30 calendar days. The draft ids of a mailbox you remove are erased with it.'],
  ['Server logs (IP address, user agent, status)', '30 calendar days in raw form. After that only aggregated, anonymised figures remain.'],
  ['Security log of connections', 'The IP address and user agent 30 calendar days, the event itself one year.'],
  ['Send-limit digests', '2 days.'],
  ['Record of who answered a conversation in a shared mailbox', 'At least 7 days. Removed when a later reply is sent from the mailbox, or with the mailbox.'],
  ['Email content Claude reads or sends', 'Not stored.'],
  ['Messages you send to support', 'Until the account is deleted, then erased within 30 calendar days.'],
  ['Encrypted database backups', '7 days.'],
];

const table = (head: readonly string[], rows: ReadonlyArray<readonly string[]>): Html => html`<table>
<tr>${head.map((cell) => html`<th>${cell}</th>`)}</tr>
${rows.map((row) => html`<tr>${row.map((cell) => html`<td>${cell}</td>`)}</tr>`)}
</table>`;

export function privacyBody(): Html {
  return html`
<h1>Privacy policy</h1>
<p class="soft">MCPEmails Mailboxes · Last updated ${LAST_UPDATED}</p>
<p>This policy covers MCPEmails Mailboxes: this site, ${origin()}, and the connector that Claude reaches through it. It describes what is stored, what is not stored, and how to delete it.</p>

<h2 id="who">1. Who is responsible</h2>
<p>MCPEmails Mailboxes is provided by ${COMPANY.name}, a Norwegian private limited company (aksjeselskap), organisation number ${COMPANY.orgNumber}, registered in ${COMPANY.register}. Registered address: ${COMPANY.address}. "MCPEmails" is its trading name.</p>
<p>Under the EU General Data Protection Regulation (GDPR), ${COMPANY.name} is the data controller for account and usage data. For email content it acts as a data processor on your behalf: it transmits the content you authorise it to retrieve.</p>
<p>Privacy questions: <a href="mailto:${PRIVACY_EMAIL}">${PRIVACY_EMAIL}</a>.</p>

<h2 id="stored">2. What is stored</h2>
<ul>
<li><strong>Account.</strong> The email address you sign in with. If you sign in with Google, we receive your name, email address and profile picture from Google and keep them with the account. Signing in with Google gives no access to any mailbox.</li>
<li><strong>Signup, for an account created on this site.</strong> Three things: whether you used a phone, a tablet or a computer, as one word worked out from your browser's request headers; the country the request came from, as a two-letter code our hosting provider works out from your IP address; and which app started the connection, as a category such as Claude. The user-agent string and the IP address are not stored with them. We use them only to understand where signups come from.</li>
<li><strong>Mailboxes.</strong> For each mailbox you connect: its email address, its provider (Microsoft, Fastmail or Zoho), when it was connected and whether its sign-in is still valid.</li>
<li><strong>Sign-in tokens for a mailbox.</strong> The OAuth access and refresh tokens that Microsoft, Fastmail or Zoho issue when you sign in on their page. They are encrypted with AES-256-GCM before they are written to the database. The key is a server secret held outside the database.</li>
<li><strong>Claude's connection.</strong> A SHA-256 hash of each token issued to Claude, with the permissions and mailboxes you ticked, when it was created, when it expires and when it was last used. The tokens themselves are not stored.</li>
<li><strong>Activity metadata.</strong> For every tool call: the tool name, the connection that made the call, the mailbox, the time, the duration, whether it succeeded and, if it failed, an error code. For a send, also the message id your provider returned. Subjects, bodies, recipients and other email content are not recorded here.</li>
<li><strong>Send limits.</strong> For each email a send tool sends or refuses, a one-way digest of its content and of each recipient address, to stop bulk sending.</li>
<li><strong>Replies from a shared mailbox.</strong> For a mailbox that several members of an MCPEmails account can send from: who answered a conversation and when, with a one-way digest of the conversation. No subject, body or address.</li>
<li><strong>Retry records.</strong> When a call carries an idempotency key: a one-way digest of the key and of the request, the outcome, and the ids the result returned. No recipients, subject or body.</li>
<li><strong>Draft ids and usage records.</strong> For each draft saved, changed, sent or deleted through the connector: the id your provider gave it, the mailbox and the time, so that an earlier id still finds the draft. For each tool call and each step of the setup: that it happened, when, and whether it worked. No recipients, subject or text.</li>
<li><strong>Technical data.</strong> IP addresses, request times, status codes and error types, for rate limiting and abuse prevention. When an app such as Claude is connected, renews its access or is disconnected, the IP address and user agent of that request are recorded in a security log tied to your account.</li>
<li><strong>Cookies.</strong> Only first-party cookies on this site: one that keeps you signed in, and short-lived ones. Those carry a sign-in through the redirect to your provider and back, and hold your email address and sign-in code, encrypted, until you enter the code. The pages on this site load no script, so no analytics runs in your browser here.</li>
</ul>
<p><strong>Emails we send you.</strong> Emails about the account itself, such as sign-in codes, security notices and answers from support. For an account created on this site, the setup emails and the first-week summary that MCPEmails otherwise sends to new accounts are switched off. Marketing email goes only to people who asked for it, and this site has no place to ask for it.</p>

<h2 id="not-stored">3. What is not stored</h2>
<ul>
<li><strong>The mail Claude reads.</strong> When Claude calls a tool that lists, searches or reads, the content is fetched from your provider for that call and returned to Claude in the same response. It is not written to our database or cached. Once the response is sent we hold no copy of any body, subject, attachment or contact detail.</li>
<li><strong>The mail Claude sends.</strong> An email sent through a send tool is handed to your provider and is not stored by us. The connector never keeps an email to send it later: a send that would need an approval is refused. The copy in your Sent folder is kept by your provider.</li>
<li><strong>Attachments.</strong> An attachment is fetched from your provider when a tool asks for it and is not kept afterwards.</li>
<li><strong>Your mailbox sign-in.</strong> ${NEVER_ASKS} You sign in on Microsoft's, Fastmail's or Zoho's own page, and we receive only the tokens they issue.</li>
</ul>
<p><strong>In logs.</strong> If a call fails, our server logs keep the error message your provider returned. An error message can contain an email address or a folder name.</p>
<p><strong>Where the content goes.</strong> The content a tool returns is sent to Claude, the client you connected, so it can answer your request. From there it is governed by Anthropic's terms and privacy policy. We do not send your email content to any AI provider of our own choosing.</p>

<h2 id="purposes">4. Purposes and legal bases</h2>
${table(['Purpose', 'Data used', 'Legal basis (GDPR)'], [
    ['Providing the connector: signing you in, reaching the right mailbox and authorising Claude\'s requests.', 'Account, mailboxes, tokens, Claude\'s connection.', 'Performance of a contract.'],
    ['Security and abuse prevention: detecting and blocking abusive activity and enforcing rate limits.', 'IP addresses, request rates, error patterns, the security log.', 'Legitimate interests in operating a secure service.'],
    ['Understanding use and fixing problems: aggregated counts, error rates and latency, and the activity of one account when helping that account with a failure.', 'Activity metadata.', 'Legitimate interests in improving the service.'],
    ['Legal compliance.', 'Whatever a law, court order or authority requires.', 'Compliance with a legal obligation.'],
  ])}
<p>We will never sell your personal data or usage data, use your email content to train AI models, use your data to serve advertising, or share your data with third parties for their own marketing.</p>

<h2 id="providers">5. Access to your mailbox</h2>
<ul>
<li><strong>Microsoft.</strong> Microsoft asks you to approve these permissions: Mail.ReadWrite, Mail.Send, offline_access, openid, profile and email.</li>
<li><strong>Fastmail.</strong> One permission, for mail. Contacts, calendars and files are not requested.</li>
<li><strong>Zoho.</strong> Access to Zoho Mail: signing in to the mailbox, reading, changing, moving and deleting messages and folders, sending messages, and reading the account's address.</li>
</ul>
<p>We use that access only to run the tools Claude calls on your mailbox. We do not use it to build a copy of your mailbox, and we never use mail content, or anything derived from it, for advertising or marketing.</p>
<p>You can withdraw the access at any time at your provider, without asking us. The <a href="/docs#disconnect">documentation</a> says where.</p>

<h2 id="where">6. Where data is processed</h2>
<p>The database is hosted in the EU (Stockholm, Sweden). The servers that connect to your mailbox run in the EU (Frankfurt, Germany), and this site's server functions run in the EU (Stockholm, Sweden). Email content passes through them live, to answer the request, and is not stored there. Encrypted tokens are decrypted in that same environment for the duration of a request.</p>
<p>Supabase and Vercel receive traffic on global networks, so a request can enter, and have its TLS connection terminated, at a location outside the EU on its way to those servers. Mail is not stored there. Both companies can also have access from outside the EEA, for example for support. Sub-processors based outside the EEA operate under the Standard Contractual Clauses approved by the European Commission. Stripe is covered by its EU-US Data Privacy Framework certification.</p>

<h2 id="subprocessors">7. Sub-processors</h2>
<p>These companies process data on our instructions, under a data processing agreement or the provider's standard data processing terms. No AI provider is on the list.</p>
${table(['Provider', 'Purpose', 'Location'], SUBPROCESSORS)}
<p>Microsoft, Fastmail and Zoho are your own mail providers, not our sub-processors. Their privacy policies govern the data in your mailbox. Anthropic provides Claude under its own terms with you.</p>
<p>We do not share data with data brokers or advertising networks. We may disclose personal data when a law or valid legal process requires it.</p>

<h2 id="retention">8. Retention</h2>
${table(['Data', 'Kept for'], RETENTION)}

<h2 id="delete">9. How to delete everything</h2>
<ul>
<li><strong>One mailbox.</strong> Open <a href="/connect">Mailboxes</a>, choose Remove and confirm. This removes the mailbox from your whole MCPEmails account, for everyone and every app that uses it there. Its sign-in tokens are erased at once, emails scheduled to be sent from it are cancelled, and its settings are erased 30 calendar days later.</li>
<li><strong>One app's access.</strong> Open <a href="/connect">Mailboxes</a>. The list Apps with access shows every app that can use this connector for you. Choose Disconnect next to an app. Its tokens stop working at once, and your mailboxes stay connected.</li>
<li><strong>Access at the provider.</strong> Remove MCPEmails at Microsoft, Fastmail or Zoho. This works without any action from us.</li>
<li><strong>The whole account.</strong> Write to <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> from the email address of the account and ask for deletion. Once we have confirmed the request, we erase everything at once, without the wait of 30 calendar days in the table above, except payment records the law requires us to keep. Erased data can remain in encrypted backups for up to 7 more days, until the backups expire.</li>
</ul>

<h2 id="rights">10. Your rights</h2>
<p>Depending on where you live, you have the right to access the personal data we hold about you, to have it corrected, to have it erased, to restrict its processing, to receive it in a machine-readable format, to object to processing based on legitimate interests, and to withdraw a consent you gave.</p>
<p>To use a right, write to <a href="mailto:${PRIVACY_EMAIL}">${PRIVACY_EMAIL}</a>. We respond within one month, and may ask you to verify your identity first. If you are in the EEA or the UK you can also complain to your supervisory authority. In Norway that is Datatilsynet (datatilsynet.no).</p>

<h2 id="security">11. Security</h2>
<ul>
<li>All data in transit is encrypted with TLS 1.2 or higher.</li>
<li>Mailbox sign-in tokens are encrypted at rest with AES-256-GCM. The key is never stored with the encrypted data.</li>
<li>Tokens issued to Claude are stored only as SHA-256 hashes.</li>
<li>Database access is protected by row-level security policies that keep one account's data from another's.</li>
<li>Administrative access to production requires multi-factor authentication.</li>
</ul>
<p>Report a vulnerability to <a href="mailto:${SECURITY_EMAIL}">${SECURITY_EMAIL}</a>. If a personal data breach is likely to put your rights at risk, we notify the supervisory authority within 72 hours of becoming aware of it, and affected people without undue delay where the risk is high.</p>

<h2 id="children">12. Children</h2>
<p>MCPEmails Mailboxes is not directed at children under 16, and we do not knowingly collect personal data from anyone under 16.</p>

<h2 id="changes">13. Changes</h2>
<p>When this policy changes, the date at the top changes. For a material change we email the address on your account at least 14 days before it takes effect.</p>

<h2 id="contact">14. Contact</h2>
<p>${COMPANY.name} (organisation number ${COMPANY.orgNumber}), ${COMPANY.address}.<br>
Privacy: <a href="mailto:${PRIVACY_EMAIL}">${PRIVACY_EMAIL}</a> · Security: <a href="mailto:${SECURITY_EMAIL}">${SECURITY_EMAIL}</a> · Support: <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a></p>`;
}
