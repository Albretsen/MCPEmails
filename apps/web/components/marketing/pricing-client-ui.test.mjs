// ---------------------------------------------------------------------------
// /pricing: what a logged-out and a logged-in visitor see, and where every
// button goes.
//
// Run with: npm run test:pricing-ui
//
// WHY THIS EXISTS. The pricing page is prerendered and CDN-cached, so it cannot
// know who is looking at it. The HTML is always the logged-out page. After it
// mounts, the page asks the Supabase browser client for the session and, for a
// signed-in visitor, changes three things:
//
//   - the nav shows their email and a Dashboard button instead of Sign in /
//     Get started;
//   - the Free card's button goes to /dashboard instead of /signup;
//   - each paid card's button goes straight at the checkout route instead of
//     through /signup.
//
// A paid button pointing at the wrong place is a lost sale or, worse, a buyer
// sent to sign up for an account they already have. So this renders the real
// `PricingClient` with the real English messages and pins every CTA target in
// both states, the moment the page flips between them, and that a logged-out
// visitor's page does not change at all when the session check comes back.
//
// `@/lib/supabase/client` is mocked (the DOM test hooks already point it at a
// stub) so the session is whatever the test says and nothing leaves the
// process. `fetch` is replaced because the page posts an analytics beacon.
// ---------------------------------------------------------------------------

import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';

installDom();
// next/link schedules its viewport check on `self.requestIdleCallback`, falling
// back to a timer. Outside a browser there is no `self` at all.
globalThis.self ??= globalThis;

/** What the mocked browser client reports, and what the page did with it. */
let session = { user: null };
let calls = [];
let listeners = [];
let unsubscribed = 0;
/** When set, `getUser()` waits on this before answering. */
let getUserGate = null;

mock.module(new URL('../../scripts/test-stubs/supabase-client.mjs', import.meta.url).href, {
  namedExports: {
    createClient: () => {
      calls.push('createClient');
      return {
        auth: {
          getUser: async () => {
            calls.push('getUser');
            if (getUserGate) await getUserGate;
            return { data: { user: session.user }, error: null };
          },
          onAuthStateChange: (callback) => {
            calls.push('onAuthStateChange');
            listeners.push(callback);
            return { data: { subscription: { unsubscribe: () => { unsubscribed += 1; } } } };
          },
          signOut: async () => ({ error: null }),
        },
      };
    },
  },
});

const { NextIntlClientProvider } = await import('next-intl');
const { default: PricingClient } = await import('./PricingClient.jsx');
const { renderToString } = await import('react-dom/server');

/** Every English namespace, as the request config loads them for the page. */
const messagesDir = new URL('../../messages/en/', import.meta.url);
const messages = Object.fromEntries(
  readdirSync(messagesDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => [f.replace(/\.json$/, ''), JSON.parse(readFileSync(new URL(f, messagesDir), 'utf8'))]),
);
const pricing = messages.pricing;
const home = messages.home;

const USER = { id: 'u-0001', email: 'ada@example.com' };
const PLAN_KEYS = ['free', 'personal', 'solo', 'pro'];
const checkout = (plan, interval) => `/api/stripe/checkout/start?plan=${plan}&interval=${interval}`;
const viaSignup = (plan, interval) => `/signup?redirect=${encodeURIComponent(checkout(plan, interval))}`;

function tree(locale = 'en', props = {}) {
  return createElement(NextIntlClientProvider, { locale, messages }, createElement(PricingClient, { stripePrices: undefined, ...props }));
}

async function renderPricing(t, { user = null, gate = null, locale = 'en', props } = {}) {
  session = { user };
  calls = [];
  listeners = [];
  unsubscribed = 0;
  getUserGate = gate;
  const beacons = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    // The seasonal-offer lookup runs only near a sale window, so it depends on
    // today's date; it is not an analytics beacon and is left out here.
    if (String(url) === '/api/seasonal-offer') return { ok: true, status: 200, json: async () => ({ offers: {} }) };
    beacons.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null });
    return { ok: true, status: 204, json: async () => ({}) };
  };
  const view = await mount(tree(locale, props));
  let unmounted = false;
  const unmount = async () => { if (!unmounted) { unmounted = true; await view.unmount(); } };
  t.after(async () => {
    await unmount();
    globalThis.fetch = previousFetch;
    getUserGate = null;
  });

  const c = view.container;
  return {
    ...view,
    unmount,
    beacons,
    /** The four plan cards' buttons, in ladder order: [text, href]. */
    cardCtas: () => [...c.querySelectorAll('.price-grid .price > a.btn')].map((a) => [a.textContent, a.getAttribute('href')]),
    cardCta: (i) => c.querySelectorAll('.price-grid .price > a.btn')[i],
    navCta: () => [...c.querySelectorAll('header.nav .nav-cta > *')].map((el) => [el.tagName, el.textContent, el.getAttribute('href')]),
    toggle: (label) => [...c.querySelectorAll('.billing-toggle .billing-opt')].find((b) => b.firstChild.nodeValue === label),
    bandCtas: () => [...c.querySelectorAll('.pricing-cta-btns a')].map((a) => [a.textContent, a.getAttribute('href')]),
  };
}

/**
 * One spelling for the same DOM, so server and client markup can be compared.
 * React's server output differs from a client render only in ways that are not
 * content: `<!-- -->` markers between text nodes, resource-preload `<link>`s
 * hoisted to the front, self-closing syntax, attribute order and the spacing
 * inside a `style` attribute.
 */
function canonical(html) {
  const host = document.createElement('div');
  host.innerHTML = html;
  for (const link of host.querySelectorAll('link[rel="preload"]')) link.remove();
  const walker = document.createTreeWalker(host, window.NodeFilter.SHOW_COMMENT);
  const comments = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) comments.push(node);
  for (const comment of comments) comment.remove();
  host.normalize();
  const print = (node) => {
    if (node.nodeType === window.Node.TEXT_NODE) return JSON.stringify(node.nodeValue);
    const value = (a) => (a.name === 'style' ? node.style.cssText : a.value);
    const attrs = [...node.attributes].map((a) => `${a.name}=${JSON.stringify(value(a))}`).sort().join(' ');
    return `<${node.tagName.toLowerCase()} ${attrs}>${[...node.childNodes].map(print).join('')}</>`;
  };
  return [...host.childNodes].map(print).join('');
}

const LOGGED_OUT_NAV = [
  ['A', home.nav.signIn, '/login'],
  ['A', home.nav.getStarted, '/signup'],
];
const LOGGED_IN_NAV = [
  ['SPAN', USER.email, null],
  ['A', home.nav.dashboard, '/dashboard'],
];
const ctaText = (key) => pricing.plans[key].cta;

function loggedOutCtas(interval) {
  return [
    [ctaText('free'), '/signup'],
    [ctaText('personal'), viaSignup('personal', interval)],
    [ctaText('solo'), viaSignup('solo', interval)],
    [ctaText('pro'), viaSignup('pro', interval)],
  ];
}

function loggedInCtas(interval) {
  return [
    [ctaText('free'), '/dashboard'],
    [ctaText('personal'), checkout('personal', interval)],
    [ctaText('solo'), checkout('solo', interval)],
    [ctaText('pro'), checkout('pro', interval)],
  ];
}

// ===========================================================================
// Logged out
// ===========================================================================

test('logged out: every card button goes through /signup, annual preselected', async (t) => {
  const view = await renderPricing(t);
  await waitFor(() => calls.includes('getUser'), { message: 'the session check' });
  await flush(() => new Promise((resolve) => setTimeout(resolve, 20)));

  assert.deepEqual(view.cardCtas(), loggedOutCtas('year'));
  assert.deepEqual(view.navCta(), LOGGED_OUT_NAV);
  assert.deepEqual(view.bandCtas(), [
    [pricing.ctaBand.ctaPrimary, '/signup'],
    [pricing.ctaBand.ctaSecondary, '/docs'],
  ]);
  assert.equal(view.container.querySelector('.nav-signed-in'), null);
});

test('logged out: the Monthly toggle re-targets the paid buttons at the monthly interval', async (t) => {
  const view = await renderPricing(t);
  await flush(() => view.toggle(pricing.billing.monthly).click());
  assert.deepEqual(view.cardCtas(), loggedOutCtas('month'));
  await flush(() => view.toggle(pricing.billing.annual).click());
  assert.deepEqual(view.cardCtas(), loggedOutCtas('year'));
});

test('logged out: the page a visitor gets is the prerendered page, and the session check changes nothing', async (t) => {
  session = { user: null };
  const serverHtml = renderToString(tree());

  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const view = await renderPricing(t, { gate });
  const beforeCheck = view.container.innerHTML;
  assert.equal(canonical(beforeCheck), canonical(serverHtml), 'the first client render is the prerendered HTML');

  await flush(() => { release(); });
  await waitFor(() => calls.includes('getUser'), { message: 'the session check' });
  await flush(() => new Promise((resolve) => setTimeout(resolve, 30)));
  // An INITIAL_SESSION event with no session is what a real client emits too.
  await flush(() => { for (const listener of listeners) listener('INITIAL_SESSION', null); });
  assert.equal(view.container.innerHTML, beforeCheck, 'not one byte of the logged-out page moves');
});

test('logged out: the plan cards show four plans in ladder order, the featured one primary', async (t) => {
  const view = await renderPricing(t);
  const cards = [...view.container.querySelectorAll('.price-grid .price')];
  assert.deepEqual(cards.map((c) => c.querySelector('h4').textContent), PLAN_KEYS.map((k) => pricing.plans[k].name));
  assert.deepEqual(cards.map((c) => c.className), ['price', 'price', 'price featured', 'price']);
  assert.deepEqual(cards.map((c) => c.querySelector('a.btn').className), [
    'btn btn-lg btn-secondary', 'btn btn-lg btn-secondary', 'btn btn-lg btn-primary', 'btn btn-lg btn-secondary',
  ]);
});

test('every paid card says charged today, cancel any time, 14-day refund under its button; Free does not', async (t) => {
  const view = await renderPricing(t);
  const cards = [...view.container.querySelectorAll('.price-grid .price')];
  const lines = cards.map((c) => c.querySelector('[data-checkout-reassurance]')?.textContent ?? null);
  const line = 'Charged today. Cancel any time. 14-day refund.';
  assert.deepEqual(lines, [null, line, line, line]);
  // Directly after the button, inside the card.
  for (const card of cards.slice(1)) {
    assert.equal(card.querySelector('a.btn').nextElementSibling?.dataset.checkoutReassurance, 'subscription');
  }
});

// ===========================================================================
// Logged in
// ===========================================================================

test('logged in: the nav shows the account, Free goes to the dashboard, paid buttons go straight to checkout', async (t) => {
  const view = await renderPricing(t, { user: USER });
  await waitFor(() => view.container.querySelector('.nav-signed-in'), { message: 'the signed-in nav' });

  assert.deepEqual(view.navCta(), LOGGED_IN_NAV);
  assert.equal(view.container.querySelector('.nav-signed-in').getAttribute('title'), USER.email);
  assert.deepEqual(view.cardCtas(), loggedInCtas('year'));
  // The bottom band is the same for everyone.
  assert.deepEqual(view.bandCtas(), [
    [pricing.ctaBand.ctaPrimary, '/signup'],
    [pricing.ctaBand.ctaSecondary, '/docs'],
  ]);
});

test('logged in: the Monthly toggle re-targets checkout at the monthly interval', async (t) => {
  const view = await renderPricing(t, { user: USER });
  await waitFor(() => view.container.querySelector('.nav-signed-in'), { message: 'the signed-in nav' });
  await flush(() => view.toggle(pricing.billing.monthly).click());
  assert.deepEqual(view.cardCtas(), loggedInCtas('month'));
});

test('logged in: the first render is still the logged-out page (it has to match the prerendered HTML)', async (t) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const view = await renderPricing(t, { user: USER, gate });
  assert.deepEqual(view.navCta(), LOGGED_OUT_NAV, 'until the session is known, the page is the logged-out page');
  assert.deepEqual(view.cardCtas(), loggedOutCtas('year'));

  await flush(() => { release(); });
  await waitFor(() => view.container.querySelector('.nav-signed-in'), { message: 'the signed-in nav' });
  assert.deepEqual(view.cardCtas(), loggedInCtas('year'));
});

test('logged in: apart from the nav and the card buttons, the page is the same as logged out', async (t) => {
  const out = await renderPricing(t);
  await waitFor(() => calls.includes('getUser'), { message: 'the session check' });
  const normalise = (container) => {
    const clone = container.cloneNode(true);
    clone.querySelector('header.nav .nav-cta').innerHTML = '';
    for (const a of clone.querySelectorAll('.price-grid .price > a.btn')) a.setAttribute('href', '#');
    return clone.innerHTML;
  };
  const loggedOut = normalise(out.container);
  await out.unmount();

  const view = await renderPricing(t, { user: USER });
  await waitFor(() => view.container.querySelector('.nav-signed-in'), { message: 'the signed-in nav' });
  assert.equal(normalise(view.container), loggedOut);
});

// ===========================================================================
// How the session is read
// ===========================================================================

test('session: one client, one getUser, one auth listener, all from the mount', async (t) => {
  await renderPricing(t, { user: USER });
  await waitFor(() => calls.includes('onAuthStateChange') && calls.includes('getUser'), { message: 'the session wiring' });
  await flush(() => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.deepEqual([...calls].sort(), ['createClient', 'getUser', 'onAuthStateChange']);
  assert.equal(calls[0], 'createClient');
  assert.equal(listeners.length, 1);
});

test('session: an auth event signs the page in and out without a reload', async (t) => {
  const view = await renderPricing(t);
  await waitFor(() => listeners.length === 1, { message: 'the auth listener' });
  assert.deepEqual(view.navCta(), LOGGED_OUT_NAV);

  await flush(() => { listeners[0]('SIGNED_IN', { user: USER }); });
  assert.deepEqual(view.navCta(), LOGGED_IN_NAV);
  assert.deepEqual(view.cardCtas(), loggedInCtas('year'));

  await flush(() => { listeners[0]('SIGNED_OUT', null); });
  assert.deepEqual(view.navCta(), LOGGED_OUT_NAV);
  assert.deepEqual(view.cardCtas(), loggedOutCtas('year'));
});

test('session: leaving the page unsubscribes the auth listener, exactly once', async (t) => {
  const view = await renderPricing(t, { user: USER });
  await waitFor(() => listeners.length === 1, { message: 'the auth listener' });
  assert.equal(unsubscribed, 0);
  await view.unmount();
  await flush(() => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.equal(unsubscribed, 1);
});

test('the pricing-view beacon is still sent, once, for the pricing page', async (t) => {
  const view = await renderPricing(t);
  await waitFor(() => view.beacons.length > 0, { message: 'the analytics beacon' });
  await flush(() => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.deepEqual(view.beacons, [{ url: '/api/analytics/pricing-view', body: { surface: 'pricing_page' } }]);
});

// ===========================================================================
// German page: the language reaches checkout
// ===========================================================================

// /de/pricing's buttons must tell the checkout route the page was German, so
// Stripe shows the German page and its "Zahlungspflichtig abonnieren" button.
// The English messages are enough here: only the hrefs are under test.
const deCheckout = (plan, interval) => `${checkout(plan, interval)}&lang=de`;

test('German page, logged in: paid buttons carry lang=de to checkout', async (t) => {
  const view = await renderPricing(t, { user: USER, locale: 'de' });
  await waitFor(() => view.container.querySelector('.nav-signed-in'), { message: 'the signed-in nav' });
  assert.deepEqual(view.cardCtas().slice(1).map(([, href]) => href), [
    deCheckout('personal', 'year'),
    deCheckout('solo', 'year'),
    deCheckout('pro', 'year'),
  ]);
});

// ── The Business founder price ──────────────────────────────────────────────
// The page server prices Business from the founder pair and attaches the line
// (founder-offer.ts) only while the offer is open; the card then prints the
// founder line and the places left, and nothing else on the page changes.

const FOUNDER_PRICES = {
  pro: {
    monthlyCents: 2900,
    yearlyCents: 27840,
    monthlyPriceConfigured: true,
    yearlyPriceConfigured: true,
    founder: { monthlyCents: 2900, yearlyCents: 27840, addonMonthlyCents: 300, placesLeft: 14, placesTotal: 20 },
  },
};

function pricingHost(stripePrices, compact = false) {
  const html = renderToString(
    createElement(NextIntlClientProvider, { locale: 'en', messages }, createElement(PricingClient, { stripePrices, compact })),
  );
  const host = document.createElement('div');
  host.innerHTML = html;
  return { host, card: host.querySelectorAll('.price-grid .price')[3] };
}

test('compact cards preserve pricing and checkout while moving details below the grid', () => {
  const { host: control } = pricingHost(FOUNDER_PRICES);
  const { host, card } = pricingHost(FOUNDER_PRICES, true);
  const pricesAndLinks = root => [...root.querySelectorAll('.price-grid .price')].map(el => [
    el.querySelector('.num').textContent, el.querySelector('a.btn').getAttribute('href'),
  ]);
  assert.deepEqual(pricesAndLinks(host), pricesAndLinks(control));
  assert.deepEqual([...host.querySelectorAll('.price ul')].map(el => el.children.length), [3, 3, 3, 3]);
  assert.ok(!card.querySelector('[data-founder-line]'));
  assert.equal(host.querySelector('.compact-founder [data-founder-places]').textContent, '14 of 20 places left');
  assert.ok(host.querySelector('details#compare .comparison-tbl'));
  assert.ok(!host.querySelector('.pricing-page-lead'));
});

test('founder offer open: the Business card prints the founder line and places left', () => {
  const { host, card } = pricingHost(FOUNDER_PRICES);
  assert.equal(
    card.querySelector('[data-founder-line]').textContent,
    'Founder price: $29 a month, kept for as long as you stay subscribed. Open to the first 20 companies or until 31 December 2026, whichever comes first. Extra mailboxes are $3 a month each.',
  );
  assert.equal(card.querySelector('[data-founder-places]').textContent, '14 of 20 places left');
  // Annual is the default: $278.40 / 12, and the yearly total from the same pair.
  assert.match(card.querySelector('.num').textContent, /^\$23\.20/);
  assert.match(card.textContent, /Billed \$278\.40\/year/);
  assert.equal(host.querySelectorAll('[data-founder-line]').length, 1);
  assert.match(host.textContent, /Business includes 10 at the founder price above/);
  assert.doesNotMatch(host.textContent, /Business includes 10 for \$39/);
});

test('no founder offer: no founder line anywhere and the closing band quotes $39', () => {
  const { host } = pricingHost(undefined);
  assert.equal(host.querySelectorAll('[data-founder-line], [data-founder-places]').length, 0);
  assert.doesNotMatch(host.textContent, /Founder price/);
  assert.match(host.textContent, /Business includes 10 for \$39/);
});

test('German page, logged out: lang=de is inside the post-signup destination, and on /signup', async (t) => {
  const view = await renderPricing(t, { locale: 'de' });
  await waitFor(() => calls.includes('getUser'), { message: 'the session check' });
  const hrefs = view.cardCtas().slice(1).map(([, href]) => href);
  assert.deepEqual(hrefs, ['personal', 'solo', 'pro'].map(
    (plan) => `/signup?redirect=${encodeURIComponent(deCheckout(plan, 'year'))}&lang=de`,
  ));
});

// ── Business billed per person (business_seat_pricing on) ───────────────────
// The page server prices Business per person (withBusinessSeatPrices) and
// hands the client `businessSeat` (src/lib/billing/business-seat-copy.ts).
// The card, the table, the FAQ and the closing band then quote the seat
// numbers from the plan data, and nothing quotes the flat $39 any more.

const { businessSeatPageCopy } = await import('../../src/lib/billing/business-seat-copy.ts');
const {
  BUSINESS_SEAT_MONTHLY_CENTS,
  BUSINESS_SEAT_YEARLY_CENTS,
  BUSINESS_MIN_SEATS,
  BUSINESS_PRIVATE_INBOXES_PER_PERSON,
  BUSINESS_INCLUDED_INBOXES,
} = await import('../../src/lib/stripe/plans.ts');

const SEAT_PRICES = {
  pro: {
    monthlyCents: BUSINESS_SEAT_MONTHLY_CENTS,
    yearlyCents: BUSINESS_SEAT_YEARLY_CENTS,
    eurMonthlyCents: BUSINESS_SEAT_MONTHLY_CENTS,
    eurYearlyCents: BUSINESS_SEAT_YEARLY_CENTS,
    monthlyPriceConfigured: true,
    yearlyPriceConfigured: true,
    perPerson: { minPeople: BUSINESS_MIN_SEATS },
  },
};

function seatHost() {
  const businessSeat = businessSeatPageCopy('en', SEAT_PRICES);
  const html = renderToString(
    createElement(
      NextIntlClientProvider,
      { locale: 'en', messages },
      createElement(PricingClient, { stripePrices: SEAT_PRICES, businessSeat }),
    ),
  );
  const host = document.createElement('div');
  host.innerHTML = html;
  return { host, card: host.querySelectorAll('.price-grid .price')[3] };
}

const dollars = (cents) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));

test('per person on: the Business card quotes the seat price, per person, and the minimum', () => {
  const { card } = seatHost();
  // Annual is the default: the yearly seat price over 12, per person.
  assert.equal(
    card.querySelector('.num').textContent,
    `$${dollars(Math.round(BUSINESS_SEAT_YEARLY_CENTS / 12))} /person/month`,
  );
  assert.match(card.textContent, new RegExp(`Billed \\$${dollars(BUSINESS_SEAT_YEARLY_CENTS).replace('.', '\\.')}/year per person`));
  assert.equal(
    card.querySelector('[data-business-seat-minimum]').textContent,
    `${BUSINESS_MIN_SEATS} people minimum. You pay for each person who connects a mailbox; anyone without one of their own is free, whatever their role.`,
  );
  const features = [...card.querySelectorAll('li')].map((li) => li.textContent);
  assert.ok(features.includes(`Private mailboxes for each person, up to ${BUSINESS_PRIVATE_INBOXES_PER_PERSON} each`));
  assert.ok(features.includes(`${BUSINESS_INCLUDED_INBOXES} company-wide mailboxes included, then $3 a month each`));
  assert.ok(!features.some((f) => /no extra cost/.test(f)));
});

test('per person on: the table, FAQ and closing band follow, and $39 is gone', () => {
  const { host } = seatHost();
  const text = host.textContent;
  assert.match(text, /Recipient rules for outgoing mail/);
  assert.match(text, /Private mailboxes for each person/);
  assert.match(text, /Unlimited, billed per person with a mailbox/);
  assert.match(text, new RegExp(`Business is \\$${dollars(BUSINESS_SEAT_MONTHLY_CENTS)} per person a month for a team`));
  assert.doesNotMatch(text, /\$39|\$374\.40|Unlimited, no extra cost/);
  // The other cards are untouched.
  const cards = host.querySelectorAll('.price-grid .price');
  assert.equal(cards[2].querySelector('[data-business-seat-minimum]'), null);
});

test('per person off: no seat line anywhere, the page as before', () => {
  const { host } = pricingHost(undefined);
  assert.equal(host.querySelectorAll('[data-business-seat-minimum]').length, 0);
  assert.doesNotMatch(host.textContent, /per person|Recipient rules/);
});

// /help renders the same signed-in header through SignedInNav.
const { default: SignedInNav } = await import('./SignedInNav.jsx');

async function renderHelpNav(t, { user = null, initialUser = null } = {}) {
  session = { user };
  calls = [];
  listeners = [];
  getUserGate = null;
  const view = await mount(createElement(NextIntlClientProvider, { locale: 'en', messages }, createElement(SignedInNav, { initialUser })));
  t.after(() => view.unmount());
  const hasDashboard = () => [...view.container.querySelectorAll('a')].some((a) => a.getAttribute('href') === '/dashboard');
  return { ...view, hasDashboard };
}

test('help header: a signed-in visitor sees Dashboard, as on /pricing', async (t) => {
  const view = await renderHelpNav(t, { user: USER });
  await waitFor(() => view.hasDashboard());
  assert.equal(view.hasDashboard(), true);
  assert.equal(view.container.textContent.includes(home.nav.getStarted), false);
});

test('help header: the server-read session paints Dashboard first; a signed-out browser corrects it', async (t) => {
  const markup = renderToString(createElement(NextIntlClientProvider, { locale: 'en', messages }, createElement(SignedInNav, { initialUser: { email: USER.email } })));
  assert.equal(markup.includes('href="/dashboard"'), true, 'no Sign in flash for a known session');
  const view = await renderHelpNav(t, { user: null, initialUser: { email: USER.email } });
  await waitFor(() => !view.hasDashboard());
  assert.equal(view.container.textContent.includes(home.nav.getStarted), true);
});

test('invoice comparison matches preview, export and review policies across all four plans', async (t) => {
  const view = await renderPricing(t);
  const rows = [...view.container.querySelectorAll('.comparison-tbl tbody tr')];
  const row = (label) => {
    const match = rows.find(tr => tr.firstElementChild.textContent === label);
    assert.ok(match, label);
    return [...match.children].slice(1).map(td => td.querySelector('svg') ? 'check' : td.textContent);
  };
  assert.deepEqual(row('Documents per month'), ['Preview up to 100', '50', '200', '500']);
  assert.deepEqual(row('Scan history (days)'), ['30', '90', '365', '730']);
  assert.deepEqual(row('Export destinations'), ['No export', '1', '8', '8']);
  assert.deepEqual(row('Team review by admins'), ['–', '–', '–', 'check']);
});

test('Air pricing preserves annual totals and checkout targets with keyboard-readable controls and comparison headings', async t => {
  const { AirProvider } = await import('@/components/AirProvider');
  session = { user: null };
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({}) });
  t.after(() => { globalThis.fetch = previousFetch; });
  const view = await mount(createElement(AirProvider, { air: true, measure: false }, tree()));
  t.after(() => view.unmount());
  const root = view.container;
  const cards = [...root.querySelectorAll('[data-fares] .price')];
  assert.deepEqual(cards.map(card => card.querySelector('h2').textContent), PLAN_KEYS.map(key => pricing.plans[key].name));
  assert.equal(cards[1].querySelector('strong').textContent, pricing.plans.personal.features[1]);
  assert.equal(cards[1].querySelector('.price-annual-note').textContent, pricingHost(undefined).host.querySelector('.price-annual-note').textContent);
  assert.ok(cards[2].querySelector('.btn-primary'));
  assert.equal(root.querySelectorAll('#compare th[scope="col"]').length, 5);
  assert.ok(root.querySelector('#compare th[scope="row"]'));
  const [monthly, annual] = root.querySelectorAll('.billing-opt');
  assert.equal(annual.getAttribute('aria-pressed'), 'true');
  await flush(() => monthly.click());
  assert.equal(annual.getAttribute('aria-pressed'), 'false');
  assert.equal(monthly.getAttribute('aria-pressed'), 'true');
  assert.equal(cards[1].querySelector('.price-annual-note'), null);
  assert.deepEqual(cards.map(card => card.querySelector('a.btn').getAttribute('href')), loggedOutCtas('month').map(([, href]) => href));
});

// ===========================================================================
// Mainland China (src/lib/stripe/china-wallets.ts): one line under the cards,
// only when the page is handed the mode, which it is on /zh/pricing alone.
// ===========================================================================

test('the Alipay and WeChat Pay line names the price and leads to sign-up, or to Billing', async (t) => {
  const line = (view) => [...view.container.querySelectorAll('.pricing-footnote')].find((p) => /Alipay|WeChat Pay/.test(p.textContent));
  const text = (key, price) => pricing.cardsFootnote[key].replace(/<\/?pass>/g, '').replace('{price}', price);

  const without = await renderPricing(t, { locale: 'zh' });
  assert.equal(line(without) === undefined, true);

  const cny = await renderPricing(t, { locale: 'zh', props: { chinaWallets: 'cny' } });
  assert.equal(line(cny).textContent, text('chinaWalletsCny', '¥199'));
  assert.equal(line(cny).querySelector('a').getAttribute('href'), '/signup?redirect=%2Fdashboard%2Fsettings%23settings-billing&lang=zh');
  const usd = await renderPricing(t, { locale: 'zh', props: { chinaWallets: 'usd' } });
  assert.equal(line(usd).textContent, text('chinaWallets', '$29'));
  const wechat = await renderPricing(t, { locale: 'zh', props: { chinaWallets: 'wechat' } });
  assert.equal(line(wechat).textContent, text('chinaWalletsWechat', '¥199'));
  assert.equal(/alipay/i.test(wechat.container.textContent), false);

  const signedIn = await renderPricing(t, { locale: 'zh', user: USER, props: { chinaWallets: 'cny' } });
  await waitFor(() => signedIn.container.querySelector('.nav-signed-in'), { message: 'the signed-in nav' });
  assert.equal(line(signedIn).querySelector('a').getAttribute('href'), '/dashboard/settings#settings-billing');
});
