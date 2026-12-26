'use client';

import OrganizerLinks from './OrganizerLinks';
import { useCallback, useEffect, useState, Fragment, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useAir } from '@/components/AirProvider';
import { Nav, Footer } from './Sections';
import { useSignedInUser } from './useSignedInUser';
import { MIcon } from '../MarketingPrimitives';
import { parseUpgradeIntent, pricingUpgradeHref } from '@/lib/billing/upgrade-intent.mjs';
import { withReadingLang } from '@/i18n/reading-lang.mjs';
import { usePricingView } from '@/lib/analytics/use-pricing-view.mjs';
import { destinationLimit, plans as invoicePlans, previewLimit } from '@/lib/invoices/limits';
import { LOCALES as invoiceLocales, PATH as invoicePath } from '@/lib/invoices/landing.mjs';
import { PERSONAL_PASS_3M, PLANS as CATALOGUE } from '@/lib/stripe/plans';
import { formatAmountCents, formatPriceCents, formatUsdCopy } from '@/lib/stripe/annual-offer';
import { chargesCny, cnyPassPrice, walletsKey } from '@/lib/stripe/china-wallets';
import { BLACK_WEEK_2026 } from '@/lib/stripe/seasonal-offer';
import {
  seasonalOfferForPlan,
  seasonalOfferValues,
  shouldFetchSeasonalOffers,
} from '@/lib/billing/seasonal-offer-view.mjs';
import ProPriceNotice, { useProPriceNoticeVisible } from '../ProPriceNotice';
import { CheckoutReassurance } from '../CheckoutReassurance';
import { proPriceNoticeCopy } from '@/lib/stripe/pro-price-notice-copy.mjs';
import { euroizeAmounts, eurCentsFor, formatMoneyCents } from '@/lib/stripe/eur-prices';
import { useDisplayCurrency } from './useDisplayCurrency';

/* ─── Plan data ─────────────────────────────────────────────── */
// The value metric is CONNECTED INBOXES. Free is one inbox, Personal is three
// for one person, Pro is up to 10 for one person running a business, and
// Business includes 10, sells each extra mailbox and adds people. Since
// 2026-09-12 Free also carries a public allowance of 150 email actions a
// calendar month (first 3 days uncounted), stated in the table and the FAQ;
// paid tiers have no monthly cap and their fair-use ceilings stay silent
// (see src/lib/stripe/plans.ts, FREE_ACTION_ALLOWANCE / FREE_ACTION_GRACE_DAYS).
//
// NOTE: the "Pro" tier keeps the internal key `solo` and "Business" keeps `pro`, so
// live Stripe prices (keyed by plan id) resolve correctly. Only the display
// names changed. `personal` is the one id that matches its own display name.
// User-facing copy (name, desc, cta, features) is read from the `pricing`
// message bundle via `plans.<key>.*`.

// Prices are NOT written here. They come from Stripe (`stripePrices`), and
// when that is unavailable from the catalogue in src/lib/stripe/plans.ts, the
// one place a price is defined. This table used to carry its own copy, which
// was still quoting Pro at $29 three weeks after Pro became $15.
const PLANS = [
  {
    key: 'free',
    perKey: 'card.perForever',
    featured: false,
    ctaHref: '/signup',
    ctaPrimary: false,
  },
  {
    key: 'personal',
    perKey: 'card.perMonth',
    featured: false,
    ctaHref: '/signup',
    ctaPrimary: false,
  },
  {
    key: 'solo',
    perKey: 'card.perMonth',
    featured: true,
    ctaHref: '/signup',
    ctaPrimary: true,
  },
  {
    key: 'pro',
    perKey: 'card.perMonth',
    featured: false,
    ctaHref: '/signup',
    ctaPrimary: false,
  },
];

/* ─── Comparison table data ─────────────────────────────────── */
// Plan-availability matrix only. Labels (section + feature names) and string
// values are resolved from the message bundle by key.

// Column order is the ladder order: free, personal, solo ("Pro"), pro ("Business").
// EVERY row must carry all four keys. A missing key renders an empty cell
// instead of failing the build, so new rows have to be checked by eye.

const TABLE_SECTIONS = [
  {
    key: 'usage',
    rows: [
      // Pro is capped at PRO_INBOX_CAP and Business includes
      // BUSINESS_INCLUDED_INBOXES plus a per-mailbox price (src/lib/stripe/plans.ts).
      // Pro workspaces from before the 2026-10 cap keep unlimited; the dashboard
      // says so, this public table quotes what a new customer buys.
      { key: 'inboxes',  free: 'values.oneInbox',  personal: 'values.threeInboxes', solo: 'values.tenMailboxes', pro: 'values.businessMailboxes' },
      // Free's allowance is public and must match FREE_ACTION_ALLOWANCE /
      // FREE_ACTION_GRACE_DAYS in src/lib/stripe/plans.ts. Paid tiers never
      // print a number: they have no monthly cap, subject to fair use.
      { key: 'actions',  free: 'values.actionsFree', personal: 'values.actionsPaid', solo: 'values.actionsPaid', pro: 'values.actionsPaid' },
      { key: 'keys',     free: 'values.unlimited', personal: 'values.unlimited',    solo: 'values.unlimited', pro: 'values.unlimited' },
      // `webhooksEnabled` in src/lib/stripe/plans.ts, enforced by the
      // /api/webhook-endpoints routes and by webhooks_plan_allowed() in SQL.
      { key: 'webhooks', free: false, personal: false, solo: true, pro: true },
      // Personal and Pro are deliberately single-seat: other people signing in
      // is what Business is for, at no per-person price. The value is a count,
      // not "Just you": the old wording was true about logins and read as "not
      // for a company", which is wrong about the buyer.
      // src/lib/personas/business-copy.test.ts keeps "Just you" from returning.
      { key: 'members',  free: 'values.oneSeat', personal: 'values.oneSeat',     solo: 'values.oneSeat', pro: 'values.unlimitedPeople' },
      { key: 'burst',    free: 'values.burstFree', personal: 'values.burstPersonal', solo: 'values.burstSolo', pro: 'values.burstPro' },
      // On every tier, and broken out as its own row on purpose. It is an
      // inbox setting (`inboxes.send_review_mode`) with no plan gate anywhere,
      // and a customer asked in 2026-09 whether it was a paid feature because
      // the Personal card used to list it as one.
      { key: 'approvals', free: true, personal: true, solo: true, pro: true },
    ],
  },
  {
    key: 'invoices',
    rows: [
      { key: 'documents', free: 'values.invoicePreview', personal: invoicePlans.personal.limit, solo: invoicePlans.pro.limit, pro: invoicePlans.business.limit },
      { key: 'scanDays', free: invoicePlans.free.historyDays, personal: invoicePlans.personal.historyDays, solo: invoicePlans.pro.historyDays, pro: invoicePlans.business.historyDays },
      { key: 'destinations', free: 'values.invoiceNoExport', personal: 1, solo: destinationLimit, pro: destinationLimit },
      { key: 'teamReview', free: false, personal: false, solo: false, pro: true },
    ],
  },
  {
    key: 'providers',
    rows: [
      { key: 'gmail',       free: true, personal: true, solo: true, pro: true },
      // Microsoft Graph OAuth. No plan gate: the inbox cap is the only limit,
      // enforced in /auth/outlook/callback like every other connector.
      { key: 'outlook',     free: true, personal: true, solo: true, pro: true },
      { key: 'fastmail',    free: true, personal: true, solo: true, pro: true },
      { key: 'appPassword', free: true, personal: true, solo: true, pro: true },
      { key: 'imap',        free: true, personal: true, solo: true, pro: true },
    ],
  },
  {
    key: 'mcpTools',
    // MCP tool names are not translated; render the raw names verbatim.
    rows: [
      { name: 'inbox_list',     free: true, personal: true, solo: true, pro: true },
      { name: 'email_read',     free: true, personal: true, solo: true, pro: true },
      { name: 'email_organize', free: true, personal: true, solo: true, pro: true },
      { name: 'email_compose',  free: true, personal: true, solo: true, pro: true },
      { name: 'folder',         free: true, personal: true, solo: true, pro: true },
      { name: 'draft',          free: true, personal: true, solo: true, pro: true },
      { name: 'schedule',       free: true, personal: true, solo: true, pro: true },
      { name: 'contact_search', free: true, personal: true, solo: true, pro: true },
      // Pro feature tools (pro-features.ts PRO_FEATURE_TOOLS): listed to every
      // key since launch, refused with an upgrade note below Pro.
      { name: 'reminder',       free: false, personal: false, solo: true, pro: true },
      { name: 'reminder_list',  free: false, personal: false, solo: true, pro: true },
    ],
  },
  {
    // The Pro features. All new at launch: nothing here was ever on Free or
    // Personal. Each row is gated to Pro and Business (`solo`, `pro`) in
    // mcp-server/pro-features.ts and apps/web/src/lib/plans/pro-features.ts.
    key: 'chatClosed',
    rows: [
      { key: 'followUps',    free: false, personal: false, solo: true, pro: true },
      { key: 'snooze',       free: false, personal: false, solo: true, pro: true },
      { key: 'brief',        free: false, personal: false, solo: true, pro: true },
      { key: 'searchAll',    free: false, personal: false, solo: true, pro: true },
      { key: 'instructions', free: false, personal: false, solo: true, pro: true },
    ],
  },
  {
    key: 'analytics',
    rows: [
      { key: 'dashboard', free: true,              personal: true,                 solo: true,               pro: true },
      // Only what Business really does today. No SSO, audit-log or priority
      // support rows: none of those exist on any plan.
      { key: 'roles',          free: false, personal: false, solo: false, pro: true },
      { key: 'adminApprovals', free: false, personal: false, solo: false, pro: true },
      { key: 'workspaces',     free: false, personal: false, solo: false, pro: true },
      // The ONLY analytics difference between the tiers. The dashboard itself
      // is on every plan, so listing "usage analytics" as a paid feature was
      // the claim this row replaces. Values mirror `analyticsRetentionDays` in
      // src/lib/stripe/plans.ts, enforced via src/lib/analytics/retention.ts.
      { key: 'history',   free: 'values.history30', personal: 'values.history90',   solo: 'values.history2y', pro: 'values.history2y' },
    ],
  },
  {
    key: 'privacy',
    rows: [
      { key: 'neverStored', free: true,  personal: true,  solo: true,  pro: true },
      { key: 'encrypted',   free: true,  personal: true,  solo: true,  pro: true },
    ],
  },
  {
    key: 'support',
    rows: [
      { key: 'community', free: true,  personal: true,  solo: true,  pro: true },
      { key: 'email',     free: true,  personal: true,  solo: true,  pro: true },
      { key: 'priority',  free: false, personal: true,  solo: true,  pro: true },
    ],
  },
];

/* ─── Business per person ───────────────────────────────────── */
// While `business_seat_pricing` is on, the page server hands PricingClient
// `businessSeat` (src/lib/billing/business-seat-copy.ts) and the table reads
// as below. Off, TABLE_SECTIONS is rendered untouched.
//
// Rows that exist only then, inserted after "Admins approve sends held for
// review". Private mailboxes and recipient rules are Business-only in the
// code (inboxes.visibility, workspaces.allowed_recipient_domains). The audit
// log and its CSV export are not gated by plan, so that row is checked
// everywhere.
const SEAT_ROWS = [
  { key: 'privateMailboxes', free: false, personal: false, solo: false, pro: true },
  { key: 'recipientRules',   free: false, personal: false, solo: false, pro: true },
  { key: 'auditExport',      free: true,  personal: true,  solo: true,  pro: true },
];

/**
 * TABLE_SECTIONS with Business priced per person: the two Business cells
 * that described the flat price become literal text, and SEAT_ROWS join the
 * analytics section. Labels for the new rows are literal text too.
 */
function seatTableSections(sections, seat) {
  if (!seat) return sections;
  return sections.map((section) => {
    const rows = section.rows.map((row) => {
      if (row.key === 'inboxes') return { ...row, pro: { text: seat.values.inboxes } };
      if (row.key === 'members') return { ...row, pro: { text: seat.values.members } };
      return row;
    });
    if (section.key !== 'analytics') return { ...section, rows };
    const at = rows.findIndex((row) => row.key === 'adminApprovals') + 1;
    const added = SEAT_ROWS.map((row) => ({ ...row, label: seat.rows[row.key] }));
    return { ...section, rows: [...rows.slice(0, at), ...added, ...rows.slice(at)] };
  });
}

/* ─── Sub-components ─────────────────────────────────────────── */

function BillingToggle({ annual, onChange }) {
  const air = useAir();
  const t = useTranslations('pricing');
  return (
    <div className="billing-toggle">
      <button
        className={'billing-opt' + (!annual ? ' active' : '')}
        type={air ? 'button' : undefined}
        aria-pressed={air ? !annual : undefined}
        onClick={() => onChange(false)}
      >
        {t('billing.monthly')}
      </button>
      <button
        className={'billing-opt' + (annual ? ' active' : '')}
        type={air ? 'button' : undefined}
        aria-pressed={air ? annual : undefined}
        onClick={() => onChange(true)}
      >
        {t('billing.annual')}
        <span className="billing-save">{t('billing.save')}</span>
      </button>
    </div>
  );
}

/**
 * Reads `?plan=` and `?interval=` off the URL and hands the pair to the page.
 * Renders nothing.
 *
 * WHY A SEPARATE, NULL-RENDERING COMPONENT. useSearchParams opts its subtree
 * out of static rendering, and the caller wraps this in a Suspense boundary so
 * the opt-out stops here. Reading the params from the page component instead
 * would have cost the whole marketing page its prerendered HTML, which is the
 * asset this page's entire SEO position is made of. As a leaf that renders
 * null, the boundary's fallback is nothing and the surrounding HTML is
 * unchanged.
 *
 * WHY AN EFFECT AND NOT AN INITIAL STATE. The prerendered HTML necessarily
 * shows the default (annual, nothing highlighted). Seeding state from the URL
 * during the first client render would therefore disagree with that HTML and
 * fail hydration. Applying it just after is the same shape the page already
 * uses for the signed-in Nav, and lands within a frame of hydration.
 *
 * parseUpgradeIntent is the allowlist the checkout route and the paywall links
 * both use, so an unknown plan, a misspelt interval, a stale link or a
 * hand-typed query string produces no intent at all and the page keeps exactly
 * today's behaviour. A bad query string must never be able to break /pricing.
 */
function UpgradeIntentReader({ onIntent }) {
  const params = useSearchParams();
  const plan = params.get('plan');
  const interval = params.get('interval');
  useEffect(() => {
    const intent = parseUpgradeIntent(plan, interval);
    if (intent) onIntent(intent);
  }, [plan, interval, onIntent]);
  return null;
}

/**
 * The live seasonal first-year offers (Black Week 2026), or null.
 *
 * WHY AFTER MOUNT. This page is prerendered and CDN cached, and its HTML must
 * not change for the offer: the titles, meta description and JSON-LD stay
 * exactly what crawlers already read. So the offer is fetched from
 * /api/seasonal-offer once the page is in the browser, and it switches on and
 * off at the window boundaries with no deploy and no revalidation of the page.
 * Outside a margin around the window no request is made at all. The server
 * render and the first client render both show no offer, so hydration agrees.
 *
 * A tab left open past the end drops the line at `endsAt` rather than at the
 * next reload.
 */
function useSeasonalOffers() {
  const [offers, setOffers] = useState(null);
  useEffect(() => {
    if (!shouldFetchSeasonalOffers(BLACK_WEEK_2026, Date.now(), process.env.NODE_ENV)) return undefined;
    let cancelled = false;
    let timer = null;
    fetch('/api/seasonal-offer')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.offers || typeof data.offers !== 'object') return;
        setOffers(data.offers);
        const ends = Object.values(data.offers)
          .map((o) => Date.parse(o?.endsAt))
          .filter(Number.isFinite);
        const wait = ends.length ? Math.min(...ends) + 1000 - Date.now() : -1;
        if (wait > 0 && wait < 2 ** 31 - 1) {
          timer = setTimeout(() => { if (!cancelled) setOffers({}); }, wait);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);
  return offers;
}

/**
 * The Black Week line under an annual price: the first-year price, the renewal
 * price in the same sentence, the computed saving, and the fixed end date.
 * Every number comes from the offer object. Renders nothing without one.
 */
function SeasonalOfferLine({ offer, planKey }) {
  const t = useTranslations('pricing');
  const locale = useLocale();
  const values = seasonalOfferValues(offer, locale);
  if (!values) return null;
  return (
    <div className="price-seasonal" data-seasonal-offer={planKey}>
      <p>{t('seasonal.line', values)}</p>
      <p className="price-seasonal-ends">{t('seasonal.ends', { date: values.date, time: values.time })}</p>
    </div>
  );
}

function FounderNote({ founder, currency }) {
  const t = useTranslations('pricing');
  const locale = useLocale();
  const money = (text) => currency === 'eur' ? euroizeAmounts(text, locale) : text;
  return (
    <>
      <p className="price-annual-note" data-founder-line="">
        {money(
          t('founder.line', {
            price: formatAmountCents(founder.monthlyCents, locale),
            addon: formatAmountCents(founder.addonMonthlyCents, locale),
            total: founder.placesTotal,
          }),
        )}
      </p>
      <p className="price-annual-note" data-founder-places="">
        {t('founder.places', { left: founder.placesLeft, total: founder.placesTotal })}
      </p>
    </>
  );
}

// Indices in the existing translated feature lists. Put mailbox capacity first.
const HIGHLIGHTS = {
  free: [0, 1, 3],
  personal: [1, 0, 4],
  solo: [1, 0, 4],
  pro: [1, 2, 3],
};

function PlanCards({ compact, annual, stripePrices, user, highlightPlan, currency = 'usd', seasonalOffers = null, businessSeat = null }) {
  const air = useAir();
  const t = useTranslations('pricing');
  const locale = useLocale();
  // EUR (an EU visitor, STRIPE_EUR_PRICES on): same digits, euro sign in the
  // reader's format, VAT included. USD keeps today's rendering exactly.
  const eur = currency === 'eur';
  const money = (text) => (eur ? euroizeAmounts(text, locale) : text);
  // No entitlement is read here any more. The Personal CTA used to become a
  // non-interactive status line for a visitor holding `unlimited_inboxes`,
  // matching a 409 in checkout-core. Both are gone: the grant lifts only
  // maxInboxes, it survives onto a paid plan, and Personal raises the action
  // ceiling, the burst rate, the billing portal and the support tier, so it is
  // an upgrade for that cohort. See the offeredPlans note in
  // dashboard/Pages.jsx before reinstating either half.
  return (
    <div className="price-grid">
      {PLANS.map(plan => {
        // Derive live prices from Stripe, falling back to the catalogue.
        const liveMonthlyCents = stripePrices?.[plan.key]?.monthlyCents;
        const liveYearlyCents = stripePrices?.[plan.key]?.yearlyCents;

        const monthlyCents =
          liveMonthlyCents != null && liveMonthlyCents > 0
            ? liveMonthlyCents
            : CATALOGUE[plan.key].monthlyPriceCents;

        const yearlyCents =
          liveYearlyCents != null && liveYearlyCents > 0
            ? liveYearlyCents
            : CATALOGUE[plan.key].yearlyPriceCents;

        const liveMonthly = monthlyCents / 100;

        // Formatted, never rounded to whole dollars: Personal's $86.40 a year
        // is $7.20 a month, and Math.round would print a $7 nobody is charged.
        // The decimal separator follows the page's locale (/de and /pt showed
        // "$7.20" next to copy that writes "$86,40"); see formatUsdCopy.
        let priceDisplay;
        if (eur) {
          // Stripe's EUR currency option, else the same digits as USD.
          const eurMonthly = eurCentsFor(stripePrices?.[plan.key]?.eurMonthlyCents, monthlyCents);
          const eurYearly = eurCentsFor(stripePrices?.[plan.key]?.eurYearlyCents, yearlyCents);
          priceDisplay =
            monthlyCents === 0
              ? formatMoneyCents(0, 'eur', locale)
              : annual && eurYearly
              ? formatMoneyCents(Math.round(eurYearly / 12), 'eur', locale)
              : formatMoneyCents(eurMonthly, 'eur', locale);
        } else {
          priceDisplay =
            monthlyCents === 0
              ? (String(locale).startsWith('pt') ? formatUsdCopy(0, locale) : '$0')
              : annual && yearlyCents
              ? formatUsdCopy(Math.round(yearlyCents / 12), locale)
              : formatUsdCopy(monthlyCents, locale);
        }

        // The message writes its own currency sign, so it gets the bare amount
        // (and `money` swaps that sign for the euro when EUR is shown).
        const eurYearlyTotal = eur ? eurCentsFor(stripePrices?.[plan.key]?.eurYearlyCents, yearlyCents) : null;
        const annualTotalCents = eur ? eurYearlyTotal : yearlyCents;
        const liveAnnualTotal = annualTotalCents ? formatAmountCents(annualTotalCents, locale) : null;

        // Business billed per person: set only while business_seat_pricing is on.
        const seat = plan.key === 'pro' ? businessSeat?.card ?? null : null;
        const perDisplay = liveMonthly === 0 ? t(plan.perKey) : seat ? seat.per : t('card.perMonth');
        // Set only on Business, only while the founder offer is open.
        const founder = plan.key === 'pro' ? stripePrices?.pro?.founder ?? null : null;
        const features = (seat ? seat.features : t.raw(`plans.${plan.key}.features`)).map(money);

        const highlights = seat ? [2, 1, 3] : HIGHLIGHTS[plan.key];
        const visibleFeatures = air ? highlights.slice(1).map(i => features[i])
          : compact ? highlights.map(i => features[i]) : features;

        // The card the visitor was quoted at an in-product paywall, if they
        // arrived from one. It gets the ring .featured already uses and NOT the
        // "Most popular" badge, because those are two different claims: one is
        // about what other people buy, this one is "here is the plan you were
        // just offered".
        const chosen = plan.key === highlightPlan;
        // One primary button at a time. Absent an intent this is the featured
        // plan, as it has always been; with an intent the chosen card owns the
        // primary action and everything else steps down, so the page answers
        // the question the visitor actually arrived with rather than re-opening
        // the one the marketing page likes to ask.
        const ctaPrimary = highlightPlan ? chosen : plan.ctaPrimary;

        return (
          <div
            className={'price' + (plan.featured ? ' featured' : '') + (chosen ? ' price-chosen' : '')}
            data-badge={plan.featured ? t('mostPopular') : undefined}
            key={plan.key}
          >
            {air && (
              <div className="fare-title">
                <h2>{t(`plans.${plan.key}.name`)}</h2>
                <strong>{features[highlights[0]]}</strong>
              </div>
            )}
            <div>
              {!air && <h4>{t(`plans.${plan.key}.name`)}</h4>}
              {/* Price and unit stay on one line. The lengths feed the CSS
                  that shrinks the figure only when a card is too narrow for
                  both (Business: "/person/month"), so it never wraps. */}
              <div
                className="num"
                style={{ '--price-ch': String(priceDisplay).length, '--unit-ch': perDisplay ? perDisplay.length : 0 }}
              >
                {priceDisplay}
                {perDisplay && <small> {perDisplay}</small>}
              </div>
              {eur && liveMonthly > 0 && (
                <p className="price-annual-note">{t('card.inclVat')}</p>
              )}
              {annual && liveMonthly > 0 && (
                <p className="price-annual-note">
                  {money(seat ? seat.billedYearly : t('card.billedYearly', { total: liveAnnualTotal }))}
                </p>
              )}
              {/* Business per person: the minimum, and who is free. */}
              {seat && (
                <p className="price-annual-note" data-business-seat-minimum="">{seat.minimum}</p>
              )}
              {/* Annual Personal and Pro only, inside the window only.
                  Business and monthly never get one: the offer map has no
                  entry for them, and the monthly view does not ask. */}
              {annual && seasonalOffers && (
                <SeasonalOfferLine offer={seasonalOfferForPlan(seasonalOffers, plan.key)} planKey={plan.key} />
              )}
              {!compact && founder && <FounderNote founder={founder} currency={currency} />}
              {air ? null : compact ? (
                <p className="price-tagline">{t(`compact.${plan.key}`)}</p>
              ) : (
                <>
                  {t.has(`plans.${plan.key}.tagline`) && (
                    <p className="price-tagline">{t(`plans.${plan.key}.tagline`)}</p>
                  )}
                  <p className="price-desc">{seat ? seat.desc : t(`plans.${plan.key}.desc`)}</p>
                </>
              )}
            </div>
            {!air && <ul>
              {visibleFeatures.map((f) => (
                <li key={f}><MIcon name="check" size={14} color="var(--mint-600)" />{f}</li>
              ))}
            </ul>}
            {plan.key === 'free' ? (
              <a
                className={'btn btn-lg ' + (ctaPrimary ? 'btn-primary' : 'btn-secondary')}
                href={user ? '/dashboard' : withReadingLang(plan.ctaHref, locale)}
                style={{ textAlign: 'center', justifyContent: 'center' }}
              >
                {t(`plans.${plan.key}.cta`)}
              </a>
            ) : (
              /* A paid CTA points straight at GET /api/stripe/checkout/start,
                 which authenticates and 303s to Stripe in one request. It used
                 to point at /dashboard/settings?upgrade=, which server-rendered
                 and hydrated the entire dashboard before a client effect could
                 begin checkout. Keep this a plain <a>: a next/link <Link> would
                 prefetch the checkout route.

                 The reassurance line sits under the button only, never in the
                 page title or description (a snippet test owns those). */
              <>
                <a
                  className={'btn btn-lg ' + (ctaPrimary ? 'btn-primary' : 'btn-secondary')}
                  href={withReadingLang(pricingUpgradeHref(plan.key, annual, Boolean(user), locale), locale)}
                  style={{ textAlign: 'center', justifyContent: 'center' }}
                >
                  {t(`plans.${plan.key}.cta`)}
                </a>
                {/* A sibling, not a wrapper: the button stays a direct child
                    of .price. The negative margin pulls it to 8px under the
                    button inside the card's 18px gap. */}
                <CheckoutReassurance locale={locale} align="center" style={{ margin: '-10px 0 0' }} />
              </>
            )}
            {air && (
              <div className="fare-features">
                <ul>
                  {visibleFeatures.map(f => (
                    <li key={f}><MIcon name="check" size={14} />{f}</li>
                  ))}
                </ul>
                {compact ? <p className="price-tagline">{t(`compact.${plan.key}`)}</p> : (
                  <details>
                    <summary>{t('comparison.sections.usage.label')}</summary>
                    {t.has(`plans.${plan.key}.tagline`) && (
                      <p className="price-tagline">{t(`plans.${plan.key}.tagline`)}</p>
                    )}
                    <p className="price-desc">{seat ? seat.desc : t(`plans.${plan.key}.desc`)}</p>
                    <ul>
                      {features.map((f, i) => highlights.includes(i) ? null : (
                        <li key={f}><MIcon name="check" size={14} />{f}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function TableCell({ value, role }) {
  if (value === true) {
    return (
      <td role={role} className="tbl-check">
        <MIcon name="check" size={16} color="var(--mint-600)" />
      </td>
    );
  }
  if (value === false) {
    return <td role={role} className="tbl-dash"><span>–</span></td>;
  }
  return <td role={role} className="tbl-val">{value}</td>;
}

function ComparisonTable({ currency = 'usd', businessSeat = null }) {
  const t = useTranslations('pricing');
  const locale = useLocale();
  const air = useAir();
  const RowLabel = air ? 'th' : 'td';
  // Explicit roles preserve table semantics where mobile rows use CSS grid.
  const cellRole = air ? 'cell' : undefined;
  // String cell values are stored as message keys (e.g. "values.unlimited");
  // booleans render as check/dash. Translate keys, pass booleans through.
  // "then $3 a month each" follows the visitor's currency like the cards do.
  // A `{ text }` cell is literal copy (Business per person, see seatTableSections).
  const cell = (v) => {
    if (v && typeof v === 'object') return currency === 'eur' ? euroizeAmounts(v.text, locale) : v.text;
    if (typeof v !== 'string') return v;
    const text = v === 'values.invoicePreview'
      ? t('comparison.values.invoicePreview', { count: previewLimit })
      : t(`comparison.${v}`);
    return currency === 'eur' ? euroizeAmounts(text, locale) : text;
  };
  const sections = seatTableSections(TABLE_SECTIONS, businessSeat?.pricing ?? null);

  return (
    <div className="comparison-wrap" role={air ? "region" : undefined} aria-label={air ? t('comparison.title') : undefined}>
      <table className="comparison-tbl" role={air ? 'table' : undefined}>
        <thead role={air ? 'rowgroup' : undefined}>
          <tr role={air ? 'row' : undefined}>
            <th role={air ? 'columnheader' : undefined} scope={air ? 'col' : undefined} className="feat-col">{t('comparison.featureCol')}</th>
            <th role={air ? 'columnheader' : undefined} scope={air ? 'col' : undefined}>{t('comparison.free')}</th>
            <th role={air ? 'columnheader' : undefined} scope={air ? 'col' : undefined}>{t('comparison.personal')}</th>
            <th role={air ? 'columnheader' : undefined} scope={air ? 'col' : undefined} className="featured-col">{t('comparison.solo')}</th>
            <th role={air ? 'columnheader' : undefined} scope={air ? 'col' : undefined}>{t('comparison.business')}</th>
          </tr>
        </thead>
        <tbody role={air ? 'rowgroup' : undefined}>
          {sections.map(section => (
            <Fragment key={section.key}>
              <tr role={air ? 'row' : undefined} className="tbl-section-head">
                <td role={cellRole} colSpan={5}>
                  {section.key === 'invoices' && invoiceLocales.includes(locale)
                    ? <Link href={invoicePath}>{t('comparison.sections.invoices.label')}</Link>
                    : t(`comparison.sections.${section.key}.label`)}
                </td>
              </tr>
              {section.rows.map(row => {
                // MCP tool rows carry a raw `name`; all others reference a
                // translated feature label by `key`.
                const featureLabel = row.name
                  ? row.name
                  : row.label ?? t(`comparison.sections.${section.key}.rows.${row.key}`);
                return (
                  <tr role={air ? 'row' : undefined} key={row.name || row.key}>
                    <RowLabel role={air ? 'rowheader' : undefined} scope={air ? "row" : undefined} className="feat-name">{featureLabel}</RowLabel>
                    <TableCell role={cellRole} value={cell(row.free)} />
                    <TableCell role={cellRole} value={cell(row.personal)} />
                    <TableCell role={cellRole} value={cell(row.solo)} />
                    <TableCell role={cellRole} value={cell(row.pro)} />
                  </tr>
                );
              })}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FaqItem({ q, a }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={'faq-item' + (open ? ' open' : '')}>
      <button className="faq-q" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <span>{q}</span>
        <span className="faq-chevron">
          <MIcon name="arrow" size={14} color="var(--fg-3)" />
        </span>
      </button>
      {open && <div className="faq-a">{a}</div>}
    </div>
  );
}

/* ─── Page ───────────────────────────────────────────────────── */

/**
 * @param {{
 *   stripePrices?: import('@/lib/stripe/getPrices').StripePricesMap,
 *   eurEnabled?: boolean,
 *   businessSeat?: import('@/lib/billing/business-seat-copy').BusinessSeatPageCopy | null,
 * }} props
 *
 * `businessSeat` is the per-person Business copy, set by the page server only
 * while `business_seat_pricing` is on. Null (production today) renders the
 * page exactly as before.
 *
 * `eurEnabled` is STRIPE_EUR_PRICES as the server read it. Off (the default),
 * the page never asks for the visitor's country and renders USD exactly as
 * before. On, an EU visitor sees the same digits in EUR with "incl. VAT".
 * `chinaWallets` is the mode of STRIPE_CHINA_WALLETS on the Chinese page while
 * the pass can be paid with Alipay or WeChat Pay in mainland China, and null
 * everywhere else.
 */
export default function PricingClient({ compact = false, stripePrices, eurEnabled = false, businessSeat = null, chinaWallets = null }) {
  // Annual is the default selection, not just an available option. Which
  // interval is preselected swings the annual mix far more than the size of
  // the discount does, and annual prepay is the cheapest working capital a
  // bootstrapped product has. Monthly stays one click away.
  //
  // That default holds for everyone who arrives without an explicit interval,
  // which is every visitor from search, the nav and every marketing link. Only
  // an in-product paywall handoff (?interval=month) moves it, and only because
  // that visitor has ALREADY been quoted a monthly number: the paywall
  // deliberately preselects monthly so a $5 gesture never quietly becomes a $48
  // one, and this page undoing that decision one click later showed the same
  // person two prices for the same plan minutes apart.
  const air = useAir();
  const [annual, setAnnual] = useState(true);
  // Signed-in visitors see Dashboard in the Nav (resolved in the browser).
  const user = useSignedInUser();
  // The plan an inbound paywall link named, or null for ordinary traffic.
  const [highlightPlan, setHighlightPlan] = useState(null);
  // Stable identity so the reader's effect runs on a URL change and nothing
  // else. Both halves of the intent are applied together because they arrive
  // together: the offer is a plan AT an interval, and honouring half of it
  // would be its own quiet contradiction.
  const applyIntent = useCallback(({ planId, interval }) => {
    setAnnual(interval === 'year');
    setHighlightPlan(planId);
  }, []);
  const t = useTranslations('pricing');
  const locale = useLocale();
  const currency = useDisplayCurrency(eurEnabled);
  // Prices inside sentences follow the cards: the same digits, in EUR, for an
  // EU visitor while the switch is on. Identity for everyone else.
  const money = (text) => (currency === 'eur' ? euroizeAmounts(text, locale) : text);
  // The dated Pro price question joins the FAQ only while the notice above
  // the cards is up, so the two can never disagree about whether it applies.
  const proPriceNotice = useProPriceNoticeVisible();
  // Business per person rewrites the answers that quoted the flat price, by
  // their index in faq.items (before the dated Pro question is prepended).
  const seatAnswers = businessSeat?.pricing.faq ?? null;
  const baseFaqItems = seatAnswers
    ? t.raw('faq.items').map((item, i) => (seatAnswers[String(i)] ? { ...item, a: seatAnswers[String(i)] } : item))
    : t.raw('faq.items');
  const rawFaqItems = proPriceNotice
    ? [proPriceNoticeCopy(locale).faq, ...baseFaqItems]
    : baseFaqItems;
  const faqItems =
    currency === 'eur'
      ? rawFaqItems.map((item) => ({ ...item, a: money(item.a) }))
      : rawFaqItems;

  // Billing funnel. The endpoint ignores anonymous callers, so this records
  // only signed-in users revisiting /pricing, which is the population whose
  // non-conversion is actually diagnostic.
  usePricingView('pricing_page');

  // Black Week 2026, fetched after mount (see useSeasonalOffers).
  const seasonalOffers = useSeasonalOffers();

  const lead = !compact && (
    <p className="pricing-page-lead">
      {money(businessSeat ? businessSeat.pricing.heroLead : t('hero.lead'))}
    </p>
  );
  const headlinePrice = money(annual ? t('hero.titleLine2Yearly') : t('hero.titleLine2'));

  return (
    <div data-fares={air ? '' : undefined} className={compact ? 'pricing-compact' : undefined}>
      <Suspense fallback={null}>
        <UpgradeIntentReader onIntent={applyIntent} />
      </Suspense>
      <Nav user={user} />

      {/* Hero */}
      <section className="pricing-page-hero">
        <div className="container">
          <div className="eye-label">{t('hero.eyebrow')}</div>
          {/* The second line has to name the price the Personal card is
              actually showing. The toggle defaults to annual, so an
              unconditional "$5" headline sat directly above a $4 card. Both
              strings keep the same short declarative shape, and the yearly one
              quotes the annual total (matching the card's "Billed $48/year")
              rather than a per-month figure stripped of its commitment. */}
          <h1 className="pricing-page-h1">
            {t('hero.titleLine1')}<br />
            {air ? <em>{headlinePrice}</em> : headlinePrice}
          </h1>
          {!air && lead}
          <BillingToggle annual={annual} onChange={setAnnual} />
        </div>
      </section>

      {/* Plan cards */}
      <section className="pricing-page-cards">
        <div className="container">
          <ProPriceNotice
            locale={locale}
            where="pricing"
            className="pricing-footnote"
            style={{ margin: '0 0 24px', maxWidth: 720, color: 'var(--fg-2)' }}
          />
          <PlanCards compact={compact} annual={annual} stripePrices={stripePrices} user={user} highlightPlan={highlightPlan} currency={currency} seasonalOffers={seasonalOffers} businessSeat={businessSeat} />
          {compact && stripePrices?.pro?.founder && (
            <aside className="compact-founder">
              <strong>{t('plans.pro.name')}</strong>
              <FounderNote founder={stripePrices.pro.founder} currency={currency} />
            </aside>
          )}
          {air && !compact && <a className="fare-compare" href="#compare">{t('compact.compare')} <span aria-hidden>↓</span></a>}
          {/* Billing shows the offer itself (PersonalPass.jsx), so a new
              account lands there after signup. */}
          {chinaWallets && (
            <p className="pricing-footnote" style={{ marginTop: 24 }}>
              {t.rich(walletsKey('cardsFootnote.chinaWallets', chinaWallets), {
                price: chargesCny(chinaWallets) ? cnyPassPrice(locale) : formatPriceCents(PERSONAL_PASS_3M.priceCents),
                pass: (chunks) => (
                  <a href={user ? '/dashboard/settings#settings-billing' : withReadingLang('/signup?redirect=%2Fdashboard%2Fsettings%23settings-billing', locale)}>
                    {chunks}
                  </a>
                ),
              })}
            </p>
          )}
          <p className="pricing-footnote" style={{ marginTop: 24 }}>
            {t('cardsFootnote.all')}
          </p>
          <OrganizerLinks locale={locale} className="pricing-footnote" />
          {/* A company reading these cards has to find out that Pro is the
              plan for one person running several company mailboxes. The FAQ
              says so too; this is the line people see. */}
          <p className="pricing-footnote" style={{ marginTop: 8 }}>
            {t.rich('cardsFootnote.business', {
              business: (chunks) => <Link href="/for/business">{chunks}</Link>,
            })}
          </p>
          {/* Enterprise is a conversation, not a fifth card: a DPA, invoice
              billing and Microsoft 365 admin help, all by email. */}
          <p className="pricing-footnote" style={{ marginTop: 16 }}>
            <strong>{t('enterprise.title')}</strong>{' '}
            {t.rich('enterprise.body', {
              contact: (chunks) => <a href="mailto:hello@mcpemails.com">{chunks}</a>,
              dpa: (chunks) => <Link href="/dpa">{chunks}</Link>,
            })}
          </p>
          {/* Security reviewers start from the one-page summary (MCPE-14). */}
          <p className="pricing-footnote" style={{ marginTop: 8 }}>
            {t.rich('enterprise.trust', {
              trust: (chunks) => <Link href="/trust">{chunks}</Link>,
            })}
          </p>
        </div>
      </section>

      {/* Comparison table */}
      {compact ? (
        <details id="compare" className="container compact-comparison">
          <summary>{t('compact.compare')}</summary>
          <ComparisonTable currency={currency} businessSeat={businessSeat} />
        </details>
      ) : (
        <section className="section" id="compare" style={{ paddingTop: 80, paddingBottom: 80 }}>
          <div className="container">
            <div className="section-head" style={{ marginBottom: 32 }}>
              <div className="eye-label">{t('comparison.eyebrow')}</div>
              <h2 style={{ fontSize: 36 }}>{t('comparison.title')}</h2>
              {air && lead}
            </div>
            <ComparisonTable currency={currency} businessSeat={businessSeat} />
          </div>
        </section>
      )}

      {/* FAQ */}
      <section className="section" id="faq" style={{ paddingTop: 64, paddingBottom: 80, background: air ? 'var(--air-paper)' : 'var(--bg-page)' }}>
        <div className="container">
          <div className="section-head" style={{ marginBottom: 32 }}>
            <div className="eye-label">{t('faq.eyebrow')}</div>
            <h2 style={{ fontSize: 36 }}>{t('faq.title')}</h2>
          </div>
          <div className="faq-list">
            {faqItems.map(item => (
              <FaqItem key={item.q} q={item.q} a={item.a} />
            ))}
          </div>
        </div>
      </section>

      {/* CTA band */}
      <section className="pricing-cta-band">
        <div className="container">
          <h2 className="pricing-cta-h">{t('ctaBand.title')}</h2>
          <p className="pricing-cta-sub">
            {money(
              businessSeat
                ? businessSeat.pricing.ctaSub
                : stripePrices?.pro?.founder
                ? t('ctaBand.subFounder')
                : t('ctaBand.sub'),
            )}
          </p>
          <div className="pricing-cta-btns">
            <a className="btn btn-primary btn-lg" href={withReadingLang('/signup', locale)}>{t('ctaBand.ctaPrimary')}</a>
            <Link className="btn btn-on-dark btn-lg" href="/docs">{t('ctaBand.ctaSecondary')}</Link>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
