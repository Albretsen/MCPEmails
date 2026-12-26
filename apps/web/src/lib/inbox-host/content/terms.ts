import { html, type Html } from '../html.ts';
import { COMPANY, LAST_UPDATED, SUPPORT_EMAIL } from './shared.ts';

/** The full agreement. The one main-site link this page needs. */
export const FULL_TERMS_URL = 'https://mcpemails.com/terms';

export const termsMeta = {
  title: 'Terms: MCPEmails Mailboxes',
  description: 'The terms for using MCPEmails Mailboxes, the connector that lets Claude work with your Microsoft, Fastmail and Zoho mailboxes.',
};

export function termsBody(): Html {
  return html`
<h1>Terms</h1>
<p class="soft">MCPEmails Mailboxes · Last updated ${LAST_UPDATED}</p>
<p>These terms are a summary of the points that matter most for this connector. The full agreement is the MCPEmails Terms of Service at <a href="${FULL_TERMS_URL}">${FULL_TERMS_URL}</a>. It applies to MCPEmails Mailboxes, and it decides if this summary and the full agreement differ.</p>

<h2>1. Who you contract with</h2>
<p>${COMPANY.name}, a Norwegian private limited company, organisation number ${COMPANY.orgNumber}, ${COMPANY.address}. "MCPEmails" is its trading name. By signing in or using the connector you accept these terms and the <a href="/privacy">privacy policy</a>. You must be at least 16 years old.</p>

<h2>2. What the service does</h2>
<p>MCPEmails Mailboxes passes requests from Claude to the mailboxes you connected and returns the results. It retrieves mail from your provider at the moment Claude asks for it and does not keep the mail Claude reads.</p>

<h2>3. Your responsibilities</h2>
<ul>
<li>Connect only mailboxes that are yours or that you are authorised to use.</li>
<li>You are responsible for what Claude does through the connector with the permissions you gave it, including emails it sends and messages it deletes.</li>
<li>Do not use the service for spam or bulk unsolicited email, phishing, fraud, malware, harassment or anything illegal, and do not try to get around its security measures or rate limits.</li>
<li>Follow the terms of your mail provider (Microsoft, Fastmail or Zoho). We are not responsible if a provider restricts your account.</li>
</ul>
<p>We may suspend or end access to an account that breaks these rules.</p>

<h2>4. Your data</h2>
<p>You keep all rights to your email and account data. You give us only the permission needed to process and transmit it to provide the service. We do not use your email content for anything other than carrying out the tool call Claude made.</p>

<h2>5. No warranty, limited liability</h2>
<p>The service is provided as is and as available, without warranties. We are not responsible for the availability of Microsoft, Fastmail, Zoho or Claude, or for the content or consequences of emails that an AI assistant sends, forwards or deletes with the access you gave it. To the extent the law allows, our total liability is limited as set out in the full agreement. Nothing here limits rights you have as a consumer that cannot be limited by contract.</p>

<h2>6. Ending use</h2>
<p>You can stop at any time: disconnect the connector in Claude, remove your mailboxes on <a href="/connect">Mailboxes</a>, and ask us to delete the account as the <a href="/privacy#delete">privacy policy</a> describes.</p>

<h2>7. Law and disputes</h2>
<p>Norwegian law governs these terms. If you use the service as a business, the courts of Bergen, Norway have jurisdiction. If you are a consumer, you can also bring proceedings in the courts of your country of residence.</p>

<h2>8. Contact</h2>
<p><a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a></p>`;
}
