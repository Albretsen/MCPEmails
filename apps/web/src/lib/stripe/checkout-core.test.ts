// ---------------------------------------------------------------------------
// The entitlement guards in front of Stripe Checkout, and the funnel row every
// checkout attempt is supposed to leave behind (section 4, added 2026-09-09).
//
// These pin the 2026-09-07 correction. Until that day `runCheckout` answered a
// 409 `grandfathered_personal` to any {planId:'personal'} from a user holding
// `user_usage_entitlements.unlimited_inboxes`, on the theory that Personal's
// three inboxes were a paid DOWNGRADE from unlimited. The theory was wrong on
// three counts, each of which is asserted below:
//
//   1. The grant lifts `maxInboxes` and nothing else (resolvePlanLimits).
//   2. It survives onto a paid plan, so a buyer keeps unlimited inboxes.
//   3. Personal raises four other limits, so it is a strict UPGRADE for them.
//
// The refusal was therefore turning away every remaining grandfathered account
// at the cheapest paid tier. What it must NOT do is take the comped guard with
// it: a comped grant resolves to Pro with no action ceiling, so for that cohort
// Personal genuinely is less than they already hold for nothing. The tests in
// section 3 exist to stop a future cleanup from deleting both together.
//
// Section 5 pins the second refusal of the same kind, removed on 2026-09-14:
// `already_on_plan`, which refused a monthly subscriber the annual price of the
// plan they were already on. Its header carries the full story, including the
// two things that had to survive it: the real no-op refusal, and the consent
// gate in front of every in-place swap.
//
// Run: node --test --experimental-strip-types --experimental-test-module-mocks \
//        --import ./scripts/register-ts-alias.mjs src/lib/stripe/checkout-core.test.ts
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

// Set before anything under test is imported: plans.ts reads the price ids at
// module load, and the real Stripe client throws on a missing secret key.
process.env.STRIPE_SECRET_KEY ??= 'sk_test_checkout_core_unit';
// Personal is sold on the _V2 variables since the 2026-09-29 repricing; the
// unsuffixed pair holds the retired $5 / $48 prices existing subscribers keep.
process.env.STRIPE_PRICE_PERSONAL_MONTHLY_V2 = 'price_personal_month';
process.env.STRIPE_PRICE_PERSONAL_YEARLY_V2 = 'price_personal_year';
process.env.STRIPE_PRICE_PERSONAL_MONTHLY = 'price_personal_month_500';
process.env.STRIPE_PRICE_PERSONAL_YEARLY = 'price_personal_year_4800';
// Pro is sold on the _V2 variables since the 2026-12-08 price change
// (PRO_PRICE_CHANGE.priceLive); the unsuffixed pair holds the retained
// $15 / $144 prices every earlier Pro subscriber keeps.
process.env.STRIPE_PRICE_SOLO_MONTHLY_V2 = 'price_solo_month_1900';
process.env.STRIPE_PRICE_SOLO_YEARLY_V2 = 'price_solo_year_18240';
process.env.STRIPE_PRICE_SOLO_MONTHLY = 'price_solo_month';
process.env.STRIPE_PRICE_SOLO_YEARLY = 'price_solo_year';
// Every tier needs a price here: the unconfigured-price check runs BEFORE the
// entitlement guards, so a missing env var would mask a guard test with a
// `price_not_configured` that looks like a pass.
// Since 2026-10-19 these two hold the RETIRED $79 / $756 Team prices, read as
// Business legacy ids; Business itself sells on the _BUSINESS_ variables, plus
// the per-mailbox add-on above ten.
process.env.STRIPE_PRICE_PRO_MONTHLY = 'price_pro_month';
process.env.STRIPE_PRICE_PRO_YEARLY = 'price_pro_year';
process.env.STRIPE_PRICE_BUSINESS_MONTHLY = 'price_business_month';
process.env.STRIPE_PRICE_BUSINESS_YEARLY = 'price_business_year';
process.env.STRIPE_PRICE_BUSINESS_MAILBOX_MONTHLY = 'price_addon_month';
process.env.STRIPE_PRICE_BUSINESS_MAILBOX_YEARLY = 'price_addon_year';

const USER_ID = '00000000-0000-0000-0000-0000000000a1';
const WORKSPACE_ID = '00000000-0000-0000-0000-0000000000b1';
const SESSION_URL = 'https://checkout.stripe.com/c/pay/test_session';

type EntitlementRow = {
  kind: string;
  expires_at: string | null;
  unlimited_inboxes?: boolean;
} | null;

type BillingRow = {
  plan: string;
  subscription_status: string | null;
  stripe_subscription_id: string | null;
} | null;

/**
 * A Supabase stub with exactly the surface `runCheckout` touches: one auth
 * call and three `.from()` reads. Hand-rolled to match the house style in
 * check-inbox-limit.test.ts, and deliberately strict about which table it is
 * asked for, so a future read of a table this stub does not model fails loudly
 * instead of silently resolving to null and skipping a guard.
 */
function fakeSupabase(opts: {
  entitlement: EntitlementRow;
  billing?: BillingRow;
  /** false models a lapsed or absent session: `getUser` returns no user. */
  signedIn?: boolean;
  /** false models an authenticated user who owns no workspace (PGRST116). */
  hasWorkspace?: boolean;
  /** The caller's own `user_passes` rows, as RLS would return them. */
  passes?: Array<Record<string, unknown>>;
}) {
  const signedIn = opts.signedIn !== false;
  const hasWorkspace = opts.hasWorkspace !== false;
  return {
    auth: {
      getUser: async () =>
        signedIn
          ? {
              data: { user: { id: USER_ID, email: 'buyer@example.com' } },
              error: null,
            }
          : { data: { user: null }, error: { message: 'Auth session missing!' } },
    },
    from(table: string) {
      const builder: Record<string, unknown> = {};
      const chain = () => builder;
      Object.assign(builder, {
        select: chain,
        eq: chain,
        in: chain,
        is: chain,
        order: chain,
        limit: chain,
        // `user_passes` is the one read awaited as a list rather than through
        // single/maybeSingle (getActivePass in src/lib/billing/pass.ts).
        ...(table === 'user_passes'
          ? { then: (resolve: (value: unknown) => unknown) => resolve({ data: opts.passes ?? [], error: null }) }
          : {}),
        single: async () => {
          assert.equal(table, 'workspaces');
          if (!hasWorkspace) {
            // Exactly what PostgREST answers `.single()` with when the filter
            // matched nothing. Not a thrown error: the client returns it.
            return {
              data: null,
              error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' },
            };
          }
          return {
            data: { id: WORKSPACE_ID, display_name: 'Test Workspace' },
            error: null,
          };
        },
        maybeSingle: async () => {
          if (table === 'user_billing') {
            return { data: opts.billing ?? null, error: null };
          }
          assert.equal(table, 'user_usage_entitlements');
          return { data: opts.entitlement, error: null };
        },
      });
      return builder;
    },
  };
}

/**
 * `runCheckout` reaches its collaborators through module imports rather than
 * arguments, so the seams are the modules themselves. `mock.module` needs the
 * `--experimental-test-module-mocks` flag (see the `test:checkout` script).
 *
 * The @types/node pinned in this repo predates `mock.module`, so it is reached
 * through a narrow local type. Widening the whole file to `any` would give up
 * type checking on the assertions, which are the part worth checking.
 */
const nodeMock = mock as unknown as {
  module(specifier: string, options: { namedExports: Record<string, unknown> }): void;
};

/**
 * Records every funnel write so a test can assert the OUTCOME, not just the
 * return. The target is kept alongside the failure because the two validation
 * refusals are recorded against `unknown` rather than a plan+interval, and a
 * row filed under the wrong target is worse than no row.
 */
const funnelRows: Array<{ target: string; failure: string | undefined }> = [];

/**
 * The `entryPoint` each `checkout_started` row was written with, kept apart
 * from `funnelRows` so the older deepEqual assertions on that list stay as
 * they are. Undefined for every cookie-path row; 'chat_link' for the link.
 */
const funnelEntryPoints: Array<string | undefined> = [];

/**
 * The plan-change rows, kept apart from the checkout rows on purpose.
 *
 * They are a different stage in a different part of the funnel, and the whole
 * point of the 2026-09-14 fix is that a plan change must not land in the
 * checkout bucket. A single combined list would let a regression that puts it
 * back there pass.
 */
const planChangeRows: Array<{
  direction: string;
  target: string;
  outcome: string;
  failure: string | undefined;
}> = [];

/** Price ids the Stripe mock reports a BRL currency option for (Brazil tests). */
const BRL_PRICED = new Set<string>();
const INR_PRICED = new Set<string>();
/** The currency the existing subscription is billed in, as the preview reports it. */
let previewCurrency = 'usd';
/** Price ids the Stripe mock reports a JPY currency option for (Japan tests). */
const JPY_PRICED = new Set<string>();
/** Price ids the Stripe mock reports a EUR currency option for. */
const EUR_PRICED = new Set<string>();

/** The Stripe calls a successful checkout makes, so a test can prove one happened. */
const sessionsCreated: Array<Record<string, unknown>> = [];

/** The subscription id every plan-change fixture below points at. */
const SUBSCRIPTION_ID = 'sub_test_existing';

/**
 * Every `invoices.createPreview` call, so a test can prove the QUOTE prices the
 * same swap the confirmation performs. A preview taken against different
 * parameters would quote one number and charge another.
 */
const previewsRequested: Array<Record<string, unknown>> = [];

/** annual_switch_completed rows (the annual card's own completion). */
const annualSwitchRows: string[] = [];

/** Every pass funnel row, kept apart from the subscription checkout rows. */
const passRows: Array<{ stage: string; failure: string | undefined }> = [];

nodeMock.module('@/lib/analytics/billing-funnel', {
  namedExports: {
    primaryWorkspaceId: async () => WORKSPACE_ID,
    recordAnnualSwitchCompleted: async (workspaceId: string | null, planId: string) => {
      if (!workspaceId) return;
      assert.equal(workspaceId, WORKSPACE_ID);
      annualSwitchRows.push(planId);
    },
    recordPassEvent: async (args: { workspaceId: string | null; stage: string; failure?: string }) => {
      if (!args.workspaceId) return;
      assert.equal(args.workspaceId, WORKSPACE_ID);
      passRows.push({ stage: args.stage, failure: args.failure });
    },
    billingTarget: (planId: string, interval: string) => `${planId}_${interval}`,
    planCategory: (plan: string | null | undefined) =>
      plan === 'personal' || plan === 'solo' || plan === 'pro' ? plan : 'free',
    recordCheckoutStarted: async (
      workspaceId: string | null,
      target: string,
      failure?: string,
      entryPoint?: string,
    ) => {
      // Mirrors the real helper, which no-ops on a null workspace id. Without
      // that, a test could "prove" a row was written for a user who has no
      // workspace to write it against.
      if (!workspaceId) return;
      assert.equal(workspaceId, WORKSPACE_ID, 'a row must land on the buyer\'s own workspace');
      funnelRows.push({ target, failure });
      funnelEntryPoints.push(entryPoint);
    },
    recordPlanChange: async (args: {
      workspaceId: string | null;
      direction: string;
      target: string;
      outcome: string;
      failure?: string;
    }) => {
      if (!args.workspaceId) return;
      assert.equal(args.workspaceId, WORKSPACE_ID);
      planChangeRows.push({
        direction: args.direction,
        target: args.target,
        outcome: args.outcome,
        failure: args.failure,
      });
    },
  },
});

/** Orphan clean-up: whether the customer is new this request, and what was discarded. */
let customerCreatedThisRequest = false;
let sessionCreateThrows = false;
/**
 * Mainland China (china-wallets.ts): the payment methods active on the
 * account, or null for all of them. `refused` is Stripe rejecting a session
 * that lists an inactive one; `dropped` is Stripe quietly leaving it out.
 */
let activeMethods: { methods: string[]; inactive: 'refused' | 'dropped' } | null = null;
const discardedCustomers: Array<[string, string]> = [];

nodeMock.module('@/lib/stripe/customer', {
  namedExports: {
    getOrCreateStripeCustomer: async () => ({ customerId: 'cus_test_grandfathered', created: customerCreatedThisRequest }),
    discardNewStripeCustomer: async (userId: string, customerId: string) => {
      discardedCustomers.push([userId, customerId]);
    },
  },
});

/**
 * How the stubbed Stripe should answer the in-place price swap.
 *
 * `applied` is the ordinary paid upgrade. `pending` is Stripe holding the swap
 * because the invoice was not paid (3DS or a decline), which leaves the
 * customer on the plan they had. `throws` is the 500 path.
 */
let swapBehaviour: 'applied' | 'pending' | 'throws' = 'applied';

/** The subscription the stub says the user is currently on. */
let currentSubscriptionPrice = 'price_personal_month';

/** The per-mailbox add-on item on the current subscription, when it has one. */
let currentAddon: { id: string; price: { id: string }; quantity: number } | null = null;

/** Inboxes across the buyer's owned workspaces, for the Business add-on count. */
let ownedInboxes = 0;

/** Every `subscriptions.update` call, so a test can prove the swap happened. */
const subscriptionsUpdated: Array<Record<string, unknown>> = [];

/**
 * Black Week 2026. What `getActiveSeasonalOffers` answers (empty by default,
 * so every older test runs exactly as before), the customer's subscriptions
 * as `subscriptions.list` reports them (for the one-redemption rule), and the
 * current subscription's metadata and discounts.
 */
let activeOffers: Record<string, unknown> = {};
let customerSubscriptions: Array<{ metadata: Record<string, string> }> = [];
let listThrows = false;
let currentMetadata: Record<string, string> = {};
let currentDiscounts: string[] = [];
/** A booked cancel on the current subscription ("switch to Free"), as unix seconds. */
let currentCancelAt: number | null = null;

nodeMock.module('@/lib/stripe/seasonal-offer-server', {
  namedExports: {
    getActiveSeasonalOffers: async () => activeOffers,
  },
});

/**
 * Every `subscriptions.retrieve` call. The chat link must refuse an existing
 * subscriber before the subscription is even read, which only this can show.
 */
const subscriptionsRetrieved: string[] = [];

nodeMock.module('@/lib/stripe/client', {
  namedExports: {
    stripe: {
      checkout: {
        sessions: {
          create: async (params: Record<string, unknown>) => {
            if (sessionCreateThrows) throw new Error('stripe_session_down');
            const asked = (params.allowed_payment_method_types as string[] | undefined) ?? ['card'];
            const offered = asked.filter((method) => !activeMethods || activeMethods.methods.includes(method));
            if (activeMethods?.inactive === 'refused' && offered.length < asked.length) {
              throw new Error('The payment method type provided is not activated for your account.');
            }
            sessionsCreated.push(params);
            return { url: SESSION_URL, id: 'cs_test_core_session', payment_method_types: offered };
          },
        },
      },
      subscriptions: {
        list: async () => {
          if (listThrows) throw new Error('stripe_list_down');
          return { data: customerSubscriptions };
        },
        retrieve: async (id: string) => (subscriptionsRetrieved.push(id), {
          id,
          customer: 'cus_test_subscriber',
          metadata: currentMetadata,
          discounts: currentDiscounts,
          cancel_at: currentCancelAt,
          cancel_at_period_end: currentCancelAt != null,
          items: {
            data: [
              // The add-on FIRST when present: Stripe does not promise the
              // plan's item leads, and the code must not assume it.
              ...(currentAddon ? [currentAddon] : []),
              {
                id: 'si_test_item',
                price: { id: currentSubscriptionPrice },
                current_period_end: 1_760_000_000,
              },
            ],
          },
        }),
        update: async (id: string, params: Record<string, unknown>) => {
          subscriptionsUpdated.push({ id, ...params });
          if (swapBehaviour === 'throws') throw new Error('card_declined_hard');
          return {
            pending_update: swapBehaviour === 'pending' ? { expires_at: 1 } : null,
            latest_invoice: {
              amount_paid: swapBehaviour === 'pending' ? 0 : 1041,
              currency: 'usd',
              hosted_invoice_url: 'https://invoice.stripe.com/test',
            },
          };
        },
      },
      // Only reached on the unconfirmed pass, to quote the change. A failure
      // here is not a refusal in the real code either, so the stub is allowed
      // to be thin.
      invoices: {
        createPreview: async (params: Record<string, unknown>) => {
          previewsRequested.push(params);
          return {
            currency: previewCurrency,
            amount_due: params.discounts ? 5441 : 1041,
            lines: { data: [{ amount: -459 }] },
            total_discount_amounts: params.discounts ? [{ amount: 2740, discount: 'di_bw' }] : [],
          };
        },
      },
      prices: {
        retrieve: async (id: string) => ({
          unit_amount: id.startsWith('price_addon') ? 300 : 1500,
          product: `prod_of_${id}`,
          // Brazil (brl.ts): a price in BRL_PRICED carries a BRL option.
          ...(BRL_PRICED.has(id) || JPY_PRICED.has(id) || INR_PRICED.has(id) || EUR_PRICED.has(id)
            ? {
                currency: 'usd',
                currency_options: {
                  ...(BRL_PRICED.has(id) ? { brl: { unit_amount: 4900 } } : {}),
                  // Japan (jpy.ts): whole yen, zero-decimal.
                  ...(JPY_PRICED.has(id) ? { jpy: { unit_amount: 1480 } } : {}),
                  // India (inr.ts): paise.
                  ...(INR_PRICED.has(id) ? { inr: { unit_amount: 49900 } } : {}),
                  ...(EUR_PRICED.has(id) ? { eur: { unit_amount: 2900 } } : {}),
                },
              }
            : {}),
        }),
      },
    },
  },
});

let currentSupabase: ReturnType<typeof fakeSupabase>;
nodeMock.module('@/lib/supabase/server', {
  namedExports: { createClient: async () => currentSupabase },
});

// The service-role reads `countOwnedInboxes` makes for a Business change: the
// owner's workspaces, then a head count of their live inboxes.
nodeMock.module('@/lib/supabase/service', {
  namedExports: {
    createServiceRoleClient: () => ({
      from(table: string) {
        const builder: Record<string, unknown> = {};
        const chain = () => builder;
        Object.assign(builder, {
          select: chain,
          eq: chain,
          in: chain,
          // The identity entry point (the chat checkout link) reads user_billing
          // and user_usage_entitlements through the service-role client. Same
          // fixtures as the cookie client, so both paths see the same buyer.
          maybeSingle: () =>
            // The per-person Business switch is off throughout this file;
            // checkout-seats.test.ts covers it on.
            table === 'pricing_switches'
              ? Promise.resolve({ data: { enabled: false }, error: null })
              : (currentSupabase.from(table) as unknown as { maybeSingle: () => Promise<unknown> })
                  .maybeSingle(),
          is: () =>
            Promise.resolve(
              table === 'workspaces'
                ? { data: [{ id: WORKSPACE_ID }], error: null }
                : { count: ownedInboxes, error: null },
            ),
        });
        return builder;
      },
    }),
  },
});

const { runCheckout, runCheckoutForIdentity } = await import('./checkout-core.ts');
const { FREE_ACTION_ALLOWANCE, PLANS, resolvePlanLimits } = await import('./plans.ts');

/** Run one checkout against a freshly stubbed database, and report what it did. */
async function checkout(opts: {
  planId: unknown;
  interval?: unknown;
  entitlement: EntitlementRow;
  billing?: BillingRow;
  signedIn?: boolean;
  hasWorkspace?: boolean;
  /** The second half of the two-call consent gate. Defaults to the quote. */
  confirmChange?: unknown;
  /** The price the existing subscription is on, for the plan-change path. */
  currentPrice?: string;
  swap?: 'applied' | 'pending' | 'throws';
  /** An existing add-on quantity on the subscription (Business only). */
  addonQuantity?: number;
  /** Inboxes the buyer owns across workspaces. */
  inboxes?: number;
  /** The buyer's language, as a caller hands it over. Omitted when undefined. */
  locale?: unknown;
  /** The expired session an abandoned-checkout reminder linked from. */
  recoveredFrom?: unknown;
  /** The buyer's own 3-month pass rows. */
  passes?: Array<Record<string, unknown>>;
  /** The visitor country a route read from x-vercel-ip-country. */
  country?: unknown;
  /** The seasonal offer id the confirmed quote carried. */
  quotedOffer?: unknown;
  /** 'annual_switch' from the annual card. */
  source?: unknown;
}) {
  currentSupabase = fakeSupabase({
    entitlement: opts.entitlement,
    billing: opts.billing,
    signedIn: opts.signedIn,
    hasWorkspace: opts.hasWorkspace,
    passes: opts.passes,
  });
  funnelRows.length = 0;
  funnelEntryPoints.length = 0;
  planChangeRows.length = 0;
  annualSwitchRows.length = 0;
  sessionsCreated.length = 0;
  subscriptionsUpdated.length = 0;
  previewsRequested.length = 0;
  swapBehaviour = opts.swap ?? 'applied';
  currentSubscriptionPrice = opts.currentPrice ?? 'price_personal_month';
  currentAddon =
    opts.addonQuantity != null
      ? { id: 'si_addon', price: { id: 'price_addon_month' }, quantity: opts.addonQuantity }
      : null;
  ownedInboxes = opts.inboxes ?? 0;
  const outcome = await runCheckout({
    planId: opts.planId,
    interval: opts.interval ?? 'month',
    confirmChange: opts.confirmChange,
    ...('locale' in opts ? { locale: opts.locale } : {}),
    ...('recoveredFrom' in opts ? { recoveredFrom: opts.recoveredFrom } : {}),
    ...('country' in opts ? { country: opts.country } : {}),
    ...('quotedOffer' in opts ? { quotedOffer: opts.quotedOffer } : {}),
    ...('source' in opts ? { source: opts.source } : {}),
  });
  return {
    outcome,
    annualSwitchRows: [...annualSwitchRows],
    funnelRows: [...funnelRows],
    // The failure-reason-only view the older tests are written against.
    funnelCalls: funnelRows.map((row) => row.failure),
    planChangeRows: [...planChangeRows],
    sessionsCreated: [...sessionsCreated],
    subscriptionsUpdated: [...subscriptionsUpdated],
    previewsRequested: [...previewsRequested],
  };
}

/**
 * Run something with console.warn / console.error captured.
 *
 * Two checkout exits cannot be funnel rows at all (no workspace to hang one
 * off), so their log line IS the trace. That makes the log an assertable part
 * of the behaviour rather than noise, and capturing it also keeps the test
 * output clean.
 */
async function captureLogs<T>(fn: () => Promise<T>): Promise<{ result: T; logs: string[] }> {
  const logs: string[] = [];
  const originalWarn = console.warn;
  const originalError = console.error;
  const collect = (...args: unknown[]) => {
    logs.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
  };
  console.warn = collect;
  console.error = collect;
  try {
    return { result: await fn(), logs };
  } finally {
    console.warn = originalWarn;
    console.error = originalError;
  }
}

/** The grandfathered cohort: a plain entitlement row carrying the inbox grant. */
const GRANDFATHERED: EntitlementRow = {
  kind: 'standard',
  expires_at: null,
  unlimited_inboxes: true,
};

// ---------------------------------------------------------------------------
// 1. The refusal is gone.
// ---------------------------------------------------------------------------

test('a grandfathered user can start a Personal checkout', async () => {
  // The whole point of the 2026-09-07 change. This returned a 409
  // `grandfathered_personal` for every one of these accounts, which is the
  // cheapest paid tier refusing the only cohort that had already proven it
  // would stay. If this ever returns an error again, revenue is being turned
  // away: read the note above the entitlement lookup in checkout-core.ts
  // before "fixing" this test.
  const { outcome, sessionsCreated } = await checkout({
    planId: 'personal',
    entitlement: GRANDFATHERED,
  });

  assert.equal(outcome.kind, 'checkout');
  assert.equal(outcome.kind === 'checkout' ? outcome.url : null, SESSION_URL);

  // Not merely "did not error": a real Stripe session was opened, at the
  // Personal price, for this user.
  assert.equal(sessionsCreated.length, 1);
  assert.equal(
    (sessionsCreated[0].line_items as Array<{ price: string }>)[0].price,
    'price_personal_month',
  );
});

test('the grandfathered Personal attempt is recorded as a started checkout, not a failure', async () => {
  // The old refusal recorded `subscription_exists`, which is what made the
  // loss invisible: it filed 27 blocked buyers under "already a customer" and
  // no growth surface ever showed a refusal. A success must record no failure
  // reason at all.
  const { funnelCalls } = await checkout({
    planId: 'personal',
    entitlement: GRANDFATHERED,
  });

  assert.deepEqual(funnelCalls, [undefined]);
});

test('a grandfathered user can still buy the tiers above Personal', async () => {
  // These were never refused, and must not become collateral damage of the
  // change. `solo` is sold as "Pro".
  for (const interval of ['month', 'year'] as const) {
    const { outcome } = await checkout({
      planId: 'solo',
      interval,
      entitlement: GRANDFATHERED,
    });
    assert.equal(outcome.kind, 'checkout', `solo/${interval} must remain purchasable`);
  }
});

test('the yearly Personal price is reachable for a grandfathered user too', async () => {
  const { sessionsCreated } = await checkout({
    planId: 'personal',
    interval: 'year',
    entitlement: GRANDFATHERED,
  });

  assert.equal(
    (sessionsCreated[0].line_items as Array<{ price: string }>)[0].price,
    'price_personal_year',
  );
});

// ---------------------------------------------------------------------------
// 2. Why it is safe: the grant follows them onto the plan they bought.
// ---------------------------------------------------------------------------

test('the grant still resolves to unlimited inboxes while on Personal', async () => {
  // This is the load-bearing fact. Nothing clears `unlimited_inboxes` when a
  // subscription activates (the only writes to the column anywhere are the two
  // grandfather migrations, and the Stripe webhook never touches
  // user_usage_entitlements), and `effective_workspace_plan` returns it
  // regardless of plan. So the buyer resolves to Personal's limits with the
  // inbox cap still lifted, and gives up nothing by paying.
  const onPersonal = resolvePlanLimits('personal', { unlimitedInboxes: true });
  assert.equal(onPersonal.maxInboxes, Infinity);

  // If this ever becomes 3, the refusal was right after all and the guard
  // must come back. It is the single assertion that licenses the change.
  assert.notEqual(onPersonal.maxInboxes, PLANS.personal.limits.maxInboxes);
});

test('Personal is a strict upgrade for a grandfathered account on all four other limits', async () => {
  // The grant is inbox-only, so a grandfathered user lives under Free's other
  // limits. Naming each one here means a future edit to either plan that turns
  // Personal into a real downgrade fails loudly rather than quietly recreating
  // the situation the 409 was written for.
  const grandfatheredFree = resolvePlanLimits('free', { unlimitedInboxes: true });
  const grandfatheredPersonal = resolvePlanLimits('personal', { unlimitedInboxes: true });

  // Free's ceiling became the public 150-action allowance on 2026-09-12, so
  // this reads the constant rather than a number that now moves with pricing
  // copy. In practice this cohort is never metered against it: every workspace
  // that existed before that date is exempt for good
  // (workspaces.free_action_cap_exempt). Personal's 25,000 stays a silent
  // abuse ceiling and is never quoted to a customer.
  assert.equal(grandfatheredFree.maxMonthlyToolCalls, FREE_ACTION_ALLOWANCE);
  assert.equal(grandfatheredPersonal.maxMonthlyToolCalls, 100_000);

  assert.equal(grandfatheredFree.maxRequestsPerMinute, 60);
  assert.equal(grandfatheredPersonal.maxRequestsPerMinute, 120);

  assert.equal(grandfatheredFree.billingPortalEnabled, false);
  assert.equal(grandfatheredPersonal.billingPortalEnabled, true);

  assert.equal(grandfatheredFree.supportTier, 'community');
  assert.equal(grandfatheredPersonal.supportTier, 'email');

  // Nothing is surrendered in exchange: the one thing the grant provides is
  // the one thing Personal cannot take back.
  assert.equal(grandfatheredFree.maxInboxes, Infinity);
  assert.equal(grandfatheredPersonal.maxInboxes, Infinity);
});

// ---------------------------------------------------------------------------
// 3. The comped guard is a different case and stays.
// ---------------------------------------------------------------------------

test('the comped guard still refuses Personal', async () => {
  // A comped grant resolves to Pro with an uncapped action ceiling, so for
  // these users Personal really is less than they already hold at no charge.
  // Deleting this alongside the grandfather refusal would start billing people
  // who were given the product.
  const { outcome } = await checkout({
    planId: 'personal',
    entitlement: { kind: 'comped_scale', expires_at: null, unlimited_inboxes: true },
  });

  assert.equal(outcome.kind, 'error');
  if (outcome.kind !== 'error') return;
  assert.equal(outcome.reason, 'comped');
  assert.equal(outcome.status, 409);
  assert.equal(outcome.errorCode, 'subscription_not_self_service');
});

test('the comped guard refuses every tier, not only Personal', async () => {
  for (const planId of ['personal', 'solo', 'pro'] as const) {
    const { outcome, sessionsCreated } = await checkout({
      planId,
      entitlement: { kind: 'comped_scale', expires_at: null },
    });
    assert.equal(outcome.kind, 'error', `${planId} must be refused for a comped account`);
    assert.equal(outcome.kind === 'error' ? outcome.reason : null, 'comped');
    assert.equal(sessionsCreated.length, 0, 'no Stripe session may be opened');
  }
});

test('an EXPIRED comped grant does not refuse anything', async () => {
  // The guard is narrow by design: it protects a live grant, not a lapsed one.
  // A user whose comp has run out is an ordinary buyer.
  const { outcome } = await checkout({
    planId: 'personal',
    entitlement: {
      kind: 'comped_scale',
      expires_at: new Date(Date.now() - 86_400_000).toISOString(),
      unlimited_inboxes: true,
    },
  });

  assert.equal(outcome.kind, 'checkout');
});

test('an account with no entitlement row at all is unaffected', async () => {
  const { outcome } = await checkout({ planId: 'personal', entitlement: null });
  assert.equal(outcome.kind, 'checkout');
});

// ---------------------------------------------------------------------------
// 4. Every exit the funnel can represent leaves exactly one row (D5, 2026-09-09).
//
// Before this, four terminal returns sat ABOVE the recording latch and wrote
// nothing: `unauthenticated`, `invalid_plan`, `invalid_interval` and
// `workspace_not_found`. That made "zero checkout_started rows" permanently
// ambiguous between nobody clicking and everybody being bounced, which cost a
// full day of audit work. Two of the four are now rows. The other two cannot
// be: `product_funnel_events.workspace_id` is NOT NULL and neither case has a
// workspace, so their trace is a log line, and these tests pin that too.
//
// What must NOT change is what the caller sees. Each test below asserts the
// reason, the status and the message alongside the recording, because both
// entry points (the dashboard's JSON POST and the buy button's 303 GET) key
// their behaviour off exactly those.
// ---------------------------------------------------------------------------

test('an invalid plan id is recorded as one validation failure', async () => {
  const { outcome, funnelRows, sessionsCreated } = await checkout({
    planId: 'enterprise',
    entitlement: null,
  });

  // Recorded against `unknown`: `billingTarget` cannot name a plan that is not
  // a plan, and the caller's own string must not reach a bounded column.
  assert.deepEqual(funnelRows, [{ target: 'unknown', failure: 'validation_failed' }]);
  assert.equal(sessionsCreated.length, 0, 'no Stripe session may be opened');

  assert.equal(outcome.kind, 'error');
  if (outcome.kind !== 'error') return;
  assert.equal(outcome.reason, 'invalid_plan');
  assert.equal(outcome.status, 400);
  // The exact legacy string the dashboard has always shown. Spelled out rather
  // than rebuilt from PURCHASABLE_PLAN_IDS, so that adding a tier is a visible
  // decision here instead of a silently rewritten error message.
  assert.equal(
    outcome.message,
    'planId must be one of: "personal", "solo", "pro".',
  );
});

test('an invalid interval is recorded as one validation failure', async () => {
  const { outcome, funnelRows, sessionsCreated } = await checkout({
    planId: 'personal',
    interval: 'week',
    entitlement: null,
  });

  // `unknown` again, not `personal_week` and not `personal_month`: the plan is
  // valid but the interval is not, and filling in the missing half would file
  // the attempt under a price nobody asked for.
  assert.deepEqual(funnelRows, [{ target: 'unknown', failure: 'validation_failed' }]);
  assert.equal(sessionsCreated.length, 0);

  assert.equal(outcome.kind, 'error');
  if (outcome.kind !== 'error') return;
  assert.equal(outcome.reason, 'invalid_interval');
  assert.equal(outcome.status, 400);
  assert.equal(outcome.message, 'interval must be "month" or "year".');
});

test('a successful checkout still records exactly one success row', async () => {
  // The regression this guards: recording the validation failures introduced a
  // second call site for the latch. If the latch ever stops being a latch, the
  // happy path is where it shows up, as two rows for one buyer.
  const { outcome, funnelRows, sessionsCreated } = await checkout({
    planId: 'personal',
    entitlement: null,
  });

  assert.equal(outcome.kind, 'checkout');
  assert.equal(sessionsCreated.length, 1);
  assert.deepEqual(funnelRows, [{ target: 'personal_month', failure: undefined }]);
});

test('an unauthenticated attempt writes no row and says so in the log', async () => {
  // NOT RECORDABLE by construction: no user means no workspace, and
  // workspace_id is NOT NULL. The log is the only trace, so it is asserted.
  const { result, logs } = await captureLogs(() =>
    checkout({ planId: 'personal', entitlement: null, signedIn: false }),
  );

  assert.deepEqual(result.funnelRows, []);
  assert.equal(result.sessionsCreated.length, 0);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /^\[checkout\] unauthenticated attempt/);
  // No user id, no email: there is no session to identify, and this log must
  // not become the one place a person is named.
  assert.doesNotMatch(logs[0], /buyer@example\.com/);

  // The 401 the POST route turns into `{ error: 'Unauthorized' }` and the GET
  // route turns into a 303 to /login, unchanged.
  assert.equal(result.outcome.kind, 'error');
  if (result.outcome.kind !== 'error') return;
  assert.equal(result.outcome.reason, 'unauthenticated');
  assert.equal(result.outcome.status, 401);
  assert.equal(result.outcome.message, 'Unauthorized');
});

test('a buyer with no workspace writes no row and says so in the log', async () => {
  // Authenticated, but owns nothing to hang a funnel row off. Inventing a
  // workspace id here would put fabricated attempts in the column every funnel
  // number is grouped by, so this one stays a log line too.
  const { result, logs } = await captureLogs(() =>
    checkout({ planId: 'personal', entitlement: null, hasWorkspace: false }),
  );

  assert.deepEqual(result.funnelRows, []);
  assert.equal(result.sessionsCreated.length, 0);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /^\[checkout\] workspace not found/);
  // The shape of the failure has to be in there: PGRST116 is "this user owns
  // no workspace", anything else is the database in trouble.
  assert.match(logs[0], /PGRST116/);
  assert.doesNotMatch(logs[0], new RegExp(USER_ID));

  assert.equal(result.outcome.kind, 'error');
  if (result.outcome.kind !== 'error') return;
  assert.equal(result.outcome.reason, 'workspace_not_found');
  assert.equal(result.outcome.status, 404);
  assert.equal(result.outcome.message, 'Workspace not found.');
});

test('validation still outranks a missing workspace', async () => {
  // The workspace read now happens BEFORE validation, so that a validation
  // failure has an id to record against. Its RESULT is still acted on after,
  // which is what keeps this case answering exactly what it always did: a bad
  // plan id from a user with no workspace is a 400, not a 404.
  const { result, logs } = await captureLogs(() =>
    checkout({ planId: 'enterprise', entitlement: null, hasWorkspace: false }),
  );

  assert.equal(result.outcome.kind, 'error');
  if (result.outcome.kind !== 'error') return;
  assert.equal(result.outcome.reason, 'invalid_plan');
  assert.equal(result.outcome.status, 400);

  // Nothing to record it against, so nothing is recorded: `recordCheckoutStarted`
  // no-ops on a null workspace id rather than writing a row that cannot exist.
  assert.deepEqual(result.funnelRows, []);
  assert.deepEqual(logs, [], 'a validation refusal is a row, not a log line');
});

// ---------------------------------------------------------------------------
// 5. The in-place plan change (added 2026-09-14).
//
// An existing subscriber who changes plan never sees a Stripe Checkout page:
// the price is swapped on the live subscription and the proration is invoiced
// on the spot. Until today this path recorded
//
//     checkout_started / failure / subscription_exists
//
// one line above the call that performs the swap, so the funnel's only trace of
// a paid upgrade said the checkout had failed. It happened to a real customer
// on 2026-09-14: workspace dbed58c7 bought Personal at 10:21, hit the
// three-inbox ceiling at 10:46 connecting a fourth mailbox, upgraded to Pro
// (`solo`), and Stripe collected the money at 10:46:33Z. Expansion revenue was
// invisible and the board's only real "checkout failure" was a sale.
//
// These tests pin BOTH halves: no checkout row of any outcome, and a
// plan-change row in the right direction at every exit.
// ---------------------------------------------------------------------------

/** A live Personal subscriber, which is what the 2026-09-14 customer was. */
const PERSONAL_SUBSCRIBER: BillingRow = {
  plan: 'personal',
  subscription_status: 'active',
  stripe_subscription_id: 'sub_test_personal',
};

test('the confirmed upgrade records an upgrade, not a failed checkout', async () => {
  const { outcome, funnelRows, planChangeRows, subscriptionsUpdated } = await checkout({
    planId: 'solo',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    confirmChange: true,
  });

  // The swap really happened, at the Pro price, on the existing subscription.
  assert.equal(outcome.kind, 'changed');
  assert.equal(subscriptionsUpdated.length, 1);
  assert.deepEqual(subscriptionsUpdated[0].items, [
    { id: 'si_test_item', price: 'price_solo_month_1900' },
  ]);

  // THE REGRESSION GUARD. Not "no failure row" but no checkout row at all: a
  // success row would be just as wrong, because the view reads a started
  // checkout with no completion as an abandonment on Stripe's page, and this
  // customer never saw one.
  assert.deepEqual(funnelRows, []);

  assert.deepEqual(planChangeRows, [
    { direction: 'upgrade', target: 'solo_month', outcome: 'success', failure: undefined },
  ]);
});

test('a downgrade is recorded as a downgrade, so it cannot read as a sale', async () => {
  // The reason the direction is decided in the application rather than left for
  // a report to guess: `category` names the plan the change landed ON, and
  // `solo_month` on its own looks exactly like a Pro purchase.
  const { outcome, funnelRows, planChangeRows } = await checkout({
    planId: 'personal',
    entitlement: null,
    billing: { plan: 'solo', subscription_status: 'active', stripe_subscription_id: 'sub_x' },
    currentPrice: 'price_solo_month',
    confirmChange: true,
  });

  assert.equal(outcome.kind, 'changed');
  assert.deepEqual(funnelRows, []);
  assert.deepEqual(planChangeRows, [
    { direction: 'downgrade', target: 'personal_month', outcome: 'success', failure: undefined },
  ]);
});

test('a cheaper tier bought for a year is still a downgrade', async () => {
  // Team monthly to Pro annual. The two halves point in opposite directions:
  // by tier this is a step down, by interval a step up. Tier wins, which is
  // what `planCommitmentRank` encodes by doubling the tier index so an interval
  // can never reach across a tier boundary.
  const { planChangeRows } = await checkout({
    planId: 'solo',
    interval: 'year',
    entitlement: null,
    billing: { plan: 'pro', subscription_status: 'active', stripe_subscription_id: 'sub_x' },
    currentPrice: 'price_pro_month',
    confirmChange: true,
  });

  assert.deepEqual(planChangeRows, [
    { direction: 'downgrade', target: 'solo_year', outcome: 'success', failure: undefined },
  ]);
});

test('the quote itself records nothing at all', async () => {
  // The first half of the consent gate. Asking what a change costs is not an
  // attempt to make one, and a row here would count every person who opened the
  // dialog and closed it as an upgrade in progress.
  const { outcome, funnelRows, planChangeRows, subscriptionsUpdated } = await checkout({
    planId: 'solo',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
  });

  assert.equal(outcome.kind, 'confirmation_required');
  assert.equal(subscriptionsUpdated.length, 0, 'nothing may be swapped without a confirmation');
  assert.deepEqual(funnelRows, []);
  assert.deepEqual(planChangeRows, []);
});

test('a change Stripe holds unpaid is started, never a completed upgrade', async () => {
  // `pending_if_incomplete`: the swap is accepted but the subscription stays on
  // the price it has until the invoice is paid. Recording this as a success
  // would book expansion revenue that has not arrived.
  const { outcome, planChangeRows } = await checkout({
    planId: 'solo',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    confirmChange: true,
    swap: 'pending',
  });

  assert.equal(outcome.kind, 'payment_required');
  assert.deepEqual(planChangeRows, [
    { direction: 'upgrade', target: 'solo_month', outcome: 'started', failure: undefined },
  ]);
});

test('a plan change that throws is recorded, where before it vanished', async () => {
  // The single `checkout_started` write used to sit INSIDE the try, below the
  // throw, so a subscriber who confirmed an amount and got a 500 left no row of
  // any stage. That is the most expensive failure on this path.
  const { result } = await captureLogs(() =>
    checkout({
      planId: 'solo',
      entitlement: null,
      billing: PERSONAL_SUBSCRIBER,
      confirmChange: true,
      swap: 'throws',
    }),
  );

  assert.equal(result.outcome.kind, 'error');
  if (result.outcome.kind !== 'error') return;
  assert.equal(result.outcome.reason, 'plan_change_failed');
  assert.deepEqual(result.funnelRows, []);
  assert.deepEqual(result.planChangeRows, [
    { direction: 'upgrade', target: 'solo_month', outcome: 'failure', failure: 'stripe_error' },
  ]);
});

test('asking for the price you already hold is no longer a checkout failure', async () => {
  // Nothing was attempted and nothing was refused, so this belongs in neither
  // bucket: the growth board captions its failure count "our bug, not a change
  // of mind", and a no-op click is neither.
  //
  // The refusal it asserts moved on the same day. This case used to answer
  // `already_on_plan`, decided from `user_billing.plan` before anything looked
  // at the interval, which also refused every monthly-to-annual switch (see
  // section 6). The no-op is now decided where it always should have been, on
  // the price the live subscription is actually on, and this request is one:
  // Personal monthly, asking for Personal monthly.
  const { outcome, funnelRows, planChangeRows } = await checkout({
    planId: 'personal',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    currentPrice: 'price_personal_month',
    confirmChange: true,
  });

  assert.equal(outcome.kind, 'error');
  if (outcome.kind !== 'error') return;
  assert.equal(outcome.reason, 'already_on_plan_interval');
  assert.equal(outcome.status, 409);
  assert.deepEqual(funnelRows, []);
  assert.deepEqual(planChangeRows, []);
});

test('a buyer we turn away IS still a checkout failure', async () => {
  // The other side of the same line, and the reason the failure bucket is not
  // simply emptied: a comped account clicking buy is somebody who wanted to pay
  // us and could not, which is exactly what that bucket is for.
  const { funnelRows } = await checkout({
    planId: 'solo',
    entitlement: { kind: 'comped_scale', expires_at: null },
  });

  assert.deepEqual(funnelRows, [{ target: 'solo_month', failure: 'subscription_exists' }]);
});

// ---------------------------------------------------------------------------
// 6. The interval switch (2026-09-14, the second change of that day).
//
// `runCheckout` answered a 409 `already_on_plan` to any request naming the plan
// the subscriber already held, decided from `user_billing.plan` alone and taken
// BEFORE anything looked at the interval. `user_billing` records the tier, not
// the price, so that check could not tell "already paying for exactly this"
// from "paying monthly, asking for annual", and refused both. Annual is sold at
// the paywall and on the pricing page; every existing customer who clicked it
// was told they were already on the plan and nothing happened.
//
// The genuine no-op is a PRICE comparison against the live subscription, and it
// is still made (`already_on_plan_interval`, section 5). These tests pin the
// difference between the two, and pin that the consent gate did not come off
// with the refusal: an interval switch charges a card with no hosted Stripe
// page in front of it, so it must quote first, exactly like a tier change.
// ---------------------------------------------------------------------------

test('a Personal monthly subscriber asking for annual is QUOTED, not refused', async () => {
  // The whole point of the change. This was a 409 with the message "You are
  // already on the Personal plan."
  const { outcome, subscriptionsUpdated } = await checkout({
    planId: 'personal',
    interval: 'year',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    currentPrice: 'price_personal_month',
  });

  assert.equal(outcome.kind, 'confirmation_required');
  if (outcome.kind !== 'confirmation_required') return;
  assert.equal(outcome.planId, 'personal');
  assert.equal(outcome.interval, 'year');

  // Quoted from Stripe's own preview, so the dialog can state a real number.
  assert.equal(outcome.preview?.amountDueNowCents, 1041);
  assert.equal(outcome.preview?.creditCents, 459);
  assert.equal(outcome.preview?.recurringCents, 1500);

  // And nothing was charged on the way to the quote.
  assert.deepEqual(subscriptionsUpdated, [], 'a quote must not touch the subscription');
});

test('annual to monthly is reachable too', async () => {
  // The refusal was symmetric, so the fix has to be. A customer who took annual
  // and wants to go back must not be trapped on it.
  const { outcome } = await checkout({
    planId: 'personal',
    interval: 'month',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    currentPrice: 'price_personal_year',
  });

  assert.equal(outcome.kind, 'confirmation_required');
  assert.equal(
    outcome.kind === 'confirmation_required' ? outcome.interval : null,
    'month',
  );
});

test('the confirmed interval switch swaps to the annual price', async () => {
  const { outcome, subscriptionsUpdated } = await checkout({
    planId: 'personal',
    interval: 'year',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    currentPrice: 'price_personal_month',
    confirmChange: true,
  });

  assert.equal(outcome.kind, 'changed');
  assert.equal(outcome.kind === 'changed' ? outcome.interval : null, 'year');

  assert.equal(subscriptionsUpdated.length, 1);
  assert.deepEqual(subscriptionsUpdated[0].items, [
    { id: 'si_test_item', price: 'price_personal_year' },
  ]);
  // Charged now, and held rather than applied if the card needs 3DS. Both are
  // what keep an unpaid switch from granting anything.
  assert.equal(subscriptionsUpdated[0].proration_behavior, 'always_invoice');
  assert.equal(subscriptionsUpdated[0].payment_behavior, 'pending_if_incomplete');
});

test('an interval move is recorded with a direction, not as a checkout', async () => {
  // The two halves of the same day meeting. `planCommitmentRank` orders tier
  // first and interval second, which is the only reason a same-tier move HAS a
  // direction at all: monthly to annual is expansion (a year committed up
  // front), annual to monthly is contraction. Neither is a checkout, so neither
  // may leave a checkout row.
  const up = await checkout({
    planId: 'personal',
    interval: 'year',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    currentPrice: 'price_personal_month',
    confirmChange: true,
  });
  assert.deepEqual(up.planChangeRows, [
    { direction: 'upgrade', target: 'personal_year', outcome: 'success', failure: undefined },
  ]);
  assert.deepEqual(up.funnelRows, []);

  const down = await checkout({
    planId: 'personal',
    interval: 'month',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    currentPrice: 'price_personal_year',
    confirmChange: true,
  });
  assert.deepEqual(down.planChangeRows, [
    { direction: 'downgrade', target: 'personal_month', outcome: 'success', failure: undefined },
  ]);
  assert.deepEqual(down.funnelRows, []);
});

test('the annual card labels its completed switch, and only a confirmed monthly-to-annual one', async () => {
  const base = {
    planId: 'personal',
    interval: 'year',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    currentPrice: 'price_personal_month',
  } as const;
  assert.deepEqual((await checkout({ ...base, confirmChange: true, source: 'annual_switch' })).annualSwitchRows, ['personal']);
  // The quote alone, another source, or annual to monthly: no row.
  assert.deepEqual((await checkout({ ...base, source: 'annual_switch' })).annualSwitchRows, []);
  assert.deepEqual((await checkout({ ...base, confirmChange: true })).annualSwitchRows, []);
  assert.deepEqual(
    (await checkout({ ...base, interval: 'month', currentPrice: 'price_personal_year', confirmChange: true, source: 'annual_switch' })).annualSwitchRows,
    [],
  );
  // Held for 3DS: Stripe has not collected it, so not completed.
  assert.deepEqual(
    (await checkout({ ...base, confirmChange: true, source: 'annual_switch', swap: 'pending' })).annualSwitchRows,
    [],
  );
});

test('the quote prices the same swap the confirmation performs', async () => {
  // A preview taken against different parameters would quote one number and
  // charge another. The two calls must agree on item, price and proration.
  const quote = await checkout({
    planId: 'personal',
    interval: 'year',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    currentPrice: 'price_personal_month',
  });
  const confirmed = await checkout({
    planId: 'personal',
    interval: 'year',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    currentPrice: 'price_personal_month',
    confirmChange: true,
  });

  const previewed = quote.previewsRequested[0].subscription_details as {
    items: Array<{ id: string; price: string }>;
    proration_behavior: string;
  };
  assert.deepEqual(previewed.items, confirmed.subscriptionsUpdated[0].items);
  assert.equal(
    previewed.proration_behavior,
    confirmed.subscriptionsUpdated[0].proration_behavior,
  );
});

test('the consent gate still stands in front of an interval switch', async () => {
  // The refusal that came off was the only thing between a GET and a re-priced
  // subscription for this case. If `confirmChange` ever stops being required
  // here, one link unfurl or one back button re-prices a live subscription.
  for (const confirmChange of [undefined, false, 'true', 1, {}]) {
    const { outcome, subscriptionsUpdated, funnelRows, planChangeRows } = await checkout({
      planId: 'personal',
      interval: 'year',
      entitlement: null,
      billing: PERSONAL_SUBSCRIBER,
      currentPrice: 'price_personal_month',
      confirmChange,
    });

    assert.equal(
      outcome.kind,
      'confirmation_required',
      `confirmChange=${JSON.stringify(confirmChange)} must only quote`,
    );
    assert.deepEqual(subscriptionsUpdated, [], 'no card may be charged without a confirmation');
    // Asking the price is not an attempt, and not a change either.
    assert.deepEqual(funnelRows, []);
    assert.deepEqual(planChangeRows, []);
  }
});

test('a tier change is unaffected by the removal', async () => {
  // `solo` is sold as "Pro". This path was always reachable and must stay
  // exactly as it was, quote first and all.
  const { outcome } = await checkout({
    planId: 'solo',
    interval: 'month',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    currentPrice: 'price_personal_month',
  });

  assert.equal(outcome.kind, 'confirmation_required');
  assert.equal(outcome.kind === 'confirmation_required' ? outcome.planId : null, 'solo');
});

test('an interval switch never opens a second subscription', async () => {
  // The reason this branch exists at all: a Stripe Checkout session here would
  // leave the customer paying for two subscriptions at once.
  for (const confirmChange of [false, true]) {
    const { sessionsCreated } = await checkout({
      planId: 'personal',
      interval: 'year',
      entitlement: null,
      billing: PERSONAL_SUBSCRIBER,
      currentPrice: 'price_personal_month',
      confirmChange,
    });
    assert.equal(sessionsCreated.length, 0);
  }
});

test('a manually seeded plan is still not self-service', async () => {
  // Entitled with no subscription id: comped or hand-seeded. There is no
  // subscription to read an interval off, so this stays a refusal. It answers
  // `plan_not_self_service` where it used to answer `already_on_plan`, which is
  // the honest answer: the plan is not ours to re-price from a button. It is
  // also a buyer we turned away, so unlike the no-op it IS a checkout failure.
  const { outcome, subscriptionsUpdated, funnelRows } = await checkout({
    planId: 'personal',
    interval: 'year',
    entitlement: null,
    billing: { plan: 'personal', subscription_status: 'active', stripe_subscription_id: null },
  });

  assert.equal(outcome.kind, 'error');
  if (outcome.kind !== 'error') return;
  assert.equal(outcome.reason, 'plan_not_self_service');
  assert.equal(outcome.status, 409);
  assert.equal(outcome.errorCode, 'subscription_not_self_service');
  assert.deepEqual(subscriptionsUpdated, []);
  assert.deepEqual(funnelRows, [
    { target: 'personal_year', failure: 'subscription_exists' },
  ]);
});

test('a comped account cannot reach the swap by asking for another interval', async () => {
  // The comped guard runs above all of this and must keep running: these users
  // hold more than any plan they could be sold.
  const { outcome, subscriptionsUpdated, sessionsCreated } = await checkout({
    planId: 'personal',
    interval: 'year',
    entitlement: { kind: 'comped_scale', expires_at: null },
    billing: PERSONAL_SUBSCRIBER,
    currentPrice: 'price_personal_month',
    confirmChange: true,
  });

  assert.equal(outcome.kind === 'error' ? outcome.reason : null, 'comped');
  assert.deepEqual(subscriptionsUpdated, []);
  assert.equal(sessionsCreated.length, 0);
});

test('a lapsed subscription still buys through Stripe Checkout, not the swap', async () => {
  // `canceled` is not an entitled status, so this user has no live subscription
  // to re-price and must get a hosted page. Falling into the swap here would
  // try to update a subscription that is gone.
  const { outcome, sessionsCreated, subscriptionsUpdated } = await checkout({
    planId: 'personal',
    interval: 'year',
    entitlement: null,
    billing: {
      plan: 'personal',
      subscription_status: 'canceled',
      stripe_subscription_id: SUBSCRIPTION_ID,
    },
  });

  assert.equal(outcome.kind, 'checkout');
  assert.equal(sessionsCreated.length, 1);
  assert.equal(
    (sessionsCreated[0].line_items as Array<{ price: string }>)[0].price,
    'price_personal_year',
  );
  assert.deepEqual(subscriptionsUpdated, []);
});

// ---------------------------------------------------------------------------
// 7. Grandfathered prices are kept (2026-09-29, Personal $5 -> $9).
//
// Every Personal subscriber before the repricing bills on the retired $5 / $48
// prices. The no-op used to be a pure price-id comparison, so one of them
// asking for "Personal monthly" (a stale tab, a ?upgrade= link, the paywall)
// did not match the new $9 id and was QUOTED a same-plan move onto the higher
// price. That is a re-price nobody asked for; it is refused as the no-op it
// is. Moving to another interval or tier still reaches the quote, at the
// current price, behind the same consent gate.
// ---------------------------------------------------------------------------

test('a $5 Personal subscriber asking for Personal monthly is not re-priced to $9', async () => {
  const { outcome, subscriptionsUpdated, previewsRequested, planChangeRows } = await checkout({
    planId: 'personal',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    currentPrice: 'price_personal_month_500',
    confirmChange: true,
  });

  assert.equal(outcome.kind, 'error');
  if (outcome.kind !== 'error') return;
  assert.equal(outcome.reason, 'already_on_plan_interval');
  assert.equal(outcome.status, 409);
  assert.deepEqual(subscriptionsUpdated, [], 'a grandfathered price must never be swapped');
  assert.deepEqual(previewsRequested, []);
  assert.deepEqual(planChangeRows, []);
});

test('a $48 Personal annual subscriber asking for Personal annual is not re-priced either', async () => {
  const { outcome, subscriptionsUpdated } = await checkout({
    planId: 'personal',
    interval: 'year',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    currentPrice: 'price_personal_year_4800',
    confirmChange: true,
  });

  assert.equal(outcome.kind, 'error');
  assert.equal(outcome.kind === 'error' ? outcome.reason : null, 'already_on_plan_interval');
  assert.deepEqual(subscriptionsUpdated, []);
});

test('a $5 Personal subscriber can still move to annual, quoted at the current price', async () => {
  const { outcome, previewsRequested } = await checkout({
    planId: 'personal',
    interval: 'year',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    currentPrice: 'price_personal_month_500',
  });

  assert.equal(outcome.kind, 'confirmation_required');
  assert.equal(previewsRequested.length, 1);
  assert.match(JSON.stringify(previewsRequested[0]), /price_personal_year"/);
});

test('a $5 Personal subscriber upgrading to Pro is an upgrade, not a no-op', async () => {
  const { outcome } = await checkout({
    planId: 'solo',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    currentPrice: 'price_personal_month_500',
  });

  assert.equal(outcome.kind, 'confirmation_required');
});


// ---------------------------------------------------------------------------
// Business, billed per mailbox above ten (2026-10-19).
// ---------------------------------------------------------------------------

const ACTIVE_PRO: BillingRow = {
  plan: 'solo',
  subscription_status: 'active',
  stripe_subscription_id: SUBSCRIPTION_ID,
};

test('a first Business checkout bills the mailboxes past ten on the hosted page', async () => {
  const { outcome, sessionsCreated } = await checkout({ planId: 'pro', entitlement: null, inboxes: 15 });
  assert.equal(outcome.kind, 'checkout');
  assert.deepEqual(sessionsCreated[0].line_items, [
    { price: 'price_business_month', quantity: 1 },
    { price: 'price_addon_month', quantity: 5 },
  ]);
});

test('a first Business checkout at ten or fewer mailboxes has no add-on line', async () => {
  const { sessionsCreated } = await checkout({ planId: 'pro', interval: 'year', entitlement: null, inboxes: 10 });
  assert.deepEqual(sessionsCreated[0].line_items, [{ price: 'price_business_year', quantity: 1 }]);
});

test('a Business checkout refuses when the per-mailbox price is not configured', async () => {
  const saved = process.env.STRIPE_PRICE_BUSINESS_MAILBOX_MONTHLY;
  delete process.env.STRIPE_PRICE_BUSINESS_MAILBOX_MONTHLY;
  try {
    const { outcome, sessionsCreated, funnelCalls } = await checkout({ planId: 'pro', entitlement: null, inboxes: 3 });
    assert.equal(outcome.kind, 'error');
    assert.equal(outcome.kind === 'error' ? outcome.reason : null, 'price_not_configured');
    assert.equal(sessionsCreated.length, 0);
    assert.deepEqual(funnelCalls, ['price_not_configured']);
  } finally {
    process.env.STRIPE_PRICE_BUSINESS_MAILBOX_MONTHLY = saved;
  }
});

test('Pro to Business quotes the add-on, and the confirmation sends exactly what was quoted', async () => {
  const quote = await checkout({
    planId: 'pro',
    entitlement: null,
    billing: ACTIVE_PRO,
    currentPrice: 'price_solo_month',
    inboxes: 14,
  });
  assert.equal(quote.outcome.kind, 'confirmation_required');
  assert.equal(quote.subscriptionsUpdated.length, 0, 'the quote must change nothing');
  const expectedItems = [
    { id: 'si_test_item', price: 'price_business_month' },
    { price: 'price_addon_month', quantity: 4 },
  ];
  const details = quote.previewsRequested[0].subscription_details as { items: unknown };
  assert.deepEqual(details.items, expectedItems);
  if (quote.outcome.kind === 'confirmation_required') {
    // Base (stub 1500) plus four mailboxes at 300.
    assert.equal(quote.outcome.preview?.recurringCents, 1500 + 4 * 300);
    assert.equal(quote.outcome.preview?.extraMailboxes, 4);
  }

  const confirmed = await checkout({
    planId: 'pro',
    entitlement: null,
    billing: ACTIVE_PRO,
    currentPrice: 'price_solo_month',
    inboxes: 14,
    confirmChange: true,
  });
  assert.equal(confirmed.outcome.kind, 'changed');
  assert.deepEqual(confirmed.subscriptionsUpdated[0].items, expectedItems);
});

test('Business to Pro removes the add-on and swaps the PLAN item, not the add-on', async () => {
  const confirmed = await checkout({
    planId: 'solo',
    entitlement: null,
    billing: { plan: 'pro', subscription_status: 'active', stripe_subscription_id: SUBSCRIPTION_ID },
    currentPrice: 'price_business_month',
    addonQuantity: 3,
    inboxes: 13,
    confirmChange: true,
  });
  assert.equal(confirmed.outcome.kind, 'changed');
  assert.deepEqual(confirmed.subscriptionsUpdated[0].items, [
    { id: 'si_test_item', price: 'price_solo_month_1900' },
    { id: 'si_addon', deleted: true },
  ]);
});

test('Business monthly to annual re-prices the add-on to its yearly price', async () => {
  const confirmed = await checkout({
    planId: 'pro',
    interval: 'year',
    entitlement: null,
    billing: { plan: 'pro', subscription_status: 'active', stripe_subscription_id: SUBSCRIPTION_ID },
    currentPrice: 'price_business_month',
    addonQuantity: 2,
    inboxes: 12,
    confirmChange: true,
  });
  assert.equal(confirmed.outcome.kind, 'changed');
  assert.deepEqual(confirmed.subscriptionsUpdated[0].items, [
    { id: 'si_test_item', price: 'price_business_year' },
    { id: 'si_addon', price: 'price_addon_year', quantity: 2 },
  ]);
});

test('a Business subscriber asking for Business at the same interval is a no-op, add-on or not', async () => {
  const { outcome, subscriptionsUpdated } = await checkout({
    planId: 'pro',
    entitlement: null,
    billing: { plan: 'pro', subscription_status: 'active', stripe_subscription_id: SUBSCRIPTION_ID },
    currentPrice: 'price_business_month',
    addonQuantity: 2,
    inboxes: 12,
    confirmChange: true,
  });
  assert.equal(outcome.kind, 'error');
  assert.equal(outcome.kind === 'error' ? outcome.reason : null, 'already_on_plan_interval');
  assert.equal(subscriptionsUpdated.length, 0);
});

// ---------------------------------------------------------------------------
// Adaptive Pricing: local-currency checkout, prices still in USD.
// ---------------------------------------------------------------------------

const { adaptivePricingEnabled, adaptivePricingParam } = await import('./adaptive-pricing.ts');

test('every new checkout session asks Stripe for Adaptive Pricing by default', async () => {
  const previous = process.env.STRIPE_ADAPTIVE_PRICING;
  delete process.env.STRIPE_ADAPTIVE_PRICING;
  try {
    const { outcome, sessionsCreated } = await checkout({ planId: 'personal', entitlement: null });
    assert.equal(outcome.kind, 'checkout');
    assert.equal(sessionsCreated.length, 1);
    assert.deepEqual(sessionsCreated[0].adaptive_pricing, { enabled: true });
    // Converting the amount must not change the presentation language or the
    // subscription mode; both are pinned for their own reasons.
    assert.equal(sessionsCreated[0].locale, 'en');
    assert.equal(sessionsCreated[0].mode, 'subscription');
  } finally {
    if (previous === undefined) delete process.env.STRIPE_ADAPTIVE_PRICING;
    else process.env.STRIPE_ADAPTIVE_PRICING = previous;
  }
});

test('STRIPE_ADAPTIVE_PRICING=false sends an explicit opt-out, not the dashboard default', async () => {
  const previous = process.env.STRIPE_ADAPTIVE_PRICING;
  process.env.STRIPE_ADAPTIVE_PRICING = 'false';
  try {
    const { sessionsCreated } = await checkout({ planId: 'solo', entitlement: null });
    assert.equal(sessionsCreated.length, 1);
    assert.deepEqual(sessionsCreated[0].adaptive_pricing, { enabled: false });
  } finally {
    if (previous === undefined) delete process.env.STRIPE_ADAPTIVE_PRICING;
    else process.env.STRIPE_ADAPTIVE_PRICING = previous;
  }
});

test('the Adaptive Pricing flag defaults on and only explicit off-values disable it', () => {
  assert.equal(adaptivePricingEnabled({}), true);
  assert.equal(adaptivePricingEnabled({ STRIPE_ADAPTIVE_PRICING: 'true' }), true);
  assert.equal(adaptivePricingEnabled({ STRIPE_ADAPTIVE_PRICING: '' }), true);
  assert.equal(adaptivePricingEnabled({ STRIPE_ADAPTIVE_PRICING: 'yes' }), true);
  for (const off of ['false', 'FALSE', ' off ', '0', 'no']) {
    assert.equal(adaptivePricingEnabled({ STRIPE_ADAPTIVE_PRICING: off }), false, off);
  }
  assert.deepEqual(adaptivePricingParam({}), { enabled: true });
  assert.deepEqual(adaptivePricingParam({ STRIPE_ADAPTIVE_PRICING: 'off' }), { enabled: false });
});

// ---------------------------------------------------------------------------
// Checkout language: a buyer gets Stripe's page in the language of the page
// they came from when that language has a deck (de, fr, es, pt, ja, it, ko, nb, zh), and
// the English page otherwise.
//
// German is the one the law shaped: in subscription mode the button label
// follows `locale` and nothing else, and only under 'de' does Stripe write
// "Zahlungspflichtig abonnieren", the wording §312j BGB asks for. In every
// language the custom_text beside the button must be in that same language,
// or the page reads in two languages exactly where the buyer commits to pay.
// ---------------------------------------------------------------------------

const { checkoutLocale } = await import('./checkout-core.ts');
const { CHECKOUT_LOCALES } = await import('./checkout-locale.ts');

type SubmitText = { submit: { message: string }; after_submit: { message: string } };

/**
 * What each non-English deck must contain, in its own words: the opening
 * words of the payment obligation, the reassurance line the pricing page in
 * that locale shows (checkout-reassurance.mjs), the withdrawal link label,
 * and the opening of the pass deck.
 */
const LOCALE_DECKS = {
  de: {
    stripe: 'de',
    obligation: /^Mit dem Abonnieren verpflichten Sie sich/,
    reassurance: 'Heute abgebucht. Jederzeit kündbar. 14 Tage volle Erstattung.',
    withdrawal: 'Widerrufsrecht',
    pass: /^Einmalige Zahlung\. Personal bis zum \d{1,2}\. [A-Z][a-zä]+ \d{4}\./,
    afterSubmit: /mcpemails\.com/,
  },
  fr: {
    stripe: 'fr',
    obligation: /^En vous abonnant, vous vous engagez à payer le prix affiché/,
    reassurance: "Débité aujourd'hui. Résiliable à tout moment. Remboursable pendant 14 jours.",
    withdrawal: 'droit de rétractation',
    pass: /^Paiement unique\. Personal jusqu'au \d{1,2}(er)? [a-zéû]+ \d{4}\./,
    afterSubmit: /mcpemails\.com/,
  },
  es: {
    stripe: 'es',
    obligation: /^Al suscribirte, te comprometes a pagar el precio indicado/,
    reassurance: 'Se cobra hoy. Cancela cuando quieras. Reembolsable durante 14 días.',
    withdrawal: 'derecho de desistimiento',
    pass: /^Un solo pago\. Personal hasta el \d{1,2} de [a-z]+ de \d{4}\./,
    afterSubmit: /mcpemails\.com/,
  },
  pt: {
    stripe: 'pt-BR',
    obligation: /^Ao assinar, você se compromete a pagar o preço exibido/,
    reassurance: 'Cobrado hoje. Cancele quando quiser. 14 dias para pedir reembolso.',
    withdrawal: 'direito de arrependimento',
    pass: /^Pagamento único\. Personal até \d{1,2} de [a-zç]+ de \d{4}\./,
    afterSubmit: /mcpemails\.com/,
  },
  ja: {
    stripe: 'ja',
    obligation: /^お申し込みいただくと、解約するまで請求期間ごとに表示の料金をお支払いいただくことになります。/,
    reassurance: '本日請求されます。いつでも解約できます。14日以内なら返金できます。',
    // Our refund promise, not a statutory right: Japan has no cooling-off
    // for online sales, so the deck never says 撤回権 or 消費者の方は.
    withdrawal: '14日間の返金について',
    pass: /^お支払いは1回のみです。\d{4}年\d{1,2}月\d{1,2}日までPersonalをご利用いただけます。/,
    afterSubmit: /mcpemails\.com/,
  },
  it: {
    stripe: 'it',
    obligation: /^Con l'abbonamento ti impegni a pagare il prezzo indicato/,
    reassurance: 'Addebito oggi. Disdici quando vuoi. Rimborso entro 14 giorni.',
    withdrawal: 'diritto di recesso',
    pass: /^Un solo pagamento\. Personal fino al \d{1,2} [a-z]+ \d{4}\./,
    afterSubmit: /mcpemails\.com/,
  },
  ko: {
    stripe: 'ko',
    obligation: /^구독하면 해지하기 전까지 결제 주기마다 표시된 요금을 결제하게 됩니다\. /,
    reassurance: '오늘 결제됩니다. 언제든지 해지할 수 있습니다. 14일 이내 환불 가능합니다.',
    // Our refund promise, as in Japanese: not worded as a statutory right.
    withdrawal: '14일 환불 안내',
    pass: /^한 번만 결제합니다\. \d{4}년 \d{1,2}월 \d{1,2}일까지 Personal을 이용할 수 있습니다\./,
    afterSubmit: /mcpemails\.com/,
  },
  nb: {
    stripe: 'nb',
    obligation: /^Når du abonnerer, forplikter du deg til å betale prisen som vises/,
    reassurance: 'Trekkes i dag. Si opp når som helst. 14 dagers angrerett.',
    withdrawal: 'angrerett',
    pass: /^Betales én gang\. Personal til \d{1,2}\. [a-zæøå]+ \d{4}\./,
    afterSubmit: /mcpemails\.com/,
  },
  zh: {
    stripe: 'zh',
    obligation: /^订阅即表示你同意按所示价格在每个计费周期付款，直到取消订阅为止。/,
    reassurance: '今天扣款。随时可以取消。14 天内可全额退款。',
    // Our refund promise, as in Japanese and Korean: not worded as a statutory right.
    withdrawal: '14 天退款说明',
    pass: /^一次性付款。Personal 可使用至 \d{4}年\d{1,2}月\d{1,2}日。/,
    afterSubmit: /mcpemails\.com/,
  },
} as const;

const TRANSLATED_LOCALES = Object.keys(LOCALE_DECKS) as Array<keyof typeof LOCALE_DECKS>;

test('the allow-list carries exactly the locales with a deck, and maps /pt to Brazilian Portuguese', () => {
  assert.deepEqual(Object.keys(CHECKOUT_LOCALES).sort(), ['en', ...TRANSLATED_LOCALES].sort());
  for (const locale of TRANSLATED_LOCALES) {
    assert.equal(CHECKOUT_LOCALES[locale], LOCALE_DECKS[locale].stripe, locale);
  }
});

test('every translated locale gets its own hosted page, with its own text and legal links beside the button', async () => {
  for (const locale of TRANSLATED_LOCALES) {
    const deck = LOCALE_DECKS[locale];
    const { outcome, sessionsCreated } = await checkout({ planId: 'personal', entitlement: null, locale });
    assert.equal(outcome.kind, 'checkout', locale);
    assert.equal(sessionsCreated.length, 1, locale);
    assert.equal(sessionsCreated[0].locale, deck.stripe, locale);
    const text = sessionsCreated[0].custom_text as SubmitText;
    const message = text.submit.message;
    // The payment obligation opens; the reassurance line is the second
    // sentence, exactly as the pricing page in that locale words it.
    assert.match(message, deck.obligation, locale);
    const at = message.indexOf(deck.reassurance);
    assert.ok(at > 0, `${locale}: carries the reassurance line`);
    const before = message.slice(0, at);
    const sentenceEnd = locale === 'ja' || locale === 'zh' ? '。' : '. ';
    assert.ok(before.endsWith(sentenceEnd), `${locale}: reassurance starts a sentence`);
    assert.equal(before.split(sentenceEnd).length, 2, `${locale}: reassurance is the second sentence`);
    // The cancel and withdrawal pages in the buyer's language, as Markdown links.
    assert.match(message, new RegExp(`\\[mcpemails\\.com/${locale}/cancel\\]\\(http[^)]*/${locale}/cancel\\)`), locale);
    assert.match(message, new RegExp(`\\[${deck.withdrawal}\\]\\(http[^)]*/${locale}/withdrawal\\)`), locale);
    assert.match(message, /\b14\b/, locale);
    assert.match(message, /hello@mcpemails\.com/, locale);
    assert.match(text.after_submit.message, deck.afterSubmit, locale);
    for (const part of [message, text.after_submit.message]) {
      assert.doesNotMatch(part, /—|–|您/, `${locale}: no dashes, no 您`);
      assert.doesNotMatch(part, /[<>]/, locale);
      assert.doesNotMatch(part, /30 days|30 Tage|30 jours|30 días|30 dias|30日|30 dager|trial|Testphase/i, locale);
    }
    assert.ok(message.length <= 1200, `${locale}: Stripe caps custom_text.submit at 1200 characters`);
  }
});

test('a pass holder anchored to the pass end is told nothing is charged today, in their language', async () => {
  const passes = [livePass('a', -10, 80)];
  const { sessionsCreated } = await checkout({ planId: 'personal', interval: 'year', entitlement: null, passes, locale: 'fr' });
  const text = (sessionsCreated[0].custom_text as SubmitText).submit.message;
  assert.match(text, /Rien n'est débité aujourd'hui\. Résiliable à tout moment\. Remboursable pendant 14 jours\./);
  assert.doesNotMatch(text, /Débité aujourd'hui/);
});

test('a German buyer gets a German hosted page with German text beside the button', async () => {
  const { outcome, sessionsCreated } = await checkout({ planId: 'personal', entitlement: null, locale: 'de' });
  assert.equal(outcome.kind, 'checkout');
  assert.equal(sessionsCreated.length, 1);
  assert.equal(sessionsCreated[0].locale, 'de');
  const text = sessionsCreated[0].custom_text as SubmitText;
  assert.match(text.submit.message, /^Mit dem Abonnieren verpflichten Sie sich, den angezeigten Preis/);
  // Formal Sie, never du.
  assert.doesNotMatch(text.submit.message, /\b(du|dich|dein)\b/i);
  // The German consumer-law pages, still as working Markdown links.
  assert.match(text.submit.message, /\[mcpemails\.com\/de\/cancel\]\(http[^)]*\/de\/cancel\)/);
  assert.match(text.submit.message, /\[Widerrufsrecht\]\(http[^)]*\/de\/withdrawal\)/);
  assert.match(text.submit.message, /14 Tagen/);
  assert.match(text.submit.message, /hello@mcpemails\.com/);
  assert.match(text.after_submit.message, /^Sie werden zu mcpemails\.com zurückgeleitet/);
  for (const message of [text.submit.message, text.after_submit.message]) {
    assert.doesNotMatch(message, /\u2014/, 'no em dashes');
    assert.doesNotMatch(message, /[<>]/);
  }
});

test('the language changes nothing about what is sold', async () => {
  const en = await checkout({ planId: 'solo', interval: 'year', entitlement: null });
  const de = await checkout({ planId: 'solo', interval: 'year', entitlement: null, locale: 'de' });
  const strip = (params: Record<string, unknown>) => {
    const { locale: _locale, custom_text: _text, metadata, ...rest } = params;
    // metadata.lang only records the language, for the reminder email.
    const { lang: _lang, ...meta } = metadata as Record<string, unknown>;
    return { ...rest, metadata: meta };
  };
  assert.deepEqual(strip(de.sessionsCreated[0]), strip(en.sessionsCreated[0]));
  assert.deepEqual(de.funnelRows, en.funnelRows);
});

test('a buyer with no language, or a language without a deck, keeps the English page', async () => {
  for (const locale of [undefined, null, 'en', 'sv', 'zh-CN', '', 'DE', 'de-AT', 'pt-BR', 'fr-FR', 'no', ['de'], 42]) {
    const { sessionsCreated } = await checkout({ planId: 'personal', entitlement: null, locale });
    assert.equal(sessionsCreated[0].locale, 'en', JSON.stringify(locale));
    const text = sessionsCreated[0].custom_text as SubmitText;
    assert.match(text.submit.message, /^By subscribing you agree to pay the price shown/);
    assert.match(text.submit.message, /\[mcpemails\.com\/cancel\]\(http[^)]*\/cancel\)/);
    assert.match(text.submit.message, /\[right of withdrawal\]\(http[^)]*\/withdrawal\)/);
    assert.doesNotMatch(text.submit.message, /\/(de|fr|es|pt|ja|it|ko|nb|zh)\//);
    assert.equal(text.after_submit.message, 'Taking you back to mcpemails.com to connect your inboxes.');
  }
});

test('the locale allow-list maps each site locale exactly, and everything else to English', () => {
  for (const locale of ['en', ...TRANSLATED_LOCALES]) {
    assert.equal(checkoutLocale(locale), locale);
  }
  // Never a Stripe code, a region tag, other casing, whitespace, or a non-string.
  for (const value of [undefined, null, 'zh-CN', 'ZH', 'xx', 'DE', 'FR', ' de', 'de-DE', 'pt-BR', 'nb-NO', 'no', 'constructor', ['de'], { de: true }, 1]) {
    assert.equal(checkoutLocale(value), 'en', JSON.stringify(value));
  }
});

test('a German subscriber asking for a plan change still only gets a quote', async () => {
  // The in-place swap creates no hosted page, so the language has nowhere to
  // go; it must not open a checkout session or skip the consent gate either.
  const { outcome, sessionsCreated, subscriptionsUpdated } = await checkout({
    planId: 'solo',
    entitlement: null,
    billing: { plan: 'personal', subscription_status: 'active', stripe_subscription_id: SUBSCRIPTION_ID },
    locale: 'de',
  });
  assert.equal(outcome.kind, 'confirmation_required');
  assert.equal(sessionsCreated.length, 0);
  assert.equal(subscriptionsUpdated.length, 0);
});

// ---------------------------------------------------------------------------
// 9. Black Week 2026 first-year offer
//
// New annual checkouts get the coupon server side (no promotion-code field,
// since Stripe refuses both together) and the cohort tag; a monthly Personal
// or Pro subscriber switching to annual gets the coupon on the swap, quoted
// first; anyone who already redeemed it, existing annual subscribers and
// Business get nothing.
// ---------------------------------------------------------------------------

/** The fields the offer tests read off a session or update call. */
type OfferParams = {
  discounts?: unknown;
  allow_promotion_codes?: unknown;
  metadata: Record<string, string | undefined>;
  subscription_data: { metadata: Record<string, string | undefined> };
  payment_behavior?: unknown;
  proration_behavior?: unknown;
};

const PERSONAL_OFFER = {
  offerId: 'bw2026',
  planId: 'personal',
  interval: 'year',
  couponId: 'BW2026_PERSONAL_Y1',
  normalYearlyCents: 8640,
  firstYearCents: 5900,
  savingCents: 2740,
  endsAt: '2026-12-01T22:59:59.000Z',
};
const PRO_OFFER = {
  ...PERSONAL_OFFER,
  planId: 'solo',
  couponId: 'BW2026_PRO_Y1',
  normalYearlyCents: 14400,
  firstYearCents: 9900,
  savingCents: 4500,
};

async function withOffers<T>(
  setup: {
    offers?: Record<string, unknown>;
    customerSubs?: Array<{ metadata: Record<string, string> }>;
    listThrows?: boolean;
    metadata?: Record<string, string>;
    discounts?: string[];
  },
  fn: () => Promise<T>,
): Promise<T> {
  activeOffers = setup.offers ?? { personal: PERSONAL_OFFER, solo: PRO_OFFER };
  customerSubscriptions = setup.customerSubs ?? [];
  listThrows = setup.listThrows ?? false;
  currentMetadata = setup.metadata ?? {};
  currentDiscounts = setup.discounts ?? [];
  try {
    return await fn();
  } finally {
    activeOffers = {};
    customerSubscriptions = [];
    listThrows = false;
    currentMetadata = {};
    currentDiscounts = [];
  }
}

const MONTHLY_PERSONAL: BillingRow = {
  plan: 'personal',
  subscription_status: 'active',
  stripe_subscription_id: SUBSCRIPTION_ID,
};

test('offer: a new annual Personal checkout carries the coupon and the cohort tag', async () => {
  const run = await withOffers({}, () =>
    checkout({ planId: 'personal', interval: 'year', entitlement: null }),
  );
  assert.equal(run.outcome.kind, 'checkout');
  const params = run.sessionsCreated[0] as OfferParams;
  assert.deepEqual(params.discounts, [{ coupon: 'BW2026_PERSONAL_Y1' }]);
  assert.equal('allow_promotion_codes' in params, false);
  assert.equal(params.metadata.offer, 'bw2026');
  assert.equal(params.subscription_data.metadata.offer, 'bw2026');
  assert.equal(params.subscription_data.metadata.user_id, USER_ID);
});

test('offer: a new annual Pro checkout uses the Pro coupon', async () => {
  const run = await withOffers({}, () =>
    checkout({ planId: 'solo', interval: 'year', entitlement: null }),
  );
  const params = run.sessionsCreated[0] as OfferParams;
  assert.deepEqual(params.discounts, [{ coupon: 'BW2026_PRO_Y1' }]);
});

test('offer: monthly and Business checkouts are untouched', async () => {
  for (const [planId, interval] of [
    ['personal', 'month'],
    ['solo', 'month'],
    ['pro', 'year'],
  ]) {
    const run = await withOffers({}, () => checkout({ planId, interval, entitlement: null }));
    const params = run.sessionsCreated[0] as OfferParams;
    assert.equal(params.discounts, undefined, `${planId}/${interval}`);
    assert.equal(params.allow_promotion_codes, true);
    assert.equal(params.metadata.offer, undefined);
    assert.equal(params.subscription_data.metadata.offer, undefined);
  }
});

test('offer: no live offer (window closed or coupon killed) keeps the old session exactly', async () => {
  const run = await withOffers({ offers: {} }, () =>
    checkout({ planId: 'personal', interval: 'year', entitlement: null }),
  );
  const params = run.sessionsCreated[0] as OfferParams;
  assert.equal(params.discounts, undefined);
  assert.equal(params.allow_promotion_codes, true);
});

test('offer: one redemption per customer', async () => {
  const run = await withOffers({ customerSubs: [{ metadata: { offer: 'bw2026' } }] }, () =>
    checkout({ planId: 'personal', interval: 'year', entitlement: null }),
  );
  const params = run.sessionsCreated[0] as OfferParams;
  assert.equal(params.discounts, undefined);
  assert.equal(params.allow_promotion_codes, true);
  assert.equal(params.metadata.offer, undefined);
});

test('offer: a failed redemption check fails closed (normal price, never a surprise)', async () => {
  const { result: run } = await captureLogs(() =>
    withOffers({ listThrows: true }, () =>
      checkout({ planId: 'personal', interval: 'year', entitlement: null }),
    ),
  );
  assert.equal(run.outcome.kind, 'checkout');
  const params = run.sessionsCreated[0] as OfferParams;
  assert.equal(params.discounts, undefined);
});

test('offer: a monthly Personal subscriber switching to annual is quoted WITH the coupon', async () => {
  const run = await withOffers({ discounts: ['di_existing'] }, () =>
    checkout({
      planId: 'personal',
      interval: 'year',
      entitlement: null,
      billing: MONTHLY_PERSONAL,
      currentPrice: 'price_personal_month',
    }),
  );
  assert.equal(run.outcome.kind, 'confirmation_required');
  assert.equal(run.subscriptionsUpdated.length, 0, 'the quote changes nothing');
  assert.ok(run.outcome.kind === 'confirmation_required');
  const preview = run.outcome.preview!;
  assert.equal(preview.seasonalOffer?.couponId, 'BW2026_PERSONAL_Y1');
  assert.equal(preview.discountCents, 2740);
  assert.equal(preview.amountDueNowCents, 5441);
  assert.deepEqual(run.previewsRequested[0].discounts, [
    { discount: 'di_existing' },
    { coupon: 'BW2026_PERSONAL_Y1' },
  ]);
});

test('offer: the confirmed switch applies the coupon and tags the subscription', async () => {
  const run = await withOffers({}, () =>
    checkout({
      planId: 'personal',
      interval: 'year',
      entitlement: null,
      billing: MONTHLY_PERSONAL,
      currentPrice: 'price_personal_month',
      confirmChange: true,
    }),
  );
  assert.equal(run.outcome.kind, 'changed');
  const update = run.subscriptionsUpdated[0] as OfferParams;
  assert.deepEqual(update.discounts, [{ coupon: 'BW2026_PERSONAL_Y1' }]);
  assert.deepEqual(update.metadata, { offer: 'bw2026' });
  assert.equal(update.payment_behavior, 'pending_if_incomplete');
  assert.equal(update.proration_behavior, 'always_invoice');
});

test('offer: a quote WITH the offer confirmed after it ended charges nothing and re-quotes', async () => {
  // Quoted at 23:58 on 1 December, clicked at 00:01: the offer is gone.
  const run = await withOffers({ offers: {} }, () =>
    checkout({
      planId: 'personal',
      interval: 'year',
      entitlement: null,
      billing: MONTHLY_PERSONAL,
      currentPrice: 'price_personal_month',
      confirmChange: true,
      quotedOffer: 'bw2026',
    }),
  );
  assert.equal(run.subscriptionsUpdated.length, 0, 'no swap, no charge');
  assert.equal(run.outcome.kind, 'confirmation_required');
  assert.ok(run.outcome.kind === 'confirmation_required');
  assert.equal(run.outcome.offerEnded, true);
  assert.equal(run.outcome.preview?.seasonalOffer, null);
  assert.equal(run.outcome.preview?.discountCents, 0);
  assert.equal(run.previewsRequested[0].discounts, undefined);
  assert.equal(run.planChangeRows.length, 0, 'a re-quote is not a completed decision');
});

test('offer: a quote WITH the offer confirmed while it is live still swaps', async () => {
  const run = await withOffers({}, () =>
    checkout({
      planId: 'personal',
      interval: 'year',
      entitlement: null,
      billing: MONTHLY_PERSONAL,
      currentPrice: 'price_personal_month',
      confirmChange: true,
      quotedOffer: 'bw2026',
    }),
  );
  assert.equal(run.outcome.kind, 'changed');
  assert.deepEqual((run.subscriptionsUpdated[0] as OfferParams).discounts, [
    { coupon: 'BW2026_PERSONAL_Y1' },
  ]);
});

test('offer: a confirm without a quoted offer is unaffected when no offer is live', async () => {
  const run = await withOffers({ offers: {} }, () =>
    checkout({
      planId: 'personal',
      interval: 'year',
      entitlement: null,
      billing: MONTHLY_PERSONAL,
      currentPrice: 'price_personal_month',
      confirmChange: true,
    }),
  );
  assert.equal(run.outcome.kind, 'changed');
  assert.equal((run.subscriptionsUpdated[0] as OfferParams).discounts, undefined);
});

test('offer: monthly Personal to annual Pro gets the Pro coupon', async () => {
  const run = await withOffers({}, () =>
    checkout({
      planId: 'solo',
      interval: 'year',
      entitlement: null,
      billing: MONTHLY_PERSONAL,
      currentPrice: 'price_personal_month',
      confirmChange: true,
    }),
  );
  const update = run.subscriptionsUpdated[0] as OfferParams;
  assert.deepEqual(update.discounts, [{ coupon: 'BW2026_PRO_Y1' }]);
});

test('offer: no coupon for annual subscribers, retired prices, Business, or a repeat', async () => {
  const cases: Array<{ label: string; planId: string; currentPrice: string; plan: string; setup?: object }> = [
    { label: 'annual Personal to annual Pro', planId: 'solo', currentPrice: 'price_personal_year', plan: 'personal' },
    { label: 'retired $5 Personal', planId: 'personal', currentPrice: 'price_personal_month_500', plan: 'personal' },
    { label: 'Business monthly to Pro annual', planId: 'solo', currentPrice: 'price_business_month', plan: 'pro' },
    {
      label: 'already tagged subscription',
      planId: 'personal',
      currentPrice: 'price_personal_month',
      plan: 'personal',
      setup: { metadata: { offer: 'bw2026' } },
    },
    {
      label: 'redeemed on an earlier subscription',
      planId: 'personal',
      currentPrice: 'price_personal_month',
      plan: 'personal',
      setup: { customerSubs: [{ metadata: { offer: 'bw2026' } }] },
    },
  ];
  for (const c of cases) {
    const run = await withOffers(c.setup ?? {}, () =>
      checkout({
        planId: c.planId,
        interval: 'year',
        entitlement: null,
        billing: { plan: c.plan, subscription_status: 'active', stripe_subscription_id: SUBSCRIPTION_ID },
        currentPrice: c.currentPrice,
        confirmChange: true,
      }),
    );
    const update = run.subscriptionsUpdated[0] as OfferParams | undefined;
    assert.ok(update, c.label);
    assert.equal(update.discounts, undefined, c.label);
    assert.equal(update.metadata, undefined, c.label);
  }
});

test('offer: a switch to MONTHLY never carries the coupon', async () => {
  const run = await withOffers({}, () =>
    checkout({
      planId: 'solo',
      interval: 'month',
      entitlement: null,
      billing: MONTHLY_PERSONAL,
      currentPrice: 'price_personal_month',
      confirmChange: true,
    }),
  );
  const update = run.subscriptionsUpdated[0] as OfferParams;
  assert.equal(update.discounts, undefined);
});

// ---------------------------------------------------------------------------
// Abandoned-checkout reminder metadata: the buyer's language and the expired
// session a reminder linked from. Neither changes what is sold.
// ---------------------------------------------------------------------------

test('metadata records the app language for the reminder, English adds nothing', async () => {
  for (const [locale, expected] of [['fr', 'fr'], ['nb', 'nb'], ['de', 'de'], ['es', 'es'], ['en', undefined], ['zh', 'zh'], ['xx', undefined], [undefined, undefined]] as const) {
    const { sessionsCreated } = await checkout({ planId: 'personal', entitlement: null, locale });
    const meta = sessionsCreated[0].metadata as Record<string, unknown>;
    assert.equal(meta.lang, expected, String(locale));
  }
});

test('a valid recovered_from lands in metadata, anything else is dropped', async () => {
  const ok = await checkout({ planId: 'solo', interval: 'year', entitlement: null, recoveredFrom: 'cs_live_a1B2c3D4e5F6g7H8' });
  assert.equal((ok.sessionsCreated[0].metadata as Record<string, unknown>).recovered_from, 'cs_live_a1B2c3D4e5F6g7H8');
  for (const bad of ['', 'cs_live_<x>', 'pi_123', 42, ['cs_live_a1B2c3D4e5F6g7H8']]) {
    const { sessionsCreated } = await checkout({ planId: 'solo', entitlement: null, recoveredFrom: bad });
    assert.equal('recovered_from' in (sessionsCreated[0].metadata as Record<string, unknown>), false, JSON.stringify(bad));
  }
  const plain = await checkout({ planId: 'solo', interval: 'year', entitlement: null });
  const strip = (params: Record<string, unknown>) => {
    const { metadata, ...rest } = params;
    const { recovered_from: _r, ...meta } = metadata as Record<string, unknown>;
    return { ...rest, metadata: meta };
  };
  assert.deepEqual(strip(ok.sessionsCreated[0]), strip(plain.sessionsCreated[0]));
});

// ---------------------------------------------------------------------------
// The EUR launch switches (2026-10-24): Stripe Tax, EUR for the non-euro EU,
// VAT location evidence, and the payment method configuration.
//
// All four default OFF. The first test is the one that matters before launch:
// with every switch off, a session for a buyer in any country is exactly the
// session created before this work, key for key. Then each switch on, per
// country: DE (euro area, Stripe localizes), SE (EU, not euro, forced to EUR),
// NO (outside the EU, no forcing) and US (home currency).
// ---------------------------------------------------------------------------

const EUR_SWITCHES = [
  'STRIPE_AUTOMATIC_TAX',
  'STRIPE_EUR_PRICES',
  'STRIPE_PMC_ID',
  'STRIPE_FORCE_USD',
  'STRIPE_ADAPTIVE_PRICING',
  'STRIPE_PRICE_TWINS',
  'STRIPE_BRL_PRICES',
  'STRIPE_INR_PRICES',
  'STRIPE_JPY_PRICES',
  'STRIPE_JPY_TEST_COUNTRIES',
  'STRIPE_CHINA_WALLETS',
  'STRIPE_CHINA_WALLETS_TEST_COUNTRIES',
] as const;

/**
 * Tax-inclusive twins of the prices these sessions sell (MCPE-28). With
 * Stripe Tax on, checkout sells the twin so VAT comes out of the shown price;
 * without a twin it leaves Stripe Tax off rather than add VAT on top.
 */
const TWINS = JSON.stringify({
  price_personal_month_incl: 'price_personal_month',
  price_personal_year_incl: 'price_personal_year',
});

/** Run `fn` with exactly these switch values, every other one unset. */
async function withSwitches<T>(
  values: Partial<Record<(typeof EUR_SWITCHES)[number], string>>,
  fn: () => Promise<T>,
): Promise<T> {
  const previous = Object.fromEntries(EUR_SWITCHES.map((k) => [k, process.env[k]]));
  for (const key of EUR_SWITCHES) {
    if (values[key] === undefined) delete process.env[key];
    else process.env[key] = values[key];
  }
  try {
    return await fn();
  } finally {
    for (const key of EUR_SWITCHES) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
}

/** The top-level keys a session carried before the EUR work, in no order. */
const KEYS_BEFORE_EUR = [
  'adaptive_pricing',
  'allow_promotion_codes',
  'billing_address_collection',
  'cancel_url',
  'custom_text',
  'customer',
  'line_items',
  'locale',
  'metadata',
  'mode',
  'subscription_data',
  'success_url',
  // The paperwork, on every session since 2026-11-11 whatever the tax switch
  // says: tax ID and company name, and the customer_update Stripe requires
  // for them on an existing customer (tax-switch.ts checkoutPaperworkParams).
  'customer_update',
  'tax_id_collection',
].sort();

const COUNTRIES = ['DE', 'SE', 'NO', 'US'] as const;

async function sessionFor(country: string | undefined) {
  const { outcome, sessionsCreated } = await checkout({
    planId: 'personal',
    entitlement: null,
    ...(country ? { country } : {}),
  });
  assert.equal(outcome.kind, 'checkout');
  assert.equal(sessionsCreated.length, 1);
  return sessionsCreated[0];
}

test('switches off: every country gets the session from before the EUR work, key for key', async () => {
  await withSwitches({}, async () => {
    const baseline = await sessionFor(undefined);
    assert.deepEqual(Object.keys(baseline).sort(), KEYS_BEFORE_EUR);
    assert.deepEqual(Object.keys(baseline.metadata as object).sort(), ['interval', 'plan_id', 'user_id']);
    for (const country of COUNTRIES) {
      assert.deepEqual(await sessionFor(country), baseline, country);
    }
  });
});

test('Stripe Tax on: tax, tax id collection, customer_update and the IP country, per country', async () => {
  await withSwitches({ STRIPE_AUTOMATIC_TAX: 'true', STRIPE_PRICE_TWINS: TWINS }, async () => {
    for (const country of COUNTRIES) {
      const params = await sessionFor(country);
      assert.deepEqual(params.automatic_tax, { enabled: true }, country);
      // The inclusive twin, so the buyer pays the price the page showed.
      assert.deepEqual(params.line_items, [{ price: 'price_personal_month_incl', quantity: 1 }], country);
      assert.deepEqual(params.tax_id_collection, { enabled: true }, country);
      assert.deepEqual(params.customer_update, { name: 'auto', address: 'auto' }, country);
      assert.equal((params.metadata as Record<string, unknown>).ip_country, country);
      // Tax alone forces no currency: that is the EUR switch's job.
      assert.equal('currency' in params, false, country);
      assert.deepEqual(params.adaptive_pricing, { enabled: true }, 'Adaptive Pricing is unchanged');
    }
    const unknown = await sessionFor(undefined);
    assert.equal('ip_country' in (unknown.metadata as object), false, 'no country, no evidence key');
  });
});

test('EUR prices on: only Sweden (EU, not euro) is forced to EUR; tax stays off', async () => {
  await withSwitches({ STRIPE_EUR_PRICES: 'on' }, async () => {
    const expected: Record<string, string | undefined> = { DE: undefined, SE: 'eur', NO: undefined, US: undefined };
    for (const country of COUNTRIES) {
      const params = await sessionFor(country);
      assert.equal(params.currency, expected[country], country);
      assert.equal('automatic_tax' in params, false, country);
      assert.equal('ip_country' in (params.metadata as object), false, 'evidence only rides with tax');
    }
  });
});

test('every switch on: Sweden gets EUR with tax, the others keep Stripe localizing', async () => {
  await withSwitches(
    { STRIPE_AUTOMATIC_TAX: '1', STRIPE_EUR_PRICES: 'yes', STRIPE_PMC_ID: 'pmc_test123', STRIPE_PRICE_TWINS: TWINS },
    async () => {
      for (const country of COUNTRIES) {
        const params = await sessionFor(country);
        assert.equal(params.payment_method_configuration, 'pmc_test123', country);
        assert.equal(params.currency, country === 'SE' ? 'eur' : undefined, country);
        assert.deepEqual(params.automatic_tax, { enabled: true }, country);
        assert.deepEqual(
          Object.keys(params).sort(),
          [
            ...KEYS_BEFORE_EUR,
            'automatic_tax',
            'payment_method_configuration',
            ...(country === 'SE' ? ['currency'] : []),
          ].sort(),
          country,
        );
      }
    },
  );
});

test('a country value that is not two letters is dropped before Stripe sees it', async () => {
  await withSwitches({ STRIPE_AUTOMATIC_TAX: 'true', STRIPE_EUR_PRICES: 'true', STRIPE_PRICE_TWINS: TWINS }, async () => {
    for (const bad of ['XX', 'EU', 'Sweden', 'S', 42, '<se>']) {
      const { sessionsCreated } = await checkout({ planId: 'personal', entitlement: null, country: bad });
      assert.equal('ip_country' in (sessionsCreated[0].metadata as object), false, String(bad));
      assert.equal('currency' in sessionsCreated[0], false, String(bad));
    }
    const lower = await sessionFor('se');
    assert.equal(lower.currency, 'eur');
    assert.equal((lower.metadata as Record<string, unknown>).ip_country, 'SE');
  });
});

test('Stripe Tax on but no inclusive twin: the session goes without tax, never with VAT on top', async () => {
  const errors: string[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => { errors.push(args.map(String).join(' ')); };
  try {
    const baseline = await withSwitches({}, () => sessionFor('DE'));
    await withSwitches({ STRIPE_AUTOMATIC_TAX: 'true' }, async () => {
      const params = await sessionFor('DE');
      assert.equal('automatic_tax' in params, false);
      assert.equal('ip_country' in (params.metadata as object), false);
      assert.deepEqual(params, baseline, 'exactly the session with the switch off');
    });
    // A twin map that misses this price is the same as none.
    await withSwitches(
      { STRIPE_AUTOMATIC_TAX: 'true', STRIPE_PRICE_TWINS: JSON.stringify({ price_other_incl: 'price_other' }) },
      async () => {
        assert.equal('automatic_tax' in (await sessionFor('DE')), false);
      },
    );
  } finally {
    console.error = originalError;
  }
  assert.ok(errors.some((e) => e.includes('no inclusive twin')), 'logged');
});

test('EUR on: the success URL tells the dashboard EUR for EU buyers only, and is unchanged when off', async () => {
  const off = await withSwitches({}, () => sessionFor('SE'));
  assert.doesNotMatch(String(off.success_url), /currency=/, 'switches off: URL unchanged');
  await withSwitches({ STRIPE_EUR_PRICES: 'true' }, async () => {
    for (const [country, eur] of [['SE', true], ['DE', true], ['BG', true], ['NO', false], ['US', false]] as const) {
      const url = String((await sessionFor(country)).success_url);
      assert.equal(url.endsWith('&currency=eur'), eur, country);
      assert.equal(url.replace('&currency=eur', ''), String(off.success_url), `${country}: nothing else changes`);
    }
    assert.doesNotMatch(String((await sessionFor(undefined)).success_url), /currency=/, 'unknown country');
  });
});

test('STRIPE_FORCE_USD pins USD and drops the EUR and tax additions, whatever else is on', async () => {
  const baseline = await withSwitches({}, () => sessionFor('SE'));
  await withSwitches(
    { STRIPE_FORCE_USD: 'true', STRIPE_AUTOMATIC_TAX: 'true', STRIPE_EUR_PRICES: 'true' },
    async () => {
      for (const country of COUNTRIES) {
        const params = await sessionFor(country);
        assert.equal(params.currency, 'usd', country);
        assert.equal('automatic_tax' in params, false, `${country}: automatic_tax`);
        // The paperwork stays: it is not a tax or currency choice.
        assert.deepEqual(params.tax_id_collection, { enabled: true }, country);
        assert.equal('ip_country' in (params.metadata as object), false, country);
        assert.doesNotMatch(String(params.success_url), /currency=/, country);
        const { currency: _c, ...rest } = params;
        assert.deepEqual(rest, baseline, `${country}: otherwise the pre-EUR session`);
      }
    },
  );
  await withSwitches({ STRIPE_FORCE_USD: 'true', STRIPE_PMC_ID: 'pmc_keep1' }, async () => {
    assert.equal((await sessionFor('DE')).payment_method_configuration, 'pmc_keep1', 'payment methods are not a currency choice');
  });
});

// ---------------------------------------------------------------------------
// 10. The identity entry point: the chat checkout link (app/u/[token]).
//
// `runCheckoutForIdentity` is the third caller of the one core. It has no
// cookie session, so the owner arrives as an identity resolved with the
// service-role client from a checkout_links row. Two things are pinned here:
// it runs every guard the cookie path runs (it is the same function past the
// identity), and it can NEVER reach the in-place price swap, not even its
// quote, because a bearer link in a chat transcript must not be able to touch
// a card on file.
// ---------------------------------------------------------------------------

const LINK_ID = '11111111-2222-4333-8444-555555555555';

async function linkCheckout(opts: {
  entitlement: EntitlementRow;
  billing?: BillingRow;
  planId?: unknown;
  interval?: unknown;
  extraMetadata?: Record<string, string>;
  /** Smuggled past the type, to prove the core ignores it. */
  confirmChange?: unknown;
}) {
  currentSupabase = fakeSupabase({ entitlement: opts.entitlement, billing: opts.billing });
  funnelRows.length = 0;
  funnelEntryPoints.length = 0;
  planChangeRows.length = 0;
  sessionsCreated.length = 0;
  subscriptionsUpdated.length = 0;
  subscriptionsRetrieved.length = 0;
  previewsRequested.length = 0;
  swapBehaviour = 'applied';
  currentSubscriptionPrice = 'price_solo_month';
  currentAddon = null;
  ownedInboxes = 0;
  const input = {
    planId: opts.planId ?? 'personal',
    interval: opts.interval ?? 'month',
    locale: 'en',
    ...('confirmChange' in opts ? { confirmChange: opts.confirmChange } : {}),
  };
  const outcome = await runCheckoutForIdentity(
    { userId: USER_ID, email: 'owner@example.com', workspaceId: WORKSPACE_ID, displayName: 'Test Workspace' },
    input,
    {
      successUrl: 'https://mcpemails.test/upgrade/done?session_id={CHECKOUT_SESSION_ID}',
      cancelUrl: 'https://mcpemails.test/pricing?from=chat_link',
      entryPoint: 'chat_link',
      extraMetadata: opts.extraMetadata ?? { checkout_link_id: LINK_ID },
      sessionExpiresAt: 1_900_000_000,
    },
  );
  return {
    outcome,
    funnelRows: [...funnelRows],
    funnelEntryPoints: [...funnelEntryPoints],
    planChangeRows: [...planChangeRows],
    sessionsCreated: [...sessionsCreated],
    subscriptionsUpdated: [...subscriptionsUpdated],
    subscriptionsRetrieved: [...subscriptionsRetrieved],
    previewsRequested: [...previewsRequested],
  };
}

test('a link checkout for a Free owner opens Stripe with the link URLs, expiry and metadata', async () => {
  const r = await linkCheckout({ entitlement: null });
  assert.equal(r.outcome.kind, 'checkout');
  if (r.outcome.kind !== 'checkout') return;
  assert.equal(r.outcome.url, SESSION_URL);
  assert.equal(r.outcome.sessionId, 'cs_test_core_session');
  assert.equal(r.sessionsCreated.length, 1);
  const params = r.sessionsCreated[0];
  assert.equal(params.success_url, 'https://mcpemails.test/upgrade/done?session_id={CHECKOUT_SESSION_ID}');
  assert.equal(params.cancel_url, 'https://mcpemails.test/pricing?from=chat_link');
  assert.equal(params.expires_at, 1_900_000_000);
  assert.equal(params.customer, 'cus_test_grandfathered');
  assert.deepEqual(params.line_items, [{ price: 'price_personal_month', quantity: 1 }]);
  assert.deepEqual(params.metadata, {
    checkout_link_id: LINK_ID,
    user_id: USER_ID,
    plan_id: 'personal',
    interval: 'month',
  });
  assert.deepEqual(params.subscription_data, { metadata: { user_id: USER_ID } });
});

test('a link checkout records exactly one checkout_started row, tagged chat_link', async () => {
  const r = await linkCheckout({ entitlement: null });
  assert.deepEqual(r.funnelRows, [{ target: 'personal_month', failure: undefined }]);
  assert.deepEqual(r.funnelEntryPoints, ['chat_link']);
});

test('the cookie path is unchanged: dashboard URLs, Stripe default expiry, no link metadata or entry point', async () => {
  const { sessionsCreated, funnelRows: rows } = await checkout({ planId: 'personal', entitlement: null });
  const params = sessionsCreated[0];
  assert.equal(params.success_url, 'http://localhost:3000/dashboard?checkout=success&plan=personal&interval=month');
  assert.equal(params.cancel_url, 'http://localhost:3000/dashboard?checkout=cancelled&plan=personal');
  assert.equal('expires_at' in params, false);
  assert.deepEqual(params.metadata, { user_id: USER_ID, plan_id: 'personal', interval: 'month' });
  assert.equal(rows.length, 1);
  assert.deepEqual(funnelEntryPoints, [undefined]);
});

test('extra metadata can never replace the keys the webhook trusts', async () => {
  const r = await linkCheckout({
    entitlement: null,
    extraMetadata: { checkout_link_id: LINK_ID, user_id: 'attacker', plan_id: 'pro', interval: 'year' },
  });
  const meta = r.sessionsCreated[0].metadata as Record<string, unknown>;
  assert.equal(meta.user_id, USER_ID);
  assert.equal(meta.plan_id, 'personal');
  assert.equal(meta.interval, 'month');
});

test('an existing subscriber is refused before the swap: no read, no quote, no change', async () => {
  const r = await linkCheckout({
    entitlement: null,
    billing: { plan: 'solo', subscription_status: 'active', stripe_subscription_id: SUBSCRIPTION_ID },
  });
  assert.equal(r.outcome.kind, 'error');
  if (r.outcome.kind !== 'error') return;
  assert.equal(r.outcome.reason, 'subscription_exists');
  assert.equal(r.outcome.status, 409);
  assert.deepEqual(r.subscriptionsRetrieved, []);
  assert.deepEqual(r.previewsRequested, []);
  assert.deepEqual(r.subscriptionsUpdated, []);
  assert.deepEqual(r.sessionsCreated, []);
  assert.deepEqual(r.planChangeRows, []);
  assert.deepEqual(r.funnelRows, [{ target: 'personal_month', failure: 'subscription_exists' }]);
});

test('a smuggled confirmChange: true still cannot reach the swap from a link', async () => {
  const r = await linkCheckout({
    entitlement: null,
    billing: { plan: 'personal', subscription_status: 'active', stripe_subscription_id: SUBSCRIPTION_ID },
    confirmChange: true,
  });
  assert.equal(r.outcome.kind, 'error');
  assert.deepEqual(r.subscriptionsUpdated, []);
  assert.deepEqual(r.subscriptionsRetrieved, []);
});

test('the same subscriber on the cookie path still gets the quote, so the refusal is link-only', async () => {
  const { outcome } = await checkout({
    planId: 'personal',
    entitlement: null,
    billing: { plan: 'solo', subscription_status: 'active', stripe_subscription_id: SUBSCRIPTION_ID },
    currentPrice: 'price_solo_month',
  });
  assert.equal(outcome.kind, 'confirmation_required');
});

test('the comped guard refuses a link checkout too', async () => {
  const r = await linkCheckout({ entitlement: { kind: 'comped_scale', expires_at: null } });
  assert.equal(r.outcome.kind, 'error');
  if (r.outcome.kind !== 'error') return;
  assert.equal(r.outcome.reason, 'comped');
  assert.deepEqual(r.sessionsCreated, []);
});

test('a lapsed subscription buys through Checkout from a link, like on the cookie path', async () => {
  const r = await linkCheckout({
    entitlement: null,
    billing: { plan: 'personal', subscription_status: 'canceled', stripe_subscription_id: SUBSCRIPTION_ID },
  });
  assert.equal(r.outcome.kind, 'checkout');
  assert.deepEqual(r.subscriptionsUpdated, []);
});

test('the purchasable allowlist still applies to a link', async () => {
  const bad = await linkCheckout({ entitlement: null, planId: 'enterprise' });
  assert.equal(bad.outcome.kind, 'error');
  if (bad.outcome.kind === 'error') assert.equal(bad.outcome.reason, 'invalid_plan');
  const badInterval = await linkCheckout({ entitlement: null, interval: 'week' });
  assert.equal(badInterval.outcome.kind, 'error');
  if (badInterval.outcome.kind === 'error') assert.equal(badInterval.outcome.reason, 'invalid_interval');
  assert.deepEqual(badInterval.sessionsCreated, []);
});

// ---------------------------------------------------------------------------
// 11. The 3-month Personal pass (runPassCheckout), and a pass holder's
//    subscription anchored to the pass end.
// ---------------------------------------------------------------------------

const { runPassCheckout, passSubscriptionStart } = await import('./checkout-core.ts');
const { passSubscriptionOpensAt } = await import('@/lib/billing/pass');

const DAY_MS = 24 * 60 * 60 * 1000;

function livePass(id: string, startOffsetDays: number, endOffsetDays: number, status = 'active') {
  const now = Date.now();
  return {
    id,
    user_id: USER_ID,
    product: 'personal_pass_3m',
    plan: 'personal',
    stripe_checkout_session_id: `cs_${id}`,
    stripe_payment_intent_id: `pi_${id}`,
    amount_minor: 2900,
    currency: 'usd',
    starts_at: new Date(now + startOffsetDays * DAY_MS).toISOString(),
    ends_at: new Date(now + endOffsetDays * DAY_MS).toISOString(),
    status,
    reminder_queued_at: null,
    expired_at: null,
    refunded_at: null,
  };
}

async function passCheckout(opts: {
  country?: string;
  /** The browser's time zone, as the start route hands it over. */
  timeZone?: unknown;
  mode?: string;
  price?: string | null;
  billing?: BillingRow;
  entitlement?: EntitlementRow;
  passes?: Array<Record<string, unknown>>;
  locale?: unknown;
  experimentArm?: unknown;
  surface?: unknown;
  signedIn?: boolean;
}) {
  const envBefore = {
    mode: process.env.PERSONAL_PASS_ENABLED,
    price: process.env.STRIPE_PRICE_PERSONAL_PASS_3M,
  };
  if (opts.mode === undefined) process.env.PERSONAL_PASS_ENABLED = 'on';
  else process.env.PERSONAL_PASS_ENABLED = opts.mode;
  if (opts.price === null) delete process.env.STRIPE_PRICE_PERSONAL_PASS_3M;
  else process.env.STRIPE_PRICE_PERSONAL_PASS_3M = opts.price ?? 'price_pass_3m';
  currentSupabase = fakeSupabase({
    entitlement: opts.entitlement ?? null,
    billing: opts.billing,
    passes: opts.passes,
    signedIn: opts.signedIn,
  });
  funnelRows.length = 0;
  passRows.length = 0;
  sessionsCreated.length = 0;
  try {
    const outcome = await runPassCheckout({
      ...(opts.country ? { country: opts.country } : {}),
      ...('timeZone' in opts ? { timeZone: opts.timeZone } : {}),
      locale: opts.locale,
      experimentArm: opts.experimentArm,
      surface: opts.surface,
    });
    return {
      outcome,
      passRows: [...passRows],
      funnelRows: [...funnelRows],
      sessionsCreated: [...sessionsCreated],
    };
  } finally {
    if (envBefore.mode === undefined) delete process.env.PERSONAL_PASS_ENABLED;
    else process.env.PERSONAL_PASS_ENABLED = envBefore.mode;
    if (envBefore.price === undefined) delete process.env.STRIPE_PRICE_PERSONAL_PASS_3M;
    else process.env.STRIPE_PRICE_PERSONAL_PASS_3M = envBefore.price;
  }
}

test('with the switch off (the default) a pass checkout is refused and nothing is recorded', async () => {
  for (const mode of ['off', '', 'true']) {
    const { outcome, sessionsCreated, passRows: rows } = await passCheckout({ mode });
    assert.equal(outcome.kind, 'error');
    assert.equal(outcome.kind === 'error' && outcome.reason, 'pass_unavailable', JSON.stringify(mode));
    assert.equal(outcome.kind === 'error' && outcome.errorCode, 'pass_unavailable');
    assert.equal(sessionsCreated.length, 0);
    assert.equal(rows.length, 0);
  }
});

test('a Free user gets a payment-mode Checkout for the one-time price, never discounted', async () => {
  const { outcome, sessionsCreated, passRows: rows, funnelRows: subscriptionRows } = await passCheckout({
    experimentArm: 'treatment',
    surface: 'checkout_return',
  });
  assert.equal(outcome.kind, 'checkout');
  assert.equal(sessionsCreated.length, 1);
  const params = sessionsCreated[0];
  assert.equal(params.mode, 'payment');
  assert.deepEqual(params.line_items, [{ price: 'price_pass_3m', quantity: 1 }]);
  assert.equal(params.allow_promotion_codes, false);
  // Cards only: a delayed method would complete the session unpaid.
  assert.deepEqual(params.allowed_payment_method_types, ['card']);
  assert.equal('payment_method_configuration' in params, false);
  assert.equal(params.submit_type, 'pay');
  assert.equal(params.client_reference_id, USER_ID);
  assert.equal('subscription_data' in params, false);
  const metadata = {
    user_id: USER_ID,
    workspace_id: WORKSPACE_ID,
    product: 'personal_pass_3m',
    plan_id: 'personal',
    experiment_arm: 'treatment',
    surface: 'checkout_return',
  };
  assert.deepEqual(params.metadata, metadata);
  assert.deepEqual(params.payment_intent_data, { metadata });
  assert.deepEqual(params.invoice_creation, { enabled: true, invoice_data: { metadata } });
  assert.match(String(params.success_url), /\/dashboard\/settings\?pass=started$/);
  assert.deepEqual(rows, [{ stage: 'pass_checkout_started', failure: undefined }]);
  assert.equal(subscriptionRows.length, 0, 'a pass never writes a checkout_started row');
});

test('the hosted page states the end date, that nothing renews, and the 14-day refund', async () => {
  const { sessionsCreated } = await passCheckout({});
  const text = sessionsCreated[0].custom_text as SubmitText;
  assert.match(text.submit.message, /^Paid once\. Personal until /);
  assert.ok(/Nothing renews/.test(text.submit.message));
  assert.match(text.submit.message, /Full refund within 14 days: \[right of withdrawal\]\(http[^)]*\/withdrawal\)/);
  assert.doesNotMatch(text.submit.message, /30 days|trial|save|deal/i);
  assert.doesNotMatch(text.submit.message, /\u2014/);
  // Three months out, in the en-GB short form, e.g. "24 Jan 2027".
  assert.match(text.submit.message, /until \d{1,2} [A-Z][a-z]{2} \d{4}\./);

  const de = (await passCheckout({ locale: 'de' })).sessionsCreated[0];
  assert.equal(de.locale, 'de');
  const deText = de.custom_text as SubmitText;
  assert.match(deText.submit.message, /^Einmalige Zahlung\. Personal bis zum \d{1,2}\. [A-Z][a-zä]+ \d{4}\./);
  assert.match(deText.submit.message, /14 Tagen: \[Widerrufsrecht\]\(http[^)]*\/de\/withdrawal\)/);
});

test('the pass page is in the buyer\'s language too, with the end date in that language\'s own form', async () => {
  for (const locale of TRANSLATED_LOCALES) {
    const deck = LOCALE_DECKS[locale];
    const session = (await passCheckout({ locale })).sessionsCreated[0];
    assert.equal(session.locale, deck.stripe, locale);
    const text = session.custom_text as SubmitText;
    assert.match(text.submit.message, deck.pass, locale);
    assert.match(text.submit.message, new RegExp(`\\b14\\b[^[]*\\[${deck.withdrawal}\\]\\(http[^)]*/${locale}/withdrawal\\)`), locale);
    assert.match(text.submit.message, /hello@mcpemails\.com/, locale);
    assert.match(text.after_submit.message, deck.afterSubmit, locale);
    for (const part of [text.submit.message, text.after_submit.message]) {
      assert.doesNotMatch(part, /—/, locale);
      assert.doesNotMatch(part, /[<>]/, locale);
      assert.doesNotMatch(part, /30 days|30 Tage|30 jours|30 días|30 dias|30日|30 dager|trial|Testphase/i, locale);
    }
    assert.ok(text.submit.message.length <= 1200, locale);
  }
  for (const locale of ['sv', 'zh-CN', 'pt-BR', undefined]) {
    const session = (await passCheckout({ locale })).sessionsCreated[0];
    assert.equal(session.locale, 'en', String(locale));
    assert.match((session.custom_text as SubmitText).submit.message, /^Paid once\. Personal until /, String(locale));
  }
});

test('an entitled subscriber is refused with already_subscribed, in every entitled status', async () => {
  for (const status of ['active', 'trialing', 'past_due', 'unpaid']) {
    const { outcome, sessionsCreated, passRows: rows } = await passCheckout({
      billing: { plan: 'personal', subscription_status: status, stripe_subscription_id: SUBSCRIPTION_ID },
    });
    assert.equal(outcome.kind === 'error' && outcome.reason, 'already_subscribed', status);
    assert.equal(outcome.kind === 'error' && outcome.errorCode, 'already_subscribed');
    assert.equal(outcome.kind === 'error' && outcome.status, 409);
    assert.equal(sessionsCreated.length, 0);
    assert.deepEqual(rows, [{ stage: 'pass_checkout_started', failure: 'subscription_exists' }]);
  }
});

test('a paused subscriber is refused: the subscription resumes and charges again', async () => {
  const { outcome, sessionsCreated, passRows: rows } = await passCheckout({
    billing: { plan: 'free', subscription_status: 'paused', stripe_subscription_id: SUBSCRIPTION_ID },
  });
  assert.equal(outcome.kind === 'error' && outcome.reason, 'plan_change_pending');
  assert.equal(outcome.kind === 'error' && outcome.status, 409);
  assert.equal(outcome.kind === 'error' && outcome.errorCode, 'plan_change_pending');
  assert.equal(sessionsCreated.length, 0);
  assert.deepEqual(rows, [{ stage: 'pass_checkout_started', failure: 'subscription_exists' }]);
});

test('a lapsed subscriber can buy a pass', async () => {
  const { outcome } = await passCheckout({
    billing: { plan: 'free', subscription_status: 'canceled', stripe_subscription_id: SUBSCRIPTION_ID },
  });
  assert.equal(outcome.kind, 'checkout');
});

test('a comped account is refused like every other checkout', async () => {
  const { outcome, sessionsCreated } = await passCheckout({
    entitlement: { kind: 'comped_scale', expires_at: null },
  });
  assert.equal(outcome.kind === 'error' && outcome.reason, 'comped');
  assert.equal(sessionsCreated.length, 0);
});

test('a pass holder can stack one pass, and the page names the later end date', async () => {
  const { outcome, sessionsCreated } = await passCheckout({ passes: [livePass('a', -10, 80)] });
  assert.equal(outcome.kind, 'checkout');
  const text = (sessionsCreated[0].custom_text as SubmitText).submit.message;
  // The stacked pass starts in 80 days and runs three months from then, so its
  // end is at least 160 days away: never the plain three months from today.
  const shown = text.match(/until (\d{1,2} [A-Z][a-z]{2} \d{4})\./)?.[1];
  assert.ok(shown);
  assert.ok(new Date(`${shown} UTC`).getTime() > Date.now() + 160 * DAY_MS, shown);
});

test('a second queued pass is refused', async () => {
  const { outcome, sessionsCreated, passRows: rows } = await passCheckout({
    passes: [livePass('a', -10, 80), livePass('b', 80, 170, 'scheduled')],
  });
  assert.equal(outcome.kind === 'error' && outcome.reason, 'pass_already_queued');
  assert.equal(outcome.kind === 'error' && outcome.errorCode, 'pass_already_queued');
  assert.equal(sessionsCreated.length, 0);
  assert.deepEqual(rows, [{ stage: 'pass_checkout_started', failure: 'conflict' }]);
});

test('an unconfigured pass price is refused and recorded', async () => {
  const { outcome, passRows: rows } = await passCheckout({ price: null });
  assert.equal(outcome.kind === 'error' && outcome.reason, 'price_not_configured');
  assert.deepEqual(rows, [{ stage: 'pass_checkout_started', failure: 'price_not_configured' }]);
});

test('an arm or surface that is not a short token never reaches Stripe as given', async () => {
  const { sessionsCreated } = await passCheckout({ experimentArm: 'x'.repeat(40), surface: '<script>' });
  const metadata = sessionsCreated[0].metadata as Record<string, string>;
  assert.equal(metadata.experiment_arm, 'unknown');
  assert.equal(metadata.surface, 'unknown');
});

test('a pass holder subscribing to Personal yearly is anchored to the pass end, nothing due today', async () => {
  const passes = [livePass('a', -10, 80)];
  const { outcome, sessionsCreated } = await checkout({
    planId: 'personal',
    interval: 'year',
    entitlement: null,
    passes,
  });
  assert.equal(outcome.kind, 'checkout');
  const data = sessionsCreated[0].subscription_data as Record<string, unknown>;
  assert.equal(data.billing_cycle_anchor, Math.floor(Date.parse(passes[0].ends_at) / 1000));
  assert.equal(data.proration_behavior, 'none');
  assert.equal('trial_end' in data, false);
  assert.deepEqual(data.metadata, { user_id: USER_ID });
});

test('the hosted page says charged today, cancel any time, 14-day refund, after the payment obligation', async () => {
  const en = (await checkout({ planId: 'personal', entitlement: null })).sessionsCreated[0];
  const enText = (en.custom_text as SubmitText).submit.message;
  assert.match(
    enText,
    /^By subscribing you agree to pay the price shown, every billing period until you cancel\. Charged today\. Cancel any time\. 14-day refund\. Cancel from your dashboard/,
  );
  const de = (await checkout({ planId: 'personal', entitlement: null, locale: 'de' })).sessionsCreated[0];
  const deText = (de.custom_text as SubmitText).submit.message;
  assert.match(deText, /bis Sie kündigen\. Heute abgebucht\. Jederzeit kündbar\. 14 Tage volle Erstattung\. Kündigen Sie/);
  for (const message of [enText, deText]) {
    assert.ok(message.length <= 1200, 'Stripe caps custom_text.submit at 1200 characters');
    assert.doesNotMatch(message, /30 days|30 Tage|trial|Testphase/i);
  }
});

test('a pass holder anchored to the pass end is told nothing is charged today', async () => {
  const passes = [livePass('a', -10, 80)];
  const { sessionsCreated } = await checkout({ planId: 'personal', interval: 'year', entitlement: null, passes });
  const text = (sessionsCreated[0].custom_text as SubmitText).submit.message;
  assert.match(text, /No charge today\. Cancel any time\. 14-day refund\./);
  assert.doesNotMatch(text, /Charged today/);
});

test('a pass holder asking for monthly Personal before the last month is refused, with no session', async () => {
  const passes = [livePass('a', -10, 80)];
  const { outcome, sessionsCreated } = await checkout({ planId: 'personal', interval: 'month', entitlement: null, passes });
  assert.equal(outcome.kind === 'error' && outcome.reason, 'pass_monthly_not_yet');
  assert.equal(outcome.kind === 'error' && outcome.status, 409);
  assert.equal(outcome.kind === 'error' && outcome.errorCode, 'pass_monthly_not_yet');
  assert.equal(sessionsCreated.length, 0, 'never a trial_end session');
});

test('in the pass last month, monthly Personal is anchored to the pass end', async () => {
  const passes = [livePass('a', -70, 20)];
  const { outcome, sessionsCreated } = await checkout({ planId: 'personal', interval: 'month', entitlement: null, passes });
  assert.equal(outcome.kind, 'checkout');
  const data = sessionsCreated[0].subscription_data as Record<string, unknown>;
  assert.equal(data.billing_cycle_anchor, Math.floor(Date.parse(passes[0].ends_at) / 1000));
  assert.equal(data.proration_behavior, 'none');
  assert.equal('trial_end' in data, false);
});

test('a pass holder buying a higher tier is charged from today', async () => {
  const { sessionsCreated } = await checkout({
    planId: 'solo',
    entitlement: null,
    passes: [livePass('a', -10, 80)],
  });
  const data = sessionsCreated[0].subscription_data as Record<string, unknown>;
  assert.deepEqual(data, { metadata: { user_id: USER_ID } });
});

test('without a pass a Personal subscription is exactly what it was', async () => {
  const { sessionsCreated } = await checkout({ planId: 'personal', entitlement: null });
  assert.deepEqual(sessionsCreated[0].subscription_data, { metadata: { user_id: USER_ID } });
});

test('passSubscriptionStart: anchor inside the first period, nothing past it or for a pass about to end', () => {
  const now = new Date('2027-01-01T00:00:00Z');
  const in20Days = new Date('2027-01-21T00:00:00Z');
  const in80Days = new Date('2027-03-22T00:00:00Z');
  const in30Minutes = new Date('2027-01-01T00:30:00Z');
  const in24Hours = new Date('2027-01-02T00:00:00Z');
  const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

  assert.deepEqual(passSubscriptionStart(in20Days, 'month', now), {
    billing_cycle_anchor: seconds(in20Days),
    proration_behavior: 'none',
  });
  // Past the first monthly period: no trial_end fallback (Stripe calls it a trial).
  assert.equal(passSubscriptionStart(in80Days, 'month', now), null);
  assert.equal(passSubscriptionOpensAt(in20Days, 'month', now), null);
  assert.equal(passSubscriptionOpensAt(in80Days, 'year', now), null);
  assert.equal(passSubscriptionOpensAt(in30Minutes, 'month', now), null);
  // 22 March: monthly opens once a month from the buy date passes the end,
  // at the next UTC midnight after 22 February.
  const opens = passSubscriptionOpensAt(in80Days, 'month', now);
  assert.equal(opens?.toISOString(), '2027-02-23T00:00:00.000Z');
  assert.ok(passSubscriptionStart(in80Days, 'month', opens!), 'and on that day the anchor fits');
  assert.equal(passSubscriptionStart(in80Days, 'month', new Date('2027-02-21T00:00:00Z')), null);
  assert.deepEqual(passSubscriptionStart(in80Days, 'year', now), {
    billing_cycle_anchor: seconds(in80Days),
    proration_behavior: 'none',
  });
  assert.equal(passSubscriptionStart(in30Minutes, 'month', now), null);
  assert.deepEqual(passSubscriptionStart(in24Hours, 'month', now), {
    billing_cycle_anchor: seconds(in24Hours),
    proration_behavior: 'none',
  });
});

// ── A pause or a switch to Personal is booked ─────────────────────────────
//
// Swapping the price in place while a switch to Personal is pending would
// charge a Personal-to-Pro proration for a period already paid at Pro, and
// re-pricing a paused subscription would undo the pause. Both are refused
// with one code the dashboard translates into "use Resume / Keep first".

test('an in-place change is refused while a switch to Personal is pending', async () => {
  currentMetadata = { mcpe_downgrade_effective_at: String(Math.floor(Date.now() / 1000) + 86_400) };
  try {
    const { outcome, subscriptionsUpdated } = await checkout({
      planId: 'pro',
      entitlement: null,
      billing: PERSONAL_SUBSCRIBER,
      confirmChange: true,
    });
    assert.equal(outcome.kind, 'error');
    assert.equal(outcome.kind === 'error' && outcome.reason, 'plan_change_pending');
    assert.equal(outcome.kind === 'error' && outcome.errorCode, 'plan_change_pending');
    assert.equal(outcome.kind === 'error' && outcome.status, 409);
    assert.equal(subscriptionsUpdated.length, 0);
  } finally {
    currentMetadata = {};
  }
});

test('a switch whose date has passed no longer blocks a change', async () => {
  currentMetadata = { mcpe_downgrade_effective_at: String(Math.floor(Date.now() / 1000) - 60) };
  try {
    const { outcome } = await checkout({ planId: 'solo', entitlement: null, billing: PERSONAL_SUBSCRIBER });
    assert.equal(outcome.kind, 'confirmation_required');
  } finally {
    currentMetadata = {};
  }
});

test('a paused subscriber cannot open a second subscription', async () => {
  const { outcome, sessionsCreated } = await checkout({
    planId: 'solo',
    entitlement: null,
    billing: { plan: 'free', subscription_status: 'paused', stripe_subscription_id: 'sub_test_paused' },
  });
  assert.equal(outcome.kind === 'error' && outcome.reason, 'plan_change_pending');
  assert.equal(sessionsCreated.length, 0);
});

// ---------------------------------------------------------------------------
// A failed checkout leaves no empty Stripe customer behind.
// ---------------------------------------------------------------------------

test('a session that fails discards the customer this request created', async () => {
  customerCreatedThisRequest = true;
  sessionCreateThrows = true;
  discardedCustomers.length = 0;
  try {
    const { outcome } = await checkout({ planId: 'personal', entitlement: GRANDFATHERED });
    assert.equal(outcome.kind, 'error');
    assert.equal(discardedCustomers.length, 1);
    assert.equal(discardedCustomers[0][1], 'cus_test_grandfathered');
  } finally {
    customerCreatedThisRequest = false;
    sessionCreateThrows = false;
  }
});

test('a session that fails keeps a customer that existed before the request', async () => {
  customerCreatedThisRequest = false;
  sessionCreateThrows = true;
  discardedCustomers.length = 0;
  try {
    const { outcome } = await checkout({ planId: 'personal', entitlement: GRANDFATHERED });
    assert.equal(outcome.kind, 'error');
    assert.equal(discardedCustomers.length, 0);
  } finally {
    sessionCreateThrows = false;
  }
});

test('a session that succeeds keeps the new customer', async () => {
  customerCreatedThisRequest = true;
  discardedCustomers.length = 0;
  try {
    const { outcome } = await checkout({ planId: 'personal', entitlement: GRANDFATHERED });
    assert.equal(outcome.kind, 'checkout');
    assert.equal(discardedCustomers.length, 0);
  } finally {
    customerCreatedThisRequest = false;
  }
});

// ---------------------------------------------------------------------------
// The Pro price change (2026-12-08): $15 / $144 -> $19 / $182.40 for new
// customers. Everyone subscribed before keeps their generation, including
// across a monthly / yearly switch (retainedPriceGenerationId).
// ---------------------------------------------------------------------------

test('a retained $15 Pro monthly subscriber moving to yearly is swapped to $144, not $182.40', async () => {
  const quote = await checkout({
    planId: 'solo',
    interval: 'year',
    entitlement: null,
    billing: ACTIVE_PRO,
    currentPrice: 'price_solo_month',
  });
  assert.equal(quote.outcome.kind, 'confirmation_required');
  assert.match(JSON.stringify(quote.previewsRequested[0]), /"price_solo_year"/);
  assert.doesNotMatch(JSON.stringify(quote.previewsRequested[0]), /price_solo_year_18240/);

  const confirmed = await checkout({
    planId: 'solo',
    interval: 'year',
    entitlement: null,
    billing: ACTIVE_PRO,
    currentPrice: 'price_solo_month',
    confirmChange: true,
  });
  assert.equal(confirmed.outcome.kind, 'changed');
  assert.deepEqual(confirmed.subscriptionsUpdated[0].items, [
    { id: 'si_test_item', price: 'price_solo_year' },
  ]);
});

test('a new Pro yearly purchase from Personal is sold the $182.40 price', async () => {
  const { outcome, subscriptionsUpdated } = await checkout({
    planId: 'solo',
    interval: 'year',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    confirmChange: true,
  });
  assert.equal(outcome.kind, 'changed');
  assert.deepEqual(subscriptionsUpdated[0].items, [
    { id: 'si_test_item', price: 'price_solo_year_18240' },
  ]);
});

// ---------------------------------------------------------------------------
// Brazil: BRL + Pix (brl.ts, 2026-12-13)
// ---------------------------------------------------------------------------

test('Brazil, BRL switch off: the session is the one every other country gets', async () => {
  BRL_PRICED.clear();
  BRL_PRICED.add('price_personal_month');
  try {
    await withSwitches({}, async () => {
      assert.deepEqual(await sessionFor('BR'), await sessionFor('US'));
    });
  } finally {
    BRL_PRICED.clear();
  }
});

test('Brazil, BRL switch on: BRL, card/Link/Pix, a Pix Automatico mandate, no PMC', async () => {
  BRL_PRICED.clear();
  BRL_PRICED.add('price_personal_month');
  try {
    await withSwitches({ STRIPE_BRL_PRICES: 'true', STRIPE_PMC_ID: 'pmc_test123' }, async () => {
      const params = await sessionFor('BR');
      assert.equal(params.currency, 'brl');
      assert.deepEqual(params.allowed_payment_method_types, ['card', 'link', 'pix']);
      assert.equal('payment_method_configuration' in params, false, 'Stripe refuses both together');
      assert.deepEqual(params.payment_method_options, {
        pix: { mandate_options: { amount: 4900, payment_schedule: 'monthly' } },
      });
      assert.match(String(params.success_url), /&currency=brl$/);
      // Every other country is untouched by the BRL switch.
      const us = await sessionFor('US');
      assert.equal('currency' in us, false);
      assert.equal(us.payment_method_configuration, 'pmc_test123');
      assert.equal('payment_method_options' in us, false);
    });
  } finally {
    BRL_PRICED.clear();
  }
});

test('Brazil, BRL switch on, price without a BRL option: the USD session, never an error', async () => {
  BRL_PRICED.clear();
  await withSwitches({ STRIPE_BRL_PRICES: 'true' }, async () => {
    const params = await sessionFor('BR');
    assert.equal('currency' in params, false);
    assert.equal('allowed_payment_method_types' in params, false);
    assert.equal('payment_method_options' in params, false);
  });
});

test('Brazil, STRIPE_FORCE_USD wins over the BRL switch', async () => {
  BRL_PRICED.clear();
  BRL_PRICED.add('price_personal_month');
  try {
    await withSwitches({ STRIPE_BRL_PRICES: 'true', STRIPE_FORCE_USD: 'true' }, async () => {
      const params = await sessionFor('BR');
      assert.equal(params.currency, 'usd');
      assert.equal('payment_method_options' in params, false);
    });
  } finally {
    BRL_PRICED.clear();
  }
});

test('Brazil: the pass is sold in BRL with card and Pix when its price has a BRL option', async () => {
  BRL_PRICED.clear();
  BRL_PRICED.add('price_pass_3m');
  try {
    await withSwitches({ STRIPE_BRL_PRICES: 'true' }, async () => {
      const br = await passCheckout({ country: 'BR' });
      assert.equal(br.outcome.kind, 'checkout');
      assert.equal(br.sessionsCreated[0].currency, 'brl');
      assert.deepEqual(br.sessionsCreated[0].allowed_payment_method_types, ['card', 'pix']);
      const us = await passCheckout({ country: 'US' });
      assert.equal('currency' in us.sessionsCreated[0], false);
      assert.deepEqual(us.sessionsCreated[0].allowed_payment_method_types, ['card']);
    });
    await withSwitches({}, async () => {
      const off = await passCheckout({ country: 'BR' });
      assert.deepEqual(off.sessionsCreated[0].allowed_payment_method_types, ['card']);
      assert.equal('currency' in off.sessionsCreated[0], false);
    });
  } finally {
    BRL_PRICED.clear();
  }
});

// ---------------------------------------------------------------------------
// Japan: JPY (jpy.ts, 2026-12-13)
// ---------------------------------------------------------------------------

test('Japan, JPY switch off: the session is the one every other country gets', async () => {
  JPY_PRICED.clear();
  JPY_PRICED.add('price_personal_month');
  try {
    await withSwitches({}, async () => {
      assert.deepEqual(await sessionFor('JP'), await sessionFor('US'));
    });
  } finally {
    JPY_PRICED.clear();
  }
});

test('Japan, JPY switch on: JPY, the account PMC kept, success URL marked', async () => {
  JPY_PRICED.clear();
  JPY_PRICED.add('price_personal_month');
  try {
    await withSwitches({ STRIPE_JPY_PRICES: 'true', STRIPE_PMC_ID: 'pmc_test123' }, async () => {
      const params = await sessionFor('JP');
      assert.equal(params.currency, 'jpy');
      assert.equal(params.payment_method_configuration, 'pmc_test123');
      assert.equal('allowed_payment_method_types' in params, false);
      assert.equal('payment_method_options' in params, false);
      assert.match(String(params.success_url), /&currency=jpy$/);
      // Every other country is untouched, Brazil included.
      const us = await sessionFor('US');
      assert.equal('currency' in us, false);
      const br = await sessionFor('BR');
      assert.equal('currency' in br, false);
    });
  } finally {
    JPY_PRICED.clear();
  }
});

test('Japan, JPY switch on, price without a JPY option: the USD session, never an error', async () => {
  JPY_PRICED.clear();
  await withSwitches({ STRIPE_JPY_PRICES: 'true' }, async () => {
    const params = await sessionFor('JP');
    assert.equal('currency' in params, false);
    assert.doesNotMatch(String(params.success_url), /currency=jpy/);
  });
});

test('Japan, STRIPE_FORCE_USD wins over the JPY switch', async () => {
  JPY_PRICED.clear();
  JPY_PRICED.add('price_personal_month');
  try {
    await withSwitches({ STRIPE_JPY_PRICES: 'true', STRIPE_FORCE_USD: 'true' }, async () => {
      assert.equal((await sessionFor('JP')).currency, 'usd');
    });
  } finally {
    JPY_PRICED.clear();
  }
});

test('Japan, staging test country: a Norwegian tester gets the JPY session', async () => {
  JPY_PRICED.clear();
  JPY_PRICED.add('price_personal_month');
  try {
    await withSwitches({ STRIPE_JPY_PRICES: 'true', STRIPE_JPY_TEST_COUNTRIES: 'NO' }, async () => {
      assert.equal((await sessionFor('NO')).currency, 'jpy');
    });
  } finally {
    JPY_PRICED.clear();
  }
});

test('Japan: the pass is sold in JPY, cards only, when its price has a JPY option', async () => {
  JPY_PRICED.clear();
  JPY_PRICED.add('price_pass_3m');
  try {
    await withSwitches({ STRIPE_JPY_PRICES: 'true' }, async () => {
      const jp = await passCheckout({ country: 'JP' });
      assert.equal(jp.outcome.kind, 'checkout');
      assert.equal(jp.sessionsCreated[0].currency, 'jpy');
      assert.deepEqual(jp.sessionsCreated[0].allowed_payment_method_types, ['card']);
      const us = await passCheckout({ country: 'US' });
      assert.equal('currency' in us.sessionsCreated[0], false);
    });
    await withSwitches({}, async () => {
      const off = await passCheckout({ country: 'JP' });
      assert.equal('currency' in off.sessionsCreated[0], false);
    });
  } finally {
    JPY_PRICED.clear();
  }
});

// ---------------------------------------------------------------------------
// India: INR + UPI (inr.ts, 2026-12-13, default off)
// ---------------------------------------------------------------------------

test('India, INR switch off: the session is the one every other country gets', async () => {
  INR_PRICED.clear();
  INR_PRICED.add('price_personal_month');
  try {
    await withSwitches({}, async () => {
      assert.deepEqual(await sessionFor('IN'), await sessionFor('US'));
    });
  } finally {
    INR_PRICED.clear();
  }
});

test('India, INR switch on: INR, card/Link/UPI, a UPI AutoPay mandate, no PMC', async () => {
  INR_PRICED.clear();
  INR_PRICED.add('price_personal_month');
  try {
    await withSwitches({ STRIPE_INR_PRICES: 'true', STRIPE_PMC_ID: 'pmc_test123' }, async () => {
      const params = await sessionFor('IN');
      assert.equal(params.currency, 'inr');
      assert.deepEqual(params.allowed_payment_method_types, ['card', 'link', 'upi']);
      assert.equal('payment_method_configuration' in params, false);
      assert.deepEqual(params.payment_method_options, {
        upi: { mandate_options: { amount: 49900, amount_type: 'maximum' } },
      });
      assert.match(String(params.success_url), /&currency=inr$/);
      const us = await sessionFor('US');
      assert.equal('currency' in us, false);
      assert.equal(us.payment_method_configuration, 'pmc_test123');
    });
  } finally {
    INR_PRICED.clear();
  }
});

test('India, INR switch on, price without an INR option: the USD session', async () => {
  INR_PRICED.clear();
  await withSwitches({ STRIPE_INR_PRICES: 'true' }, async () => {
    const params = await sessionFor('IN');
    assert.equal('currency' in params, false);
    assert.equal('payment_method_options' in params, false);
  });
});

test('India, STRIPE_FORCE_USD wins over the INR switch', async () => {
  INR_PRICED.clear();
  INR_PRICED.add('price_personal_month');
  try {
    await withSwitches({ STRIPE_INR_PRICES: 'true', STRIPE_FORCE_USD: 'true' }, async () => {
      const params = await sessionFor('IN');
      assert.equal(params.currency, 'usd');
      assert.equal('payment_method_options' in params, false);
    });
  } finally {
    INR_PRICED.clear();
  }
});

test('India: the pass is sold in INR with card and UPI when its price has an INR option', async () => {
  INR_PRICED.clear();
  INR_PRICED.add('price_pass_3m');
  try {
    await withSwitches({ STRIPE_INR_PRICES: 'true' }, async () => {
      const ind = await passCheckout({ country: 'IN' });
      assert.equal(ind.outcome.kind, 'checkout');
      assert.equal(ind.sessionsCreated[0].currency, 'inr');
      assert.deepEqual(ind.sessionsCreated[0].allowed_payment_method_types, ['card', 'upi']);
    });
    await withSwitches({}, async () => {
      const off = await passCheckout({ country: 'IN' });
      assert.deepEqual(off.sessionsCreated[0].allowed_payment_method_types, ['card']);
      assert.equal('currency' in off.sessionsCreated[0], false);
    });
  } finally {
    INR_PRICED.clear();
  }
});

// ---------------------------------------------------------------------------
// Mainland China: the pass with Alipay and WeChat Pay (china-wallets.ts,
// 2026-12-26, default off)
// ---------------------------------------------------------------------------

/** One pass session as sent to Stripe, serialised: same keys, order and values. */
async function passSessionJson(opts: Parameters<typeof passCheckout>[0]): Promise<string> {
  const { outcome, sessionsCreated } = await passCheckout(opts);
  assert.equal(outcome.kind, 'checkout');
  assert.equal(sessionsCreated.length, 1);
  return JSON.stringify(sessionsCreated[0]);
}

test('China, wallet switch off: the pass session is byte for byte the one from before', async () => {
  const buyer = { experimentArm: 'pass', surface: 'cap_banner', locale: 'zh' };
  for (const value of [undefined, 'off', '', 'true', 'on', 'eur', 'wechat_pay']) {
    await withSwitches({ ...(value === undefined ? {} : { STRIPE_CHINA_WALLETS: value }) }, async () => {
      const before = await passSessionJson({ ...buyer, country: 'US' });
      assert.equal(await passSessionJson({ ...buyer, country: 'CN' }), before, String(value));
      assert.equal(await passSessionJson({ ...buyer, country: 'CN', timeZone: 'Asia/Shanghai' }), before, String(value));
    });
  }
  // And what that session is, key by key, as it was before the wallets.
  await withSwitches({}, async () => {
    const { sessionsCreated } = await passCheckout({ ...buyer, country: 'CN', timeZone: 'Asia/Shanghai' });
    const { custom_text: customText, success_url: success, cancel_url: cancel, ...rest } = sessionsCreated[0];
    const metadata = {
      user_id: USER_ID,
      workspace_id: WORKSPACE_ID,
      product: 'personal_pass_3m',
      plan_id: 'personal',
      experiment_arm: 'pass',
      surface: 'cap_banner',
    };
    assert.deepEqual(rest, {
      mode: 'payment',
      customer: 'cus_test_grandfathered',
      client_reference_id: USER_ID,
      line_items: [{ price: 'price_pass_3m', quantity: 1 }],
      allow_promotion_codes: false,
      allowed_payment_method_types: ['card'],
      billing_address_collection: 'auto',
      adaptive_pricing: { enabled: true },
      locale: 'zh',
      submit_type: 'pay',
      invoice_creation: { enabled: true, invoice_data: { metadata } },
      tax_id_collection: { enabled: true },
      customer_update: { name: 'auto', address: 'auto' },
      payment_intent_data: { metadata },
      metadata,
    });
    assert.ok(customText && success && cancel);
  });
});

test('China, usd: the $29 session with Alipay beside the card, held in dollars, and the arm china', async () => {
  await withSwitches({ STRIPE_CHINA_WALLETS: 'usd' }, async () => {
    const ordinary = JSON.parse(await passSessionJson({ country: 'US', experimentArm: 'pass', surface: 'cap_banner' }));
    const china = JSON.parse(await passSessionJson({ country: 'CN', experimentArm: 'pass', surface: 'cap_banner' }));
    assert.deepEqual(china.allowed_payment_method_types, ['card', 'alipay']);
    assert.deepEqual(china.line_items, [{ price: 'price_pass_3m', quantity: 1 }]);
    for (const metadata of [china.metadata, china.payment_intent_data.metadata, china.invoice_creation.invoice_data.metadata]) {
      assert.equal(metadata.experiment_arm, 'china');
      assert.equal(metadata.surface, 'cap_banner');
    }
    // Nothing else differs.
    const arm = { ...ordinary.metadata, experiment_arm: 'china' };
    assert.deepEqual(china, {
      ...ordinary,
      currency: 'usd',
      adaptive_pricing: { enabled: false },
      allowed_payment_method_types: ['card', 'alipay'],
      metadata: arm,
      payment_intent_data: { metadata: arm },
      invoice_creation: { enabled: true, invoice_data: { metadata: arm } },
    });
  });
});

test('China, cny: CNY 199 on the pass product, both wallets, no adaptive pricing', async () => {
  await withSwitches({ STRIPE_CHINA_WALLETS: 'cny' }, async () => {
    const { outcome, sessionsCreated, passRows: rows } = await passCheckout({ country: 'CN', surface: 'inbox_cap' });
    assert.equal(outcome.kind, 'checkout');
    assert.equal(sessionsCreated.length, 1);
    const params = sessionsCreated[0];
    assert.equal(params.mode, 'payment');
    assert.deepEqual(params.line_items, [
      { price_data: { currency: 'cny', unit_amount: 19900, product: 'prod_of_price_pass_3m' }, quantity: 1 },
    ]);
    assert.deepEqual(params.allowed_payment_method_types, ['card', 'alipay', 'wechat_pay']);
    assert.deepEqual(params.payment_method_options, { wechat_pay: { client: 'web' } });
    assert.deepEqual(params.adaptive_pricing, { enabled: false });
    // `allowed_payment_method_types` cannot be combined with a configuration.
    assert.equal('payment_method_configuration' in params, false);
    assert.equal(params.currency, 'cny');
    assert.equal((params.metadata as Record<string, string>).experiment_arm, 'china');
    assert.deepEqual(rows, [{ stage: 'pass_checkout_started', failure: undefined }]);
  });
});

test('China, wechat: the cny session with WeChat Pay and no Alipay', async () => {
  const sessionIn = async (mode: string) =>
    JSON.parse(await withSwitches({ STRIPE_CHINA_WALLETS: mode }, () => passSessionJson({ country: 'CN', surface: 'inbox_cap' })));
  const wechat = await sessionIn('wechat');
  assert.deepEqual(wechat.allowed_payment_method_types, ['card', 'wechat_pay']);
  assert.deepEqual(wechat.line_items, [
    { price_data: { currency: 'cny', unit_amount: 19900, product: 'prod_of_price_pass_3m' }, quantity: 1 },
  ]);
  assert.deepEqual(wechat.payment_method_options, { wechat_pay: { client: 'web' } });
  assert.deepEqual(wechat.adaptive_pricing, { enabled: false });
  assert.equal(wechat.metadata.experiment_arm, 'china');
  assert.doesNotMatch(JSON.stringify(wechat), /alipay/i);
  // Turning the switch on to cny adds Alipay and changes nothing else.
  assert.deepEqual({ ...wechat, allowed_payment_method_types: ['card', 'alipay', 'wechat_pay'] }, await sessionIn('cny'));
});

test('China: the time zone alone is enough, and only a mainland one', async () => {
  await withSwitches({ STRIPE_CHINA_WALLETS: 'cny' }, async () => {
    const vpn = await passCheckout({ country: 'US', timeZone: 'Asia/Urumqi' });
    assert.deepEqual(vpn.sessionsCreated[0].allowed_payment_method_types, ['card', 'alipay', 'wechat_pay']);
    const ordinary = await passSessionJson({ country: 'US' });
    for (const timeZone of ['Asia/Hong_Kong', 'Asia/Taipei', 'Asia/Singapore', 'Asia/Shanghai<', '', 8]) {
      assert.equal(await passSessionJson({ country: 'US', timeZone }), ordinary, String(timeZone));
    }
    for (const country of ['HK', 'MO', 'TW', 'SG']) {
      assert.equal(await passSessionJson({ country }), ordinary, country);
    }
  });
});

test('China wins over the currency of the country a VPN ends in, also in the fallback', async () => {
  for (const [country, priced, priceSwitch] of [
    ['BR', BRL_PRICED, 'STRIPE_BRL_PRICES'],
    ['DE', EUR_PRICED, 'STRIPE_EUR_PRICES'],
  ] as const) {
    priced.clear();
    priced.add('price_pass_3m');
    const buyer = { country, timeZone: 'Asia/Shanghai' };
    try {
      for (const [mode, currency] of [['usd', 'usd'], ['wechat', 'cny'], ['cny', 'cny']]) {
        await withSwitches({ STRIPE_CHINA_WALLETS: mode, [priceSwitch]: 'true' }, async () => {
          // Stripe refuses a price in yuan in a session that names another currency.
          assert.equal((await passCheckout(buyer)).sessionsCreated[0].currency, currency, `${country} ${mode}`);

          activeMethods = { methods: ['card', 'pix'], inactive: 'refused' };
          const { result } = await captureLogs(() => passCheckout(buyer));
          activeMethods = null;
          assert.equal('currency' in result.sessionsCreated[0], false, `${country} ${mode}: the fallback is USD`);
          assert.deepEqual(result.sessionsCreated[0].allowed_payment_method_types, ['card']);
        });
      }
    } finally {
      priced.clear();
      activeMethods = null;
    }
  }
});

test('China, a wallet not active and Stripe refuses: the card-only USD session, and a clear log', async () => {
  activeMethods = { methods: ['card'], inactive: 'refused' };
  try {
    for (const mode of ['usd', 'wechat', 'cny']) {
      await withSwitches({ STRIPE_CHINA_WALLETS: mode }, async () => {
        const { result, logs } = await captureLogs(() => passCheckout({ country: 'CN' }));
        assert.equal(result.outcome.kind, 'checkout', mode);
        assert.equal(result.sessionsCreated.length, 1);
        const params = result.sessionsCreated[0];
        assert.deepEqual(params.line_items, [{ price: 'price_pass_3m', quantity: 1 }]);
        assert.deepEqual(params.allowed_payment_method_types, ['card']);
        assert.equal('payment_method_options' in params, false);
        assert.deepEqual(params.adaptive_pricing, { enabled: true });
        assert.deepEqual(result.passRows, [{ stage: 'pass_checkout_started', failure: undefined }]);
        assert.equal(logs.length, 1);
        assert.match(logs[0], new RegExp(`STRIPE_CHINA_WALLETS=${mode}, but Stripe refused the wallet session`));
        assert.match(logs[0], /card-only USD session/);
        assert.match(logs[0], /not activated for your account/);
      });
    }
  } finally {
    activeMethods = null;
  }
});

test('China, a wallet Stripe quietly leaves out: the session stands and the log names it', async () => {
  activeMethods = { methods: ['card', 'alipay'], inactive: 'dropped' };
  try {
    await withSwitches({ STRIPE_CHINA_WALLETS: 'cny' }, async () => {
      const { result, logs } = await captureLogs(() => passCheckout({ country: 'CN' }));
      assert.equal(result.sessionsCreated.length, 1);
      assert.equal(result.outcome.kind, 'checkout');
      assert.equal(logs.length, 1);
      assert.match(logs[0], /does not offer wechat_pay/);
    });
    await withSwitches({ STRIPE_CHINA_WALLETS: 'usd' }, async () => {
      const { logs } = await captureLogs(() => passCheckout({ country: 'CN' }));
      assert.deepEqual(logs, []);
    });
  } finally {
    activeMethods = null;
  }
});

test('China, Alipay not approved yet: wechat sells the pass without a complaint, cny would not', async () => {
  try {
    for (const inactive of ['refused', 'dropped'] as const) {
      activeMethods = { methods: ['card', 'wechat_pay'], inactive };
      const inMode = (mode: string) =>
        withSwitches({ STRIPE_CHINA_WALLETS: mode }, () => captureLogs(() => passCheckout({ country: 'CN' })));

      const wechat = await inMode('wechat');
      assert.deepEqual(wechat.logs, [], inactive);
      assert.deepEqual(wechat.result.sessionsCreated[0].allowed_payment_method_types, ['card', 'wechat_pay']);

      const cny = await inMode('cny');
      assert.equal(cny.result.outcome.kind, 'checkout');
      assert.equal(cny.logs.length, 1);
      assert.match(cny.logs[0], inactive === 'refused' ? /refused the wallet session/ : /does not offer alipay\./);
    }
  } finally {
    activeMethods = null;
  }
});

test('China, Stripe down: one failure, recorded like any other', async () => {
  sessionCreateThrows = true;
  try {
    await withSwitches({ STRIPE_CHINA_WALLETS: 'cny' }, async () => {
      const { result } = await captureLogs(() => passCheckout({ country: 'CN' }));
      assert.equal(result.outcome.kind === 'error' && result.outcome.reason, 'stripe_session_failed');
      assert.deepEqual(result.passRows, [{ stage: 'pass_checkout_started', failure: 'stripe_error' }]);
    });
  } finally {
    sessionCreateThrows = false;
  }
});

test('China, STRIPE_FORCE_USD turns cny into the $29 price with Alipay', async () => {
  await withSwitches({ STRIPE_CHINA_WALLETS: 'cny', STRIPE_FORCE_USD: 'true' }, async () => {
    const { sessionsCreated } = await passCheckout({ country: 'CN' });
    assert.deepEqual(sessionsCreated[0].line_items, [{ price: 'price_pass_3m', quantity: 1 }]);
    assert.deepEqual(sessionsCreated[0].allowed_payment_method_types, ['card', 'alipay']);
  });
});

test('China, STRIPE_FORCE_USD turns wechat off: the session is byte for byte the one without the switch', async () => {
  const buyer = { country: 'CN', timeZone: 'Asia/Shanghai', experimentArm: 'pass', surface: 'cap_banner', locale: 'zh' };
  const off = await withSwitches({ STRIPE_FORCE_USD: 'true' }, () => passSessionJson(buyer));
  const wechat = await withSwitches({ STRIPE_CHINA_WALLETS: 'wechat', STRIPE_FORCE_USD: 'true' }, () => passSessionJson(buyer));
  assert.equal(wechat, off);
});

test('China: a staging test country gets the wallets, and the pass switch still wins', async () => {
  await withSwitches({ STRIPE_CHINA_WALLETS: 'cny', STRIPE_CHINA_WALLETS_TEST_COUNTRIES: 'no' }, async () => {
    const tester = await passCheckout({ country: 'NO' });
    assert.deepEqual(tester.sessionsCreated[0].allowed_payment_method_types, ['card', 'alipay', 'wechat_pay']);
    const off = await passCheckout({ country: 'CN', mode: 'off' });
    assert.equal(off.outcome.kind === 'error' && off.outcome.reason, 'pass_unavailable');
    assert.equal(off.sessionsCreated.length, 0);
  });
});

test('China: subscriptions stay exactly what they were, cards and all', async () => {
  await withSwitches({}, async () => {
    const off = await sessionFor('CN');
    await withSwitches({ STRIPE_CHINA_WALLETS: 'cny' }, async () => {
      assert.deepEqual(await sessionFor('CN'), off);
    });
  });
});

test('China: a pass holder pays the same way again, stacked on the pass they hold', async () => {
  await withSwitches({ STRIPE_CHINA_WALLETS: 'cny' }, async () => {
    const { outcome, sessionsCreated } = await passCheckout({
      country: 'US',
      timeZone: 'Asia/Shanghai',
      experimentArm: 'china',
      surface: 'pass_reminder',
      passes: [livePass('a', -85, 5)],
    });
    assert.equal(outcome.kind, 'checkout');
    assert.deepEqual(sessionsCreated[0].allowed_payment_method_types, ['card', 'alipay', 'wechat_pay']);
  });
});

// ---------------------------------------------------------------------------
// MCPE-S9BRK6 (2026-12-17). A monthly Personal subscriber with a "switch to
// Free" booked for the period end was quoted Pro yearly with the OLD monthly
// renewal date, which read as a second full charge five days later. Paying
// would also have kept the booked cancel: Stripe moves it to the new period
// end, so the yearly plan would have stopped instead of renewing.
// ---------------------------------------------------------------------------

test('renewalAfterChange: the new price\'s own line decides the renewal, not the old period', async () => {
  const { renewalAfterChange } = await import('./checkout-core.ts');
  const lines = [
    { amount: -161, period: { end: 1797971785 }, pricing: { price_details: { price: 'price_old' } } },
    { amount: 15459, period: { end: 1824237385 }, pricing: { price_details: { price: 'price_new' } } },
  ];
  assert.equal(renewalAfterChange(lines, 'price_new', 1797971785), 1824237385);
  // No line names the price (an older API shape): the latest charged line.
  assert.equal(renewalAfterChange(lines, 'price_other', 1797971785), 1824237385);
  // Nothing charged at all: the subscription's own period end.
  assert.equal(renewalAfterChange([lines[0]], 'price_new', 1797971785), 1797971785);
});

test('a paid plan change clears a booked switch to Free', async () => {
  currentCancelAt = 1_760_000_000;
  try {
    const { outcome, subscriptionsUpdated } = await checkout({
      planId: 'solo',
      entitlement: null,
      billing: PERSONAL_SUBSCRIBER,
      confirmChange: true,
    });
    assert.equal(outcome.kind, 'changed');
    assert.equal(subscriptionsUpdated.length, 2);
    assert.equal(subscriptionsUpdated[1].cancel_at, '');
    assert.deepEqual(subscriptionsUpdated[1].metadata, { mcpe_switch_free: '' });
  } finally {
    currentCancelAt = null;
  }
});

test('a held (unpaid) plan change leaves the booked cancel alone', async () => {
  currentCancelAt = 1_760_000_000;
  try {
    const { subscriptionsUpdated } = await checkout({
      swap: 'pending',
      planId: 'solo',
      entitlement: null,
      billing: PERSONAL_SUBSCRIBER,
      confirmChange: true,
    });
    assert.equal(subscriptionsUpdated.length, 1);
  } finally {
    currentCancelAt = null;
  }
});

test('without a booked cancel the swap is the only update', async () => {
  const { subscriptionsUpdated } = await checkout({
    planId: 'solo',
    entitlement: null,
    billing: PERSONAL_SUBSCRIBER,
    confirmChange: true,
  });
  assert.equal(subscriptionsUpdated.length, 1);
});

test('a rupee subscriber is quoted the rupee renewal, and none when the price has no rupees', async () => {
  const ask = () => checkout({ planId: 'personal', interval: 'year', entitlement: null, billing: PERSONAL_SUBSCRIBER, currentPrice: 'price_personal_month' });
  previewCurrency = 'inr';
  INR_PRICED.clear();
  INR_PRICED.add('price_personal_year');
  try {
    const { outcome } = await ask();
    assert.equal(outcome.kind === 'confirmation_required' && outcome.preview?.recurringCents, 49900);
    INR_PRICED.clear();
    BRL_PRICED.add('price_personal_year');
    const { outcome: unpriced } = await ask();
    assert.equal(unpriced.kind === 'confirmation_required' && unpriced.preview?.recurringCents, 0);
    assert.equal(unpriced.kind === 'confirmation_required' && unpriced.preview?.amountDueNowCents, 1041);
  } finally {
    previewCurrency = 'usd';
    INR_PRICED.clear();
    BRL_PRICED.delete('price_personal_year');
  }
});
