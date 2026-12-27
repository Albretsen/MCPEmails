/**
 * Every customer email, in every email language.
 *
 * The English wording is pinned by each sender's own test file. This file
 * renders the same emails in every language and checks what a translation can
 * get wrong without anyone noticing:
 *
 *   - a template that does not compose, or composes an empty or broken string
 *     (a missing key, "undefined" in a sentence);
 *   - English left in a translated email, or a language that silently fell
 *     back to English;
 *   - a link that the English email carries and the translation dropped;
 *   - the rules for all customer copy: no em dash, no angle bracket in a
 *     string, never a "30 days" claim (the refund window is 14 days), never a
 *     raw plan slug, the product spelt MCPEmails, the legal line intact.
 *
 * NOTHING here sends mail: every function called is a pure composer.
 *
 * Run:
 *   node --test --experimental-strip-types --import ./scripts/register-ts-alias.mjs \
 *     src/lib/email/email-localization.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NEXT_PUBLIC_APP_URL = 'https://mcpemails.com';
process.env.CSRF_SECRET = 'ab'.repeat(32);
// Yearly prices configured, so the annual sentences are rendered too.
process.env.STRIPE_PRICE_PERSONAL_MONTHLY_V2 = 'price_personal_month';
process.env.STRIPE_PRICE_PERSONAL_YEARLY_V2 = 'price_personal_year';
process.env.STRIPE_PRICE_SOLO_MONTHLY = 'price_pro_month';
process.env.STRIPE_PRICE_SOLO_YEARLY = 'price_pro_year';
// Both retention links on, so the cancel and plan-ending emails are complete.
process.env.BILLING_PAUSE_ENABLED = 'on';
process.env.PLAN_ENDING_REMINDER_ENABLED = 'on';

const { EMAIL_LOCALES } = await import('@/lib/email/email-locale');
const { BILLING_TEMPLATES, composeBillingEmail } = await import('@/lib/email/billing-lifecycle');
const { billingCopy } = await import('@/lib/email/billing-copy/index');
const { buildPurchaseConfirmationEmail, purchaseFeatures, BUSINESS_SEAT_EMAIL_FEATURES } = await import(
  '@/lib/email/purchase-confirmation'
);
const { purchaseCopy } = await import('@/lib/email/purchase-confirmation-copy');
const { composePaywallFollowup, composePaywallNotice } = await import('@/lib/email/paywall-followup-templates');
const { composeFreeReset } = await import('@/lib/email/free-reset-email-template');
const { composeReferralEmail } = await import('@/lib/email/referral-emails');
const { buildInviteEmail } = await import('@/lib/email/send-invite');
const { buildWebhookDisabledEmail } = await import('@/lib/email/webhook-disabled');
const { buildSendAsCodeEmail } = await import('@/lib/email/send-as-code');
const { POSTAL_ADDRESS_LINE } = await import('@/lib/email/legal');
const { walletsSentence } = await import('@/lib/email/china-wallets-copy');
const { PLANS } = await import('@/lib/stripe/plans');
const { walletsKey } = await import('@/lib/stripe/china-wallets');

type Locale = (typeof EMAIL_LOCALES)[number];
type Payload = Parameters<typeof composeBillingEmail>[1];

interface Rendered {
  id: string;
  subject: string;
  text: string;
  html: string;
}

const TRANSLATED = EMAIL_LOCALES.filter((locale) => locale !== 'en');

// Fixed dates in months whose names differ from English in every language
// (German shares "September", "November", "April" and "August").
const DAY = 86_400_000;
const billingBase: Payload = {
  amountCents: 8640,
  currency: 'usd',
  hostedInvoiceUrl: 'https://invoice.stripe.com/i/abc',
  periodEnd: '2026-12-08T00:00:00.000Z',
  cardBrand: 'Visa',
  cardLast4: '4242',
  cardExpiry: '12/2026',
  unsubscribeToken: 'tok-123',
  used: 120,
  cap: 150,
  period_start: '2026-11-01T00:00:00+00:00',
  period_end: '2026-12-01T00:00:00+00:00',
  rule_name: 'R-17',
  rule_count: 1,
  rule_names: ['R-17'],
  causes: ['connection', 'key', 'inbox', 'search', 'folder', 'settings', 'unknown'],
  pauseStartsAt: '2026-12-08T00:00:00.000Z',
  billingResumesAt: '2027-02-08T01:00:00.000Z',
  subscriptionId: 'sub_ABC123',
  stripeCustomerId: 'cus_1',
  periodEndSeconds: 1796688000,
  restartInterval: 'month',
  restartFromSubscriptionId: 'sub_OLD',
  interval: 'month',
};

/** Payload shapes that reach different sentences. Every template is rendered with each. */
const BILLING_VARIANTS: Record<string, Payload> = {
  bare: {},
  personal: { ...billingBase, planId: 'personal', freeActionCapApplies: true, pauseOffered: true },
  pro: { ...billingBase, planId: 'solo', restartKeepsPrice: true, replacedCancel: true, parkInboxCount: 3 },
  business: { ...billingBase, planId: 'pro', interval: 'year', restartInterval: 'year', restartKeepsPrice: true },
  grandfathered: { ...billingBase, planId: 'solo', grandfathered: true },
  eur: { ...billingBase, planId: 'personal', currency: 'eur', declineCode: 'currency_not_supported' },
  closed: { ...billingBase, planId: 'personal', subscriptionClosed: true },
  confirm: { ...billingBase, planId: 'personal', declineCode: 'authentication_required' },
  confirmNoAmount: { ...billingBase, planId: null, amountCents: null, declineCode: 'authentication_required' },
  noFacts: {
    planId: null,
    restartKeepsPrice: true,
    unsubscribeToken: 'tok-123',
    used: 150,
    cap: 150,
    period_end: '2026-12-01T00:00:00+00:00',
    rule_name: '   ',
    capArm: 'notice',
  },
  promote: { ...billingBase, capArm: 'promote' },
  promoteGrandfathered: { ...billingBase, capArm: 'promote', grandfathered: true },
  notice: { ...billingBase, capArm: 'notice' },
  manyRules: { ...billingBase, rule_count: 34, rule_names: ['R-1', 'R-2', 'R-3', 'R-4', 'R-5'], causes: [] },
  switchedToFree: { ...billingBase, planId: 'solo', source: 'billing_switch_free' },
  insideWindow: { ...billingBase, planId: 'personal', firstChargeAt: new Date(Date.now() - DAY).toISOString() },
  outsideWindow: { ...billingBase, planId: 'personal', firstChargeAt: new Date(Date.now() - 20 * DAY).toISOString() },
  noReasonLinks: { ...billingBase, planId: 'personal', subscriptionId: null, periodEnd: null },
};
for (const code of [
  'insufficient_funds', 'expired_card', 'incorrect_cvc', 'incorrect_number', 'invalid_expiry_month',
  'card_not_supported', 'currency_not_supported', 'withdrawal_count_limit_exceeded', 'do_not_honor',
  'try_again_later', 'lost_card', 'generic_decline',
]) {
  BILLING_VARIANTS[`decline:${code}`] = { ...billingBase, planId: 'personal', declineCode: code };
}
// The pass notices for mainland China, per value of STRIPE_CHINA_WALLETS.
const CHINA_MODES = ['usd', 'wechat', 'cny'] as const;
for (const mode of CHINA_MODES) {
  BILLING_VARIANTS[`china:${mode}`] = { ...billingBase, planId: 'personal', chinaWallets: mode };
}

/** Composes with console.error silenced: a template that returns null logs why, by design. */
function quietly<T>(fn: () => T): T {
  const original = console.error;
  console.error = () => {};
  try {
    return fn();
  } finally {
    console.error = original;
  }
}

function renderBilling(locale: Locale): Rendered[] {
  const out: Rendered[] = [];
  for (const template of BILLING_TEMPLATES) {
    for (const [name, payload] of Object.entries(BILLING_VARIANTS)) {
      if (name.startsWith('decline:') && !['dunning_1', 'dunning_3'].includes(template)) continue;
      if (name.startsWith('china:') && !template.startsWith('pass_')) continue;
      const mail = quietly(() => composeBillingEmail(template, { ...payload, locale }));
      if (!mail) continue;
      out.push({ id: `billing/${template}/${name}`, subject: mail.subject, text: mail.body, html: mail.htmlBody });
    }
  }
  return out;
}

function renderOthers(locale: Locale): Rendered[] {
  const out: Rendered[] = [];
  const push = (id: string, mail: { subject: string; text?: string; body?: string; html?: string; htmlBody?: string } | null) => {
    assert.ok(mail, `${locale}: ${id} did not compose`);
    out.push({ id, subject: mail.subject, text: mail.text ?? mail.body ?? '', html: mail.html ?? mail.htmlBody ?? '' });
  };

  for (const planId of ['personal', 'solo', 'pro'] as const) {
    for (const interval of ['month', 'year'] as const) {
      push(`purchase/${planId}/${interval}`, buildPurchaseConfirmationEmail({ planId, interval, amountTotalCents: null, currency: null, locale }));
    }
  }
  push('purchase/eur', buildPurchaseConfirmationEmail({ planId: 'pro', interval: 'month', amountTotalCents: 3900, currency: 'eur', locale }));
  push('purchase/perPerson', buildPurchaseConfirmationEmail({ planId: 'pro', interval: 'month', amountTotalCents: 5800, currency: 'usd', perPerson: true, locale }));
  push(
    'purchase/localCurrency+referral',
    buildPurchaseConfirmationEmail({
      planId: 'personal',
      interval: 'month',
      amountTotalCents: 900,
      currency: 'usd',
      presentment: { amountCents: 1500, currency: 'jpy' },
      referralLink: 'https://mcpemails.com/r/ABC123',
      locale,
    }),
  );
  push(
    'purchase/sepaProcessing',
    buildPurchaseConfirmationEmail({
      planId: 'personal',
      interval: 'year',
      amountTotalCents: 8640,
      currency: 'eur',
      paymentStatus: 'unpaid',
      presentment: { amountCents: 100000, currency: 'nok' },
      locale,
    }),
  );

  const pass = { endsOn: '8 February 2027', endsAt: '2027-02-08T00:00:00.000Z', url: 'https://mcpemails.com/api/stripe/checkout/start?product=personal_pass_3m' };
  for (const step of [1, 2, 3] as const) {
    for (const paywallKind of ['inbox_cap', 'action_cap', 'unknown'] as const) {
      for (const arm of ['consented', 'soft_opt_in'] as const) {
        push(
          `paywall/${step}/${paywallKind}/${arm}`,
          composePaywallFollowup({ step, paywallKind, unsubscribeToken: 'tok', arm, pass: step === 3 ? pass : null, locale }),
        );
      }
    }
  }
  for (const paywallKind of ['inbox_cap', 'action_cap', 'unknown'] as const) {
    push(`paywallNotice/${paywallKind}`, composePaywallNotice({ paywallKind, unsubscribeToken: 'tok', locale }));
  }
  for (const arm of ['consented', 'soft_opt_in', 'service_notice'] as const) {
    for (const refusedDays of [1, 4]) {
      push(
        `freeReset/${arm}/${refusedDays}`,
        composeFreeReset({ arm, refusedDays, resetOn: new Date('2026-12-01T00:00:00Z'), unsubscribeToken: 'tok', pass, locale }),
      );
    }
  }
  for (const wallets of CHINA_MODES) {
    push(
      `paywall/3/china:${wallets}`,
      composePaywallFollowup({ step: 3, paywallKind: 'unknown', unsubscribeToken: 'tok', pass: { ...pass, wallets }, locale }),
    );
    push(
      `freeReset/china:${wallets}`,
      composeFreeReset({
        arm: 'consented', refusedDays: 4, resetOn: new Date('2026-12-01T00:00:00Z'), unsubscribeToken: 'tok', pass: { ...pass, wallets }, locale,
      }),
    );
  }
  for (const template of ['referral_referrer_credit', 'referral_referrer_personal', 'referral_friend_credit'] as const) {
    push(
      `referral/${template}`,
      composeReferralEmail({ template, to: 'a@example.test', referralId: 'r1', plan: 'solo', until: '2026-12-08T00:00:00Z', locale }),
    );
  }
  for (const role of ['admin', 'member', 'viewer']) {
    push(`invite/${role}`, buildInviteEmail({ inviterName: 'Kim', workspaceName: 'Acme', role, rawToken: 'ab'.repeat(32), locale }));
  }
  push('webhook', buildWebhookDisabledEmail({ endpointId: 'e', disabledAt: 'x', url: 'https://hooks.example.test/a?b=1', workspaceName: 'Acme', locale }));
  push('webhook/badUrl', buildWebhookDisabledEmail({ endpointId: 'e', disabledAt: 'x', url: 'nope', workspaceName: 'Acme', locale }));
  push('sendAs', buildSendAsCodeEmail({ to: 'alias@example.test', inboxAddress: 'me@example.test', code: '123456', locale }));
  return out;
}

const renderAll = (locale: Locale): Rendered[] => [...renderBilling(locale), ...renderOthers(locale)];

/**
 * Whole URLs in a text body. The feedback token is signed, so it is masked, and
 * the wallet checkout link says which language to open in, so that goes too.
 */
function urlsIn(text: string): string[] {
  return (text.match(/https?:\/\/[^\s<>"')\]]+/g) ?? []).map((url) =>
    url.replace(/([?&]t=)[^&]+/, '$1TOKEN').replace(/&lang=\w+/, ''),
  );
}

/** The words of an email: no links, no addresses, no legal line. */
function wordsOf(text: string): string {
  return text
    .split(POSTAL_ADDRESS_LINE)
    .join(' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\S+@\S+/g, ' ');
}

/** The reader-visible text of an HTML body. */
function visibleHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<title>[\s\S]*?<\/title>/g, ' ')
    .replace(/<[^>]+>/g, ' ');
}

const ENGLISH = new Map(renderAll('en').map((mail) => [mail.id, mail]));

test('the fixtures reach every template, in English', () => {
  for (const template of BILLING_TEMPLATES) {
    assert.ok(
      [...ENGLISH.keys()].some((id) => id.startsWith(`billing/${template}/`)),
      `no fixture composes ${template}`,
    );
  }
  assert.ok(ENGLISH.size > 250, `only ${ENGLISH.size} emails rendered`);
});

for (const locale of EMAIL_LOCALES) {
  test(`${locale}: every email composes, with the same links and the legal line as English`, () => {
    const mails = renderAll(locale);
    assert.deepEqual(
      mails.map((mail) => mail.id),
      [...ENGLISH.keys()],
      `${locale} composes a different set of emails than English`,
    );
    for (const mail of mails) {
      const english = ENGLISH.get(mail.id)!;
      assert.ok(mail.subject.trim().length > 3, `${locale} ${mail.id}: empty subject`);
      assert.ok(mail.text.trim().length > 40, `${locale} ${mail.id}: empty body`);
      assert.ok(mail.html.includes('</p>'), `${locale} ${mail.id}: no HTML body`);
      // A missing key or a bad interpolation shows up as one of these.
      for (const part of [mail.subject, mail.text, visibleHtml(mail.html)]) {
        assert.doesNotMatch(part, /undefined|\bnull\b|NaN|\[object |\$\{/, `${locale} ${mail.id}`);
      }
      // No blank sentence left where a string should be.
      assert.doesNotMatch(mail.text, /(^|\n)[:：.。,，]\s/, `${locale} ${mail.id}: a line starts with punctuation`);
      // Same links, in the same order: a translation must not drop the way to act.
      assert.deepEqual(urlsIn(mail.text), urlsIn(english.text), `${locale} ${mail.id}: links differ from English`);
      // Legal lines intact, wherever English carries them.
      assert.equal(
        mail.text.includes(POSTAL_ADDRESS_LINE),
        english.text.includes(POSTAL_ADDRESS_LINE),
        `${locale} ${mail.id}: postal line`,
      );
      assert.equal(
        mail.html.includes('/api/email/unsubscribe'),
        english.html.includes('/api/email/unsubscribe'),
        `${locale} ${mail.id}: unsubscribe link in the HTML`,
      );
    }
  });

  test(`${locale}: the copy rules hold in every email`, () => {
    for (const mail of renderAll(locale)) {
      const where = `${locale} ${mail.id}`;
      const visible = visibleHtml(mail.html);
      for (const part of [mail.subject, mail.text, visible]) {
        assert.doesNotMatch(part, /[—–]/, `${where}: em or en dash`);
        assert.doesNotMatch(part, /MCP Emails|MCPemails|Mcpemails|McpEmails|mcp emails/, `${where}: brand spelling`);
        // The refund and withdrawal window is 14 days. Nothing says 30 days, in any language.
        assert.doesNotMatch(part, /\b30[\s-]*(days?|Tagen?|jours?|d[ií]as?|dager?|giorni)\b|30\s*日|30\s*일|30\s*天/i, `${where}: a 30-day claim`);
      }
      // No angle bracket in any string: not in the subject, not in the text
      // body, and none escaped into the HTML.
      assert.doesNotMatch(mail.subject, /[<>]/, `${where}: angle bracket in the subject`);
      assert.doesNotMatch(mail.text, /[<>]/, `${where}: angle bracket in the text body`);
      assert.doesNotMatch(mail.html, /&lt;|&gt;/, `${where}: an escaped angle bracket in the HTML`);
      // Never a raw plan slug. (`solo` is also the Spanish and Italian word for "only".)
      const words = wordsOf(mail.text);
      assert.doesNotMatch(words, /personal_month|pro_month|solo_month|personal_pass|billing_switch/, `${where}: raw slug`);
      if (locale !== 'es' && locale !== 'it') assert.doesNotMatch(`${mail.subject} ${words}`, /\bsolo\b/i, `${where}: the Pro plan's slug`);
      // The document says which language it is in. (The webhook notice is three
      // bare paragraphs, with no document around them.)
      if (!mail.id.startsWith('webhook')) {
        assert.match(mail.html, new RegExp(`<html lang="${billingCopy(locale).lang}">`), `${where}: lang attribute`);
      }
    }
  });
}

for (const locale of TRANSLATED) {
  test(`${locale}: nothing is left in English`, () => {
    for (const mail of renderAll(locale)) {
      const english = ENGLISH.get(mail.id)!;
      const where = `${locale} ${mail.id}`;
      assert.notEqual(mail.subject, english.subject, `${where}: the subject is the English one`);
      assert.notEqual(mail.text, english.text, `${where}: the body is the English one`);
      for (const part of [mail.subject, wordsOf(mail.text), wordsOf(visibleHtml(mail.html))]) {
        // Words that only English has among these languages.
        // (Not `has`: Spanish has it too.)
        assert.doesNotMatch(part, /\b(the|your|you|this|with|have|been|from|will not|and)\b/i, `${where}: English words`);
        // Dates in the fixtures fall in December and February.
        assert.doesNotMatch(part, /\b(December|February)\b/, `${where}: an English month name`);
      }
    }
  });
}

test('it: no article or preposition stands unelided in front of 8 or 11', () => {
  for (const mail of renderAll('it')) {
    for (const part of [mail.subject, mail.text, visibleHtml(mail.html)]) {
      assert.doesNotMatch(part, /\b(il|al|del|dal|nel|sul) (8|11)\b/i, `it ${mail.id}: "il 8" must be "l'8"`);
    }
  }
});

test('zh: written for a mainland reader, in the site voice', () => {
  for (const mail of renderAll('zh')) {
    for (const part of [mail.subject, wordsOf(mail.text), wordsOf(visibleHtml(mail.html))]) {
      const where = `zh ${mail.id}`;
      // 你 everywhere, never 您.
      assert.doesNotMatch(part, /您/, `${where}: 您`);
      // The Free plan is 免费版 in a Chinese sentence.
      assert.doesNotMatch(part, /\bFree\b/, `${where}: "Free" left in a Chinese sentence`);
      // Our own invoice is a 账单. A 发票 is a Chinese tax invoice, which we do not issue.
      // (The paywall series may say 发票 for invoices in the reader's own mail.)
      if (/^(billing|purchase|referral)\//.test(mail.id)) assert.doesNotMatch(part, /发票/, `${where}: 发票`);
      // Full-width punctuation after a Chinese character, and no 30-day claim in either spacing.
      assert.doesNotMatch(part, /[\u4e00-\u9fff][,;?!]/, `${where}: half-width punctuation after Chinese`);
      assert.doesNotMatch(part, /30\s*天/, `${where}: a 30-day claim`);
      // The refund window, wherever it is named, is 14 天.
      if (/撤回合同/.test(part)) assert.match(part, /14 天/, `${where}: the withdrawal window`);
    }
  }
});

test('every language says what a reader in mainland China can pay with, per value of the switch', () => {
  const missing = EMAIL_LOCALES.flatMap((locale) =>
    CHINA_MODES.filter((mode) => !walletsSentence(mode, locale)).map((mode) => `${locale} ${walletsKey('walletsPay', mode)}`),
  );
  assert.deepEqual(missing, [], 'missing in src/lib/email/china-wallets-copy.ts');
});

test('an email names the wallets its checkout takes and no other', () => {
  const alipay = /alipay|支付宝|アリペイ|알리페이/i;
  const wechat = /wechat|微信|ウィーチャット|위챗/i;
  const names = { usd: [true, false], wechat: [false, true], cny: [true, true] };
  for (const locale of EMAIL_LOCALES) {
    for (const mail of renderAll(locale)) {
      const mode = CHINA_MODES.find((value) => mail.id.endsWith(`china:${value}`));
      const expected = mode && walletsSentence(mode, locale) ? names[mode] : [false, false];
      for (const part of [mail.text, visibleHtml(mail.html)]) {
        assert.deepEqual([alipay.test(part), wechat.test(part)], expected, `${locale} ${mail.id}`);
      }
    }
  }
});

test('the Free plan is called what the pricing page calls it', () => {
  const pricingName: Record<Locale, string> = { en: 'Free', de: 'Free', pt: 'Free', ja: 'Free', fr: 'Gratuit', es: 'Gratis', nb: 'Gratis', it: 'Free', ko: 'Free', zh: '免费版' };
  for (const locale of EMAIL_LOCALES) {
    const step3 = composePaywallFollowup({ step: 3, paywallKind: 'unknown', unsubscribeToken: 'tok', locale });
    assert.ok(step3);
    assert.ok(step3.text.includes(`${pricingName[locale]}`), `${locale}: step 3 names ${pricingName[locale]}`);
    if (pricingName[locale] !== 'Free') {
      assert.doesNotMatch(wordsOf(step3.text), /\bFree\b/, `${locale}: step 3 still says Free`);
    }
  }
});

test('amounts and dates are written for the reader, not for an English reader', () => {
  const dunning = (locale: Locale) => composeBillingEmail('dunning_1', { ...billingBase, planId: 'personal', locale })!;
  assert.ok(dunning('en').body.includes('$86.40'));
  assert.ok(dunning('de').body.includes('$86,40'));
  assert.ok(dunning('fr').body.includes('86,40 $'));
  assert.ok(dunning('ja').body.includes('$86.40'));
  assert.ok(dunning('it').body.includes('$86,40'));
  assert.ok(dunning('ko').body.includes('$86.40'));
  // Chinese keeps the dollar price as charged: never converted, never "86.40 美元".
  assert.ok(dunning('zh').body.includes('（$86.40）'));

  const ending = (locale: Locale) => composeBillingEmail('plan_ending_5d', { ...billingBase, planId: 'personal', locale })!;
  assert.ok(ending('en').subject.includes('8 December 2026'));
  assert.ok(ending('de').subject.includes('8. Dezember 2026'));
  assert.ok(ending('es').subject.includes('8 de diciembre de 2026'));
  assert.ok(ending('ja').subject.includes('2026年12月8日'));
  // Italian elides the article in front of 8: "termina l'8 dicembre".
  assert.ok(ending('it').subject.includes("termina l'8 dicembre 2026"));
  // A Korean date always ends in 일, so the particle after it never changes.
  assert.ok(ending('ko').subject.includes('2026년 12월 8일에 종료됩니다'));
  assert.ok(ending('zh').subject.includes('将于 2026年12月8日 结束'));

  // The usage notices print the reset day. English keeps the ISO day it has
  // always printed; every other language gets a written date.
  const limit = (locale: Locale) => composeBillingEmail('usage_limit_reached', { ...billingBase, capArm: 'notice', locale })!;
  assert.ok(limit('en').subject.includes('2026-12-01'));
  assert.ok(limit('fr').subject.includes('1er décembre 2026'));
  assert.ok(limit('nb').subject.includes('1. desember 2026'));
  assert.ok(limit('it').subject.includes('fino al 1º dicembre 2026'));
  assert.ok(limit('ko').subject.includes('2026년 12월 1일까지'));
  assert.ok(limit('zh').subject.includes('暂停至 2026年12月1日'));
  for (const locale of TRANSLATED) {
    assert.doesNotMatch(limit(locale).body, /2026-12-01/, `${locale}: an ISO date in a sentence`);
    // The numbers are the ones that were counted, in every language.
    assert.ok(limit(locale).body.includes('120') && limit(locale).body.includes('150'), `${locale}: the counts`);
  }
});

test('an unknown or missing locale composes the English email, byte for byte', () => {
  const payload: Payload = { ...billingBase, planId: 'personal' };
  const english = composeBillingEmail('cancel_ask', payload)!;
  for (const locale of [undefined, null, '', 'sv', 'xx']) {
    const mail = composeBillingEmail('cancel_ask', { ...payload, locale })!;
    assert.equal(mail.subject, english.subject, `locale ${String(locale)}`);
    assert.equal(mail.body.replace(/([?&]t=)[^&\s]+/g, '$1T'), english.body.replace(/([?&]t=)[^&\s]+/g, '$1T'));
  }
  // A region tag picks the language.
  assert.equal(
    composeBillingEmail('cancel_ask', { ...payload, locale: 'de-AT' })!.subject,
    billingCopy('de').cancel.subject,
  );
  assert.equal(composeBillingEmail('cancel_ask', { ...payload, locale: 'no' })!.subject, billingCopy('nb').cancel.subject);
  assert.equal(composeBillingEmail('cancel_ask', { ...payload, locale: 'zh-CN' })!.subject, billingCopy('zh').cancel.subject);
});

test('every catalogue feature a purchase email can list is translated', () => {
  const lines = new Set<string>(BUSINESS_SEAT_EMAIL_FEATURES);
  for (const planId of ['personal', 'solo', 'pro'] as const) {
    for (const feature of PLANS[planId].features) lines.add(feature);
  }
  for (const locale of TRANSLATED) {
    const translated = purchaseCopy(locale).features;
    for (const line of lines) {
      assert.ok(
        Object.prototype.hasOwnProperty.call(translated, line),
        `${locale}: "${line}" has no translation in purchase-confirmation-copy.ts`,
      );
      assert.notEqual(translated[line], line, `${locale}: "${line}" is still English`);
    }
    // And nothing is translated that the catalogue no longer lists.
    for (const key of Object.keys(translated)) {
      assert.ok(lines.has(key), `${locale}: "${key}" is not a catalogue feature any more`);
    }
    // The list keeps its length and order.
    assert.equal(purchaseFeatures('solo', { locale }).length, PLANS.solo.features.length);
  }
  // A EUR buyer reads the per-mailbox price in EUR in every language.
  for (const locale of EMAIL_LOCALES) {
    const eur = purchaseFeatures('pro', { locale, currency: 'eur' }).join('\n');
    assert.match(eur, /€/, `${locale}: no euro amount`);
    assert.doesNotMatch(eur, /\$/, `${locale}: a dollar amount on a EUR purchase`);
  }
});

test('names from user input are escaped in the invite and the webhook notice', () => {
  for (const locale of EMAIL_LOCALES) {
    const invite = buildInviteEmail({
      inviterName: '<img src=x onerror=alert(1)>',
      workspaceName: 'A & B <script>',
      role: 'member',
      rawToken: 'ab'.repeat(32),
      locale,
    });
    assert.doesNotMatch(invite.html, /<img|<script/, `${locale}: invite HTML`);
    assert.ok(invite.html.includes('A &amp; B &lt;script&gt;'), `${locale}: the workspace name is shown, escaped`);

    const webhook = buildWebhookDisabledEmail({ endpointId: 'e', disabledAt: 'x', url: 'https://h.example.test/', workspaceName: '<b>x</b>', locale });
    assert.doesNotMatch(webhook.html, /<b>x<\/b>/, `${locale}: webhook HTML`);
    assert.ok(webhook.html.includes('<strong>h.example.test</strong>'), `${locale}: the host is set in bold`);
  }
});
