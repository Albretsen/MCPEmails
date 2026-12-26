import { html, type Html } from '../html.ts';
import { COMPANY, LAST_UPDATED, PRIVACY_EMAIL, SUPPORT_EMAIL } from './shared.ts';

/** Complete by itself. Each clause repeats messages/en/terms.json for the parts this connector uses; change them together. */

export const termsMeta = {
  title: 'Terms: MCPEmails Mailboxes',
  description: 'The terms for using MCPEmails Mailboxes, the connector that lets Claude work with your Microsoft, Fastmail and Zoho mailboxes.',
};

export function termsBody(): Html {
  return html`
<h1>Terms</h1>
<p class="soft">MCPEmails Mailboxes · Last updated ${LAST_UPDATED}</p>
<p>These terms are the agreement for MCPEmails Mailboxes: this site and the connector that Claude reaches through it. "The service" below means both.</p>

<h2 id="who">1. Who you contract with</h2>
<p>${COMPANY.name}, a Norwegian private limited company, organisation number ${COMPANY.orgNumber}, registered in ${COMPANY.register}, ${COMPANY.address}. "MCPEmails" is its trading name, not a separate company.</p>
<p>By signing in or using the service you accept these terms and the <a href="/privacy">privacy policy</a>, which is part of them. You confirm that you are at least 16 years old, or older if the law where you live sets a higher age for digital consent, and that you can enter into a binding agreement. If you accept for a company or another legal entity, you confirm that you may bind it, and "you" then means that entity. If you do not agree, do not use the service.</p>
<p>If you use the service to process other people's personal data, our data processing agreement is also part of these terms. Write to <a href="mailto:${PRIVACY_EMAIL}">${PRIVACY_EMAIL}</a> for a copy.</p>

<h2 id="service">2. What the service does</h2>
<p>The service passes requests from Claude, or another app you approve, to the mailboxes you connected and returns the results. It retrieves mail from your provider at the moment the app asks for it and does not keep the mail the app reads or sends. The <a href="/privacy">privacy policy</a> says what is stored.</p>
<p>The content a tool returns goes to the app you connected. From there that app's own terms and privacy policy apply, and reading them is your responsibility. We do not choose an AI provider for you.</p>
<p>We may change, suspend or stop any part of the service at any time.</p>

<h2 id="account">3. Your account</h2>
<ul>
<li>Give correct information when you sign in and keep it up to date. An account opened with false information can be suspended or closed without notice.</li>
<li>An account is for one person or one legal entity. Do not share your sign-in, and do not open several accounts to get around limits.</li>
<li>Keep your sign-in secure. Tell us at once at <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> if you think someone else has access to your account. We are not liable for loss that follows from a sign-in you did not keep secure.</li>
<li>An app you approve acts for you. You are responsible for everything it does through the service with the mailboxes and permissions you gave it, including emails it sends and messages it deletes, and including what it does by itself. End the access of an app you no longer trust on <a href="/connect">Mailboxes</a>.</li>
</ul>

<h2 id="use">4. Acceptable use</h2>
<p>You may use the service for any lawful purpose that fits these terms. You must not use it, directly or through an app, to:</p>
<ul>
<li>connect a mailbox that is not yours and that you are not authorised to use;</li>
<li>send spam, unsolicited commercial email or bulk email, or any message that breaks the email marketing laws that apply to you;</li>
<li>send messages that pretend to come from someone else or that are meant to trick people into giving up sign-in details, payment details or other sensitive information;</li>
<li>send malicious software;</li>
<li>threaten, harass, stalk or harm anyone;</li>
<li>send, store or reach content that is illegal, including content that infringes someone's intellectual property or privacy rights;</li>
<li>get around sign-in, rate limits, access controls or other security measures of the service or of a mail provider;</li>
<li>decompile or reverse-engineer the service, or interfere with how it runs;</li>
<li>resell or sublicense access to the service without our written consent;</li>
<li>collect email data at scale for anything other than your own legitimate use.</li>
</ul>
<p>Follow the terms and policies of your mail provider (Microsoft, Fastmail or Zoho). We are not responsible if a provider suspends or restricts your mailbox.</p>
<p>We may investigate a suspected breach of this section. If we find one, we may suspend or close the account, end the access of single apps or mailboxes, and report the matter to the authorities where the law requires it or where it is needed to protect others.</p>

<h2 id="limits">5. Fair use</h2>
<p>A free MCPEmails account includes one mailbox and a monthly usage allowance. Paid plans include more mailboxes and use. The <a href="https://mcpemails.com/pricing">MCPEmails pricing page</a> describes them.</p>
<p>Separate technical limits protect the service. To keep it stable for everyone, we limit how many requests an account can make in a period, and we may take other reasonable technical measures against abuse. We may change them for the future.</p>

<h2 id="payment">6. Payment</h2>
<p>Nothing on this site asks for a payment. If your MCPEmails account has a paid subscription, the fees, renewals, cancellation and refund rules you agreed to when you bought it apply to that subscription. Using this connector does not change them.</p>

<h2 id="data">7. Your data and our rights</h2>
<p>You keep all rights to your email and account data. You give us only a limited permission to process and transmit it as needed to provide the service. We do not use your email content for anything other than carrying out the tool call the app made.</p>
<p>The software, designs, names, logos and documentation of the service belong to us or our licensors. These terms give you the right to use the service and nothing more. If you send us feedback or ideas, we may use them without payment or credit.</p>

<h2 id="liability">8. No warranty, limited liability</h2>
<p>The service is provided as is and as available, without warranties of any kind, express or implied. We do not promise that it will meet your needs, run without interruption or errors, or that email delivery will be reliable or complete.</p>
<p>We are not responsible for the availability or behaviour of Microsoft, Fastmail, Zoho or Claude, for changes they make to their services, or for mailbox access lost because of something a provider did. We are not responsible for the content of emails that an app sends, replies to or forwards with the access you gave it, or for what follows from what an app does by itself, such as a deleted message, a message sent to the wrong person or data it disclosed.</p>
<p>To the extent the law allows, we are not liable for indirect, incidental, special, consequential or punitive damages, including lost profits, lost data, lost goodwill or business interruption. To the extent the law allows, our total liability for all claims connected with these terms or the service is limited to the greater of the amount you paid us in the 12 months before the event that gave rise to the claim, or USD 100. Where the law does not allow such a limit, the limits apply as far as the law permits.</p>
<p>You agree to cover claims, losses and costs, including reasonable legal fees, that we face because you used the service in breach of these terms or the law, because of an email sent through the service with your access, because you infringed someone else's rights, or because of a dispute between you and someone else, such as a recipient.</p>
<p>Nothing in these terms limits rights you have as a consumer that cannot be limited by contract.</p>

<h2 id="ending">9. Suspension and ending</h2>
<ul>
<li><strong>By you.</strong> You can stop at any time: disconnect the connector in Claude, remove your mailboxes on <a href="/connect">Mailboxes</a>, and ask us to delete the account as the <a href="/privacy#delete">privacy policy</a> describes.</li>
<li><strong>By us, for cause.</strong> We may suspend or close an account at once and without notice if you break section 4 or another important part of these terms, if a law, court or authority requires it, if your use puts the security or availability of the service or other people at risk, or if you gave false information.</li>
<li><strong>By us, for other reasons.</strong> We may close an account for any other reason with at least 30 calendar days' written notice to the email address of the account.</li>
<li><strong>Suspension.</strong> Instead of closing an account we may suspend it while we look into a suspected breach. We try to tell you, unless that would harm the investigation or the law forbids it.</li>
</ul>
<p>When an account ends, your right to use the service ends, every app's access to it ends, and the sign-in tokens we hold for your mailboxes are erased. Other data is deleted as the <a href="/privacy#retention">privacy policy</a> describes. You can also remove MCPEmails at your provider. Sections 7, 8, 11 and this paragraph continue to apply afterwards.</p>

<h2 id="changes">10. Changes to these terms</h2>
<p>We may update these terms. When a change is material, we change the date at the top and email the address of your account at least 14 days before the change takes effect. If you keep using the service after that date, you accept the new terms. If you do not agree, you can stop and ask us to delete the account before that date.</p>

<h2 id="law">11. Law and disputes</h2>
<p>Norwegian law governs these terms and any dispute about them or the service, without its conflict-of-law rules. The United Nations Convention on Contracts for the International Sale of Goods does not apply.</p>
<p>If you use the service as a business, only the courts of Bergen, Norway have jurisdiction, and disputes are handled one by one: you waive the right to bring or join a class or representative action, to the extent the law allows. If you are a consumer, you can bring proceedings in the courts of Norway or of your country of residence, and we can bring proceedings against you only in your country of residence.</p>
<p>Before going to court, please write to <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> so that we can try to settle the matter. We answer within 14 business days.</p>

<h2 id="general">12. General</h2>
<ul>
<li>These terms and the privacy policy are the whole agreement between you and us about this service.</li>
<li>If a court finds part of these terms invalid, that part is changed as little as needed to make it valid, and the rest stays in force.</li>
<li>If we do not enforce a right, we have not given it up. A waiver counts only when it is in writing and signed by us.</li>
<li>You may not transfer these terms without our written consent. We may transfer them to an affiliate, or as part of a merger or sale, if the new party takes over all our obligations.</li>
<li>We are not liable for a delay or failure caused by events beyond our reasonable control, such as natural disasters, acts of government, internet failures or outages at other services.</li>
<li>We send notices to the email address of your account. Send yours to <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>. A notice counts as received 24 hours after it was sent, unless the sender gets a delivery failure.</li>
<li>These terms do not create a partnership, agency or employment between you and us.</li>
</ul>

<h2 id="contact">13. Contact</h2>
<p>${COMPANY.name} (organisation number ${COMPANY.orgNumber}), ${COMPANY.address}. <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a></p>`;
}
