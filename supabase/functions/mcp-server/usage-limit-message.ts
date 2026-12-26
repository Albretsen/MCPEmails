// ---------------------------------------------------------------------------
// The words a workspace sees when an action is refused for want of allowance.
//
// Read this first: there are TWO different limits behind one function, and
// the text must say which one the reader hit.
//
//   Free    150 billable email actions per UTC calendar month, the first 7
//           days after signup uncounted (docs/PLAN-free-action-cap-150.md,
//           decision 2026-09-12). This IS a plan limit, it is printed on the
//           pricing page, and the Personal plan removes it. Saying so is a
//           true statement about the product, and the one thing the person
//           behind the agent needs to know.
//
//   Paid    a silent abuse ceiling set far above anything a real account does
//           (25k / 100k / 500k per period). Nothing sells or upsells against
//           it, because no plan raises it; the remedy is a human. That text is
//           unchanged from the 2026-08-19 repricing, and the assertions that
//           keep it from growing back into a paywall still stand for these
//           plans.
//
// Workspaces from before the Free allowance launched are exempt and never
// reach this file; neither does anything in its first week.
//
// The transport reasoning below predates both and still holds. Until it was
// fixed, this text was four words long: the server returned a JSON-RPC
// protocol error, `-32029 Usage limit reached`, with the cap, the reset date
// and the link tucked into `error.data`. The reference MCP SDK renders a
// protocol error as the string `MCP error ${code}: ${message}` and hangs
// `data` off a separate property that hosts routinely drop, so the model was
// handed four words and improvised the rest. The user got an apology and a
// guess.
//
// The MCP specification draws the line this file sits on. Tool EXECUTION errors
// (business logic: quota exhausted, upstream refused) are returned as a normal
// result with `isError: true`, because clients SHOULD hand those to the model,
// which can then act on them. Protocol errors are for malformed or
// unroutable requests, and clients only MAY forward those. Running out of
// allowance is the textbook execution error, so the text below travels in
// `content[0].text` where the model reads it like any other tool output.
//
// Kept in its own module for the same reason as text-safety.ts: it is a pure
// function of its arguments and is worth testing without booting the server.
// ---------------------------------------------------------------------------

import { PERSONAL_PRICE_USD, type PersonalPrice } from "./plan-price.ts";

/**
 * Customer-facing plan names.
 *
 * The internal plan ids have never matched the pricing page and drifted twice:
 * `solo` was sold as Solo, then Agent, and is now Pro; `pro` was Team, then
 * Scale, then Team again, and is Business since 2026-10-19. `personal` is the lone id that matches the name it
 * is sold under, which makes it the easy one to mis-read the others against. A
 * message a person reads has to use the name printed on the pricing page.
 * Mirror of `planDisplayName` in apps/web/src/lib/stripe/plans.ts.
 */
export const PLAN_DISPLAY_NAMES: Record<string, string> = {
  free: "Free",
  personal: "Personal",
  solo: "Pro",
  pro: "Business",
};

/**
 * Where a PAID workspace goes when the ceiling was wrong for it.
 *
 * A support address, not a pricing page. The paid ceiling is a fair-use
 * backstop, so the only correct remedy is a human raising it, and pointing at
 * /pricing would both mislead (paying more does not buy actions) and waste
 * the trip.
 */
export const USAGE_LIMIT_SUPPORT_EMAIL = "support@mcpemails.com";

/**
 * Days after signup during which a Free workspace's actions are not counted.
 * Mirrors `free_action_grace_ends_at()` (migration 20261017160000;
 * workspaces created before 2026-10-17 16:00 UTC keep 7 days) and `FREE_ACTION_GRACE_DAYS` in plans.ts. Copy only: the
 * SQL function is what actually decides.
 */
export const FREE_ACTION_GRACE_DAYS = 3;

function annualComparison(price: PersonalPrice): string {
  return `The Personal plan removes the monthly cap for ${price.monthly} or ` +
    `${price.yearly}. Paying yearly saves ${price.saving} compared with 12 monthly payments. `;
}

/** The `from=` tag on the upgrade link, so the funnel can tell this door apart. */
export const FREE_CAP_UPGRADE_PATH = "/pricing?from=usage_cap";

/** Where a Free workspace goes to remove the cap. */
export function freeCapUpgradeUrl(appOrigin: string): string {
  return `${appOrigin}${FREE_CAP_UPGRADE_PATH}`;
}

/**
 * Which wording a plan-limit message uses.
 *
 * `directory` is for clients that reach us through OpenAI's plugin directory
 * (ChatGPT, Codex). Its plugin guidelines let a plugin explain that a plan
 * limit was reached and link to an informational page describing the plans,
 * and forbid displaying subscription plans, quoting their prices or promoting
 * an upgrade. So that wording names no plan to buy and no price, and its one
 * link is the plain pricing page rather than the tagged upgrade door.
 * Everyone else keeps `standard`, which is unchanged.
 *
 * `checkout` is `standard` plus a short-lived link straight to Stripe Checkout
 * for Personal monthly (checkout-link.ts decides who gets it and mints it).
 * It is only ever chosen for a Free workspace's OWNER on a non-OpenAI client,
 * on the refused call itself, and only when a link was actually minted; any
 * failure along the way lands on `standard`. Without a `checkout` argument it
 * renders exactly as `standard`, so a caller cannot produce a refusal that
 * promises a link and carries none.
 */
export type PlanLimitWording = "standard" | "directory" | "checkout";

/**
 * The minted link, as the refusal text prints it. `minutes` is what is LEFT on
 * the link, not its full lifetime: a repeat refusal inside the window hands
 * back the same link (checkout_link_issue), and saying "30 minutes" about a
 * link with 4 left would send someone to an expired page.
 */
export interface CheckoutLinkWording {
  url: string;
  minutes: number;
}

/** The informational page that describes the plans, with no funnel tag. */
export function plansInfoUrl(appOrigin: string): string {
  return `${appOrigin}/pricing`;
}

/**
 * The sentence a per-minute rate-limit refusal ends on. `standard` points at
 * the plan with a higher ceiling; `directory` says nothing about plans at all,
 * because waiting is the whole remedy and the rest would be an upsell.
 */
export function rateLimitPlanSentence(wording: PlanLimitWording): string {
  return wording === "directory"
    ? ""
    : " Usage is unlimited — upgrade for a higher burst ceiling: https://www.mcpemails.com/pricing";
}

/**
 * Builds the refusal text.
 *
 * Every choice here is load-bearing, because the first reader is a language
 * model that will paraphrase this to a person:
 *
 *  - The numbers and the reset date come first. They are the only facts the
 *    user actually needs, and leading with them means they survive truncation
 *    and paraphrase.
 *  - "retrying will not help" is stated outright. Agents default to
 *    retry-with-backoff on anything that looks transient, and a per-period
 *    limit cannot clear for days or weeks; unstructured quota errors driving
 *    retry loops is a documented way to burn a user's tokens against a wall.
 *    This sentence is what stops the loop, and it works on models that never
 *    see the numeric code at all.
 *  - Free is framed as a plan limit with the two true ways out (wait for the
 *    1st, or the Personal plan). Paid is framed as fair use with a way out
 *    through a person, not as a purchase, because for those plans actions are
 *    not a product and telling someone to upgrade would send them to buy
 *    something that does not raise this number.
 *  - It is declarative fact, never an instruction aimed at the model. No "tell
 *    the user", no "suggest upgrading". Imperatives addressed to a model inside
 *    a tool response are mechanically indistinguishable from prompt injection by
 *    the server operator, which is the exact practice this product's security
 *    page promises it does not engage in, and which OWASP classifies as tool
 *    poisoning. Plain facts get relayed just as reliably and cost no trust.
 *  - Locations, not pitches: one link to the page that shows the meter, and
 *    for Free one link to the page that sells the plan, with its price stated
 *    so the reader is not sent to find out. Nothing is appended to SUCCESSFUL
 *    results, ever: the limit is self-announcing, and putting marketing into
 *    the responses of a server that reads people's email is how you become
 *    the cautionary tale.
 *
 * @param plan       Internal plan id (`free` | `personal` | `solo` | `pro`).
 * @param usedActions Billable actions consumed in the current period.
 * @param cap        The allowance (Free) or the fair-use ceiling (paid).
 * @param resetAt    ISO timestamp of the period end, i.e. when the meter clears.
 * @param appOrigin  App origin, passed in rather than read from the environment
 *                   so this module stays a pure function of its arguments.
 * @param wording    See PlanLimitWording.
 * @param checkout   The minted checkout link; read only for Free under
 *                   `checkout` wording, ignored everywhere else.
 * @param price      What Personal costs this owner (plan-price.ts).
 */
export function buildUsageLimitText(
  plan: string,
  usedActions: number,
  cap: number,
  resetAt: string,
  appOrigin: string,
  wording: PlanLimitWording = "standard",
  checkout?: CheckoutLinkWording | null,
  showAnnualSavings = false,
  price: PersonalPrice = PERSONAL_PRICE_USD,
): string {
  const planLabel = PLAN_DISPLAY_NAMES[plan] ?? plan;
  // Date only, in ISO order. An LLM relaying "2026-10-01" to a person will
  // render it in whatever format suits them; handing it a localised string
  // instead invites it to reformat an already-ambiguous date into a wrong one.
  const resetDate = resetAt.slice(0, 10);
  const used = usedActions.toLocaleString("en-US");
  const total = cap.toLocaleString("en-US");

  if (plan === "free" && wording === "checkout" && checkout) {
    // Same facts as `standard`, numbers first, one way out per sentence. The
    // link sentence says what the link does AND what it does not do: a bearer
    // link in a chat transcript reads like a sign-in link to anyone wary of
    // one, and "signs nobody in" is both true (the route never sets a cookie)
    // and the thing a careful model would otherwise hedge about. The "same
    // request succeeds" sentence is what lets the person say "continue" after
    // paying; "nothing from this request was stored" is true (only the tool
    // NAME is kept, on the link row) and answers the obvious worry about a
    // half-done action. Still declarative throughout, for the reasons above.
    const minutes = Math.max(1, Math.round(checkout.minutes));
    return `Monthly allowance reached: ${used} of ${total} email actions used this month on the ${planLabel} plan. ` +
      `The counter resets on ${resetDate}. Until then every email action in this workspace will be refused, ` +
      `so retrying will not help unless the plan changes; this is a plan limit, not a temporary failure. ` +
      `The ${planLabel} plan includes ${total} email actions per calendar month; the first ${FREE_ACTION_GRACE_DAYS} days ` +
      `after signup are not counted. inbox_list and the dashboard keep working. ` +
      (showAnnualSavings
        ? annualComparison(price) + "Monthly checkout opens at "
        : `The Personal plan removes the monthly cap for ${price.monthly}. A checkout page for it opens at `) +
      `${checkout.url} for the next ${minutes} minute${minutes === 1 ? "" : "s"}; ` +
      `the link only opens checkout and signs nobody in. ` +
      `Once Personal is active, the same request succeeds; nothing from this request was stored. ` +
      (showAnnualSavings ? "Annual billing and all plans are at " : "All plans are at ") +
      `${plansInfoUrl(appOrigin)}. ` +
      `The current count is at ${appOrigin}/dashboard/usage.`;
  }

  if (plan === "free") {
    return `Monthly allowance reached: ${used} of ${total} email actions used this month on the ${planLabel} plan. ` +
      `The counter resets on ${resetDate}. Until then every email action in this workspace will be refused, ` +
      `so retrying will not help: this is a plan limit, not a temporary failure. ` +
      `The ${planLabel} plan includes ${total} email actions per calendar month; the first ${FREE_ACTION_GRACE_DAYS} days ` +
      `after signup are not counted. inbox_list and the dashboard keep working. ` +
      (wording === "directory"
        ? `The plans and what each includes are described at ${plansInfoUrl(appOrigin)}. `
        : showAnnualSavings
        ? annualComparison(price) + `Both options are at ${freeCapUpgradeUrl(appOrigin)}. `
        : `The Personal plan removes the monthly cap for ${price.monthly} at ${freeCapUpgradeUrl(appOrigin)}. `) +
      `The current count is at ${appOrigin}/dashboard/usage.`;
  }

  return `Fair-use limit reached: ${used} of ${total} email actions used this period on the ${planLabel} plan. ` +
    `The counter resets on ${resetDate}. Until then every email action in this workspace will be refused, ` +
    `so retrying will not help: this is a fixed limit, not a temporary failure. ` +
    `This limit is an automated safeguard against runaway usage, not a billing tier, and it is set far above ` +
    `normal use. If this workspace has a legitimate reason to run above it, the owner can contact ` +
    `${USAGE_LIMIT_SUPPORT_EMAIL} to have it raised. The current count is at ${appOrigin}/dashboard/usage.`;
}

/** A factual directory refusal. No offer, checkout or instructions to the host. */
export function shortChatGptRefusal(used: number, cap: number, periodEnd: string, origin: string): string {
  const reset = new Date(periodEnd).toISOString().slice(0, 16).replace("T", " ");
  return `This email action was not completed. You've used ${used} of ${cap} monthly email actions.\n\n` +
    `Your allowance resets on ${reset} UTC. Retrying before then won't work with your current allowance.\n\n` +
    `You can still list inboxes and check your usage at ${origin}/dashboard/usage.\n` +
    `Plan information: ${plansInfoUrl(origin)}`;
}
