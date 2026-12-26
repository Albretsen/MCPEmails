import { formatMinorUnits } from '@/lib/money/minor-units';
import { amountOnPrice } from '@/lib/stripe/billed-amount';
import { mailboxCopy } from '@/lib/stripe/mailbox-copy';
import { createHmac } from 'node:crypto';
import type Stripe from 'stripe';
import type { MailboxAddonDeps } from '@/lib/stripe/mailbox-addon';
import { basePlanItem, extraMailboxQuantity, subscriptionBillsInclusive } from '@/lib/stripe/plans';

type Approval = {
  subscription: string;
  from: number;
  quantity: number;
  price: string;
  date: number;
};

type Input = {
  db: MailboxAddonDeps['db'];
  workspaceId: string;
  userId: string;
  target: string;
  /** Set only by the owner approval endpoint after checking membership. */
  forMember?: string;
  language?: string | null;
  token?: string | null;
  stripe?: Pick<Stripe, 'subscriptions' | 'prices' | 'invoices'>;
};

type Result =
  | { approval?: Approval; error?: never; quote?: never }
  | { error: string; approval?: never; quote?: never }
  | { quote: { copy: ReturnType<typeof mailboxCopy>; token: string; due: string; rate: string; renewal: string }; approval?: never; error?: never };


const ttl = 600;

// Bind the exact Stripe preview to the actor and connection. Never send a
// customer, subscription or payment method identifier to the browser.
function sign(payload: unknown) {
  const key = process.env.ENCRYPTION_KEY;
  if (!key) throw new Error('Missing signing key');
  return createHmac('sha256', key).update('mailbox-consent-v1:').update(JSON.stringify(payload)).digest('base64url');
}

export async function mailboxConsent(input: Input): Promise<Result> {
  const copy = mailboxCopy(input.language);
  const unavailable = { error: copy.unavailable };
  try {
    const { db, workspaceId, userId, target, token } = input;
    const workspace = await db.from('workspaces').select('owner_id').eq('id', workspaceId).maybeSingle();
    const owner = workspace.data?.owner_id;
    if (workspace.error || !owner) return unavailable;
    const billing = await db.from('user_billing').select('plan,stripe_subscription_id').eq('user_id', owner).maybeSingle();
    if (billing.error) return unavailable;
    if (billing.data?.plan !== 'pro' || !billing.data.stripe_subscription_id) return {};

    const { countOwnedInboxes, readMailboxAddonState, mailboxAddonItemChanges } = await import('@/lib/stripe/mailbox-addon');
    const count = await countOwnedInboxes(db, owner);
    if (count === null) return unavailable;
    const quantity = extraMailboxQuantity(count + 1);
    if (!quantity) return {};

    const stripe = input.stripe ?? (await import('@/lib/stripe/client')).stripe;
    const sub = await stripe.subscriptions.retrieve(billing.data.stripe_subscription_id);
    const state = readMailboxAddonState(sub);
    if (state.planId !== 'pro' || !state.interval) return unavailable;
    // New private inboxes on a per-person plan do not consume company slots.
    if (state.seatPriced) return {};
    const from = state.addonItem?.quantity ?? 0;
    if (quantity <= from) return {};
    // Only the owner can issue a quote. A teammate may redeem the signed
    // quote stored by the owner, never a token supplied by their browser.
    const redeem = owner !== userId;
    const consent = redeem ? sub.metadata?.mailbox_member_approval : token;
    if (redeem && !consent) return { error: copy.owner };
    if (quantity !== from + 1 || sub.pending_update || sub.pause_collection || sub.status !== 'active') return unavailable;

    const items = mailboxAddonItemChanges({
      targetPlan: 'pro', interval: state.interval, extra: quantity,
      addonItem: state.addonItem, inclusive: subscriptionBillsInclusive(sub),
    });
    const price = items[0]?.price ?? state.addonItem?.priceId;
    const renewal = basePlanItem(sub.items.data)?.current_period_end;
    if (!price || !renewal) return unavailable;
    const now = Math.floor(Date.now() / 1000);
    const issued = Number(consent?.split('.')[0]);
    const date = Number.isSafeInteger(issued) && issued <= now && issued > now - ttl ? issued : now;
    const [preview, rate] = await Promise.all([
      stripe.invoices.createPreview({
        subscription: sub.id,
        subscription_details: { items, proration_behavior: 'always_invoice', proration_date: date },
      }),
      stripe.prices.retrieve(price, { expand: ['currency_options'] }),
    ]);
    // The add-on is a USD price with currency options, so a EUR customer's rate
    // is on the option, not on `rate.currency`.
    const unitAmount = amountOnPrice(rate, preview.currency);
    if (unitAmount == null || !rate.recurring) return unavailable;
    const approval = { subscription: sub.id, from, quantity, price, date };
    const member = redeem ? userId : input.forMember;
    const scope = member ? ['member', member] : target;
    const signature = sign([approval, owner, workspaceId, scope, renewal, preview.amount_due, preview.currency, unitAmount]);
    const expected = date + '.' + signature;
    if (consent === expected) return { approval };
    if (redeem) return { error: copy.owner };

    return { quote: {
      copy, token: expected,
      due: formatMinorUnits(preview.amount_due, preview.currency, copy.locale),
      rate: formatMinorUnits(unitAmount, preview.currency, copy.locale) + ' ' + (rate.recurring.interval === 'year' ? copy.year : copy.month),
      renewal: new Date(renewal * 1000).toLocaleDateString(copy.locale, { timeZone: 'UTC', dateStyle: 'long' }),
    } };
  } catch (error) {
    console.error('[mailbox-consent] preview unavailable', error instanceof Error ? error.name : 'unknown');
    return unavailable;
  }
}

export type MailboxApproval = Approval;
