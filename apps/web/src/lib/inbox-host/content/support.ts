import { html, type Html } from '../html.ts';
import { SECURITY_EMAIL, SUPPORT_EMAIL } from './shared.ts';

export const supportMeta = {
  title: 'Support: MCPEmails Mailboxes',
  description: 'How to get help with MCPEmails Mailboxes and what to include in your message.',
};

export function supportBody(): Html {
  return html`
<h1>Support</h1>
<p>Write to <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>. Expect a reply within one business day. Support is in Bergen, Norway, so a message sent late in the North American day is usually answered the next morning, European time.</p>

<h2>What to include</h2>
<ul>
<li>The email address of your MCPEmails account. Writing from that address is the simplest way.</li>
<li>The provider of the mailbox: Microsoft, Fastmail or Zoho. For Microsoft, say whether it is a personal or a work or school account.</li>
<li>Where you use Claude: the web, the desktop app or Claude Code.</li>
<li>What you asked Claude to do, and the exact error text Claude or this site showed.</li>
<li>The date and time it happened, with your time zone.</li>
</ul>
<p>Do not send sign-in codes, tokens or the content of private emails. We do not need them to find the problem.</p>

<h2>Before you write</h2>
<p>The <a href="/docs#troubleshooting">troubleshooting table</a> covers the common cases, such as a mailbox that needs to be signed in again or a permission that was unticked.</p>

<h2>Security reports</h2>
<p>Report a vulnerability to <a href="mailto:${SECURITY_EMAIL}">${SECURITY_EMAIL}</a>.</p>

<h2>Privacy requests</h2>
<p>The <a href="/privacy">privacy policy</a> says how to delete a mailbox or the whole account and how to use your data rights.</p>`;
}
