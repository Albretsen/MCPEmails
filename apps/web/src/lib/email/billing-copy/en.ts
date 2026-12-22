/**
 * English copy for the billing lifecycle emails (src/lib/email/billing-lifecycle.ts).
 *
 * THE SHAPE OF THIS OBJECT IS THE CONTRACT. `BillingCopy` in ./index.ts is
 * derived from it, so every other language must carry exactly these keys.
 * Sentences that name the plan, a date or an amount are functions of those
 * facts, because the word order around them differs per language.
 *
 * `text` holds the plain-text wordings that differ from the HTML ones here
 * (hard line wraps, and a trailing colon before a link on its own line). It is
 * optional in the other languages, which use the same sentence in both parts.
 *
 * RULES. No em dashes, no angle brackets, never "30 days" (the refund window
 * is 14 days), no paid plan's ceiling. The Free allowance is public and is
 * printed from the numbers handed in.
 */

import { CANCEL_REASON_EMAIL_LABELS } from '@/lib/billing/cancel-reasons';
import { daysLeftPhrase, retryWindowPhrase } from '@/lib/billing/retry-window';

const yourPlan = (plan: string | null): string => (plan ? `your ${plan} plan` : 'your plan');
const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const inboxWord = (n: number): string => (n === 1 ? 'inbox' : 'inboxes');

export const en = {
  lang: 'en',

  support: {
    footer: (address: string) =>
      `Something look wrong, or is this a bad time? Reply to this email or write to ${address}. We reply within one business day.`,
    cancelFooter: 'Replies come straight to a person, not a ticket queue. Written by Asgeir, who builds MCPEmails.',
  },

  unsubscribe: {
    reason: 'You are getting this because you had an MCPEmails subscription.',
    label: 'Unsubscribe from these',
    after: 'and you will not hear from us again. Billing and account notices are not affected.',
    separate: 'Billing and account notices are separate and are not affected.',
  },

  common: {
    /**
     * What the composer puts between a label and its value or link, and at the
     * end of a sentence it closes itself. Languages differ: French sets a space
     * before the colon, Japanese uses full-width marks.
     */
    colon: ': ',
    fullStop: '.',
    nothingDeleted:
      'Nothing is deleted either way. Your inbox connections, API keys and settings stay exactly where they are, and reconnecting is one click if you come back.',
    stillRunningToday: 'Your plan is still running today. Nothing has been taken away yet.',
    nothingStopped: 'Nothing has stopped working',
    whenItCloses: 'When it closes',
    updateCard: 'Update the card',
    confirmPayment: 'Confirm the payment',
    openBilling: 'Open billing',
    cancelWithoutSignIn: 'You can also cancel without signing in:',
    plan: 'Plan',
    amount: 'Amount',
    billingResumes: 'Billing resumes',
  },

  consequence: {
    grandfathered: (paidRpm: number, freeRpm: number) =>
      `Your account goes back to Free. Your connected inboxes stay (you are on the permanent grandfathered allowance) and the rate limit drops from ${paidRpm} to ${freeRpm} requests a minute.`,
    standard: (o: { freeInboxes: number; paidInboxes: number | null; rate: { paid: number; free: number } | null }) => {
      const kept = `your agent keeps ${o.freeInboxes} connected ${inboxWord(o.freeInboxes)}`;
      const instead = o.paidInboxes === null ? 'instead of as many as you like' : `instead of ${o.paidInboxes}`;
      const rate = o.rate ? ` and the rate limit drops from ${o.rate.paid} to ${o.rate.free} requests a minute` : '';
      return `Your account goes back to Free: ${kept} ${instead}${rate}.`;
    },
  },

  decline: {
    why: 'Why',
    bankSaid: (reason: string) => `Your bank said: ${reason}.`,
    bankStillSays: (reason: string) => `Your bank is still saying: ${reason}.`,
    codes: {
      insufficient_funds: {
        reason: 'there was not enough in the account',
        fix: 'Topping the account up is usually enough, and the retry will pick it up on its own. If you would rather use a different card, you can swap it here.',
      },
      expired_card: {
        reason: 'the card has expired',
        fix: 'The card needs replacing with the current one. It takes about a minute.',
      },
      incorrect_cvc: {
        reason: 'the security code did not match',
        fix: 'Re-entering the card with the CVC from the back of it fixes this.',
      },
      incorrect_number: {
        reason: 'the card number was not recognised',
        fix: 'Re-entering the card number fixes this.',
      },
      invalid_expiry: {
        reason: 'the expiry date on the card did not match',
        fix: 'Re-entering the card with the correct expiry fixes this.',
      },
      authentication_required: {
        reason: 'they want you to confirm this one personally',
        fix: 'Your bank needs you to approve the charge, usually in their app or by SMS. Starting the payment again from the link below will trigger that prompt.',
      },
      card_not_supported: {
        reason: 'this card cannot be used for a recurring subscription',
        fix: 'Another card, or a card from a different issuer, will work. Some prepaid and virtual cards refuse subscriptions outright.',
      },
      currency_usd: {
        reason: 'the card cannot be charged in US dollars',
        fix: 'A card that accepts USD will work. Most do, but some regional cards do not.',
      },
      currency_eur: {
        reason: 'the card cannot be charged in euros',
        fix: 'A card that accepts EUR will work. Most do, but some regional cards do not.',
      },
      spending_limit: {
        reason: 'the card has hit a spending limit',
        fix: 'The limit usually resets on its own, and the retry will pick it up. A different card works immediately.',
      },
      no_reason: {
        reason: 'they declined it without giving a reason',
        fix: 'This one is worth a call to your bank, because we cannot see anything more than you can. A different card will also work.',
      },
      try_again: {
        reason: 'to try again shortly',
        fix: 'This one often clears itself on the next retry, so you may not need to do anything at all.',
      },
      // Neutral by design: never tell a reader their card is lost or stolen.
      unusable_card: {
        reason: 'this card can no longer be charged',
        fix: 'A different card will work.',
      },
    },
  },

  /** A renewal the bank wants approved (SCA / 3DS): dunning_1, _3 and _7. */
  confirm: {
    d1: {
      subject: 'Confirm your MCPEmails payment with your bank',
      title: 'Confirm your payment with your bank',
      lead: (plan: string | null, amount: string | null) =>
        amount
          ? `Your bank asked you to approve the ${amount} renewal for ${yourPlan(plan)} before it goes through. Nothing is wrong with the card.`
          : `Your bank asked you to approve the renewal for ${yourPlan(plan)} before it goes through. Nothing is wrong with the card.`,
      running:
        'Your plan is still running and your agent has not lost anything. We keep paid access on while the payment waits for you, so there is no rush in the next hour.',
      whyHeading: 'Why it needs you',
      why: 'Automatic retries cannot confirm a payment for you, so this one needs one tap from you. Your bank usually asks in their app or by SMS. If it is never confirmed, the subscription closes.',
      howHeading: 'Confirm it in about a minute',
      how: 'Open the payment and approve it when your bank asks. You do not need to tell us.',
      stop: 'And if you meant to stop, you do not have to do anything or reply to this. Leave it and it closes itself.',
    },
    d3: {
      subject: "Your MCPEmails payment still needs your bank's approval",
      title: 'Your payment still needs your approval',
      lead: (plan: string | null, amount: string | null) =>
        amount
          ? `Three days on, the ${amount} for ${yourPlan(plan)} is still waiting for you to approve it with your bank.`
          : `Three days on, the renewal for ${yourPlan(plan)} is still waiting for you to approve it with your bank.`,
      running:
        'Your plan is still running. We do not cut access off while a payment is waiting, but the automatic retries cannot approve it for you.',
      fixLine: 'Approving it with your bank is the whole fix:',
      stop: 'If you would rather stop paying for this, that is a completely fine answer and you can ignore this. It closes on its own.',
    },
    d7: {
      subject: 'Your MCPEmails payment is still waiting for your approval',
      title: 'Your payment is still waiting for you',
      lead: (plan: string | null) =>
        `It has been a week since your bank asked you to approve the renewal for ${yourPlan(plan)}. The automatic retries cannot approve it for you, and if it stays unconfirmed the subscription closes.`,
      fixLine: 'One approval with your bank ends this:',
    },
  },

  /** dunning_14 on its scheduled day, while the plan still runs. */
  finalNotice: {
    subject: 'Last reminder about your MCPEmails payment',
    subjectConfirm: 'Last reminder: your MCPEmails payment still needs your approval',
    title: 'Last reminder about your payment',
    lead: (plan: string | null, daysLeft: number) =>
      `This is the last reminder about the declined card on ${yourPlan(plan)}. The retries end in ${daysLeftPhrase(daysLeft)}, and if none of them goes through, the subscription closes.`,
    leadConfirm: (plan: string | null, daysLeft: number) =>
      `This is the last reminder about the renewal for ${yourPlan(plan)}, which is still waiting for your bank's approval. If it is not approved, the subscription closes in ${daysLeftPhrase(daysLeft)}.`,
    fix: 'One card update ends this, and the next retry picks it up on its own:',
    fixConfirm: 'One approval with your bank ends this:',
    stop: 'If you meant to stop, you do not have to do anything. Leave it and it closes itself.',
  },

  restart: {
    subject: (plan: string | null) => (plan ? `Your MCPEmails ${plan} plan has ended` : 'Your MCPEmails plan has ended'),
    title: 'Your plan has ended',
    lead: (plan: string | null) =>
      `${plan ? `Your ${plan} plan` : 'Your MCPEmails plan'} has ended because the card payment for it did not go through, even after the automatic retries.`,
    free: 'Your account is on Free now. You can keep using it there.',
    priceKept: (amount: string, interval: 'month' | 'year') =>
      `If you want the plan back, this link restarts it at the price you had, ${amount} ${interval === 'year' ? 'a year' : 'a month'}. It takes about a minute, and you can use a different card.`,
    priceKeptNoAmount:
      'If you want the plan back, this link restarts it at the price you had. It takes about a minute, and you can use a different card.',
    priceShown:
      'If you want the plan back, this link restarts it. The checkout page shows the price before you pay, and you can use a different card.',
    noAction: 'If you do not want it back, there is nothing to do.',
    cta: (plan: string | null) => (plan ? `Restart ${plan}` : 'Restart the plan'),
  },

  planEnding: {
    subject: (plan: string | null, endsOn: string) =>
      plan ? `Your MCPEmails ${plan} plan ends on ${endsOn}` : `Your MCPEmails plan ends on ${endsOn}`,
    title: (endsOn: string) => `Your plan ends on ${endsOn}`,
    lead: (plan: string | null, endsOn: string) =>
      `${capitalise(yourPlan(plan))} ends on ${endsOn}, as you scheduled. Until then everything keeps working as it does today.`,
    backToFree: 'After that your account goes back to Free.',
    allowance: (actions: number) => `Free includes ${actions} email actions a month.`,
    keepText: 'To keep your plan, one click on your billing page removes the scheduled end:',
    pauseText: 'Or pause it for up to 3 months instead. Billing then resumes on its own after the pause:',
    nothingToDo: 'If ending it is what you want, there is nothing to do.',
    endsOnLabel: 'Ends on',
    keepCta: 'Keep my plan',
    pauseLabel: 'Pause instead',
  },

  /** The Free allowance notices: shared facts, then the three versions. */
  usage: {
    counted: (used: number, cap: number) => `${used} of ${cap} email actions`,
    usedOf: (used: number, cap: number) => `${used} of ${cap}`,
    usedLabel: 'Used',
    resetsOnLabel: 'Resets on',
    resumesOnLabel: 'Resumes on',
    automationLabel: 'Automation',
    unnamedAutomation: 'Unnamed automation',
    usedLine: (used: number, cap: number, resetsOn: string) => `Used: ${used} of ${cap}. Resets on ${resetsOn}.`,
    keeps: 'The inbox list, the dashboard and your data are not affected. Nothing is deleted.',
    onUsagePage: 'The count and the reset date are on the usage page:',
    openUsage: 'Open usage',
    onAutomationsPage: 'The rule is on the automations page:',
    openAutomations: 'Open automations',
    upgradeLine: (monthly: string) => `Personal removes the monthly cap for ${monthly} a month.`,

    warning: {
      subject: (used: number, cap: number) => `${used} of ${cap} email actions used this month`,
      // control
      leadControl: (used: number, cap: number, resetsOn: string) =>
        `${used} of ${cap} email actions have been used on your Free workspace this month. The count resets on ${resetsOn}.`,
      whatStops: (cap: number) => `What stops at ${cap}`,
      stops: (cap: number, resetsOn: string) =>
        `At ${cap}, email actions are refused until the reset, and any automations pause and resume automatically on ${resetsOn}.`,
      whatDoesNot: 'What does not',
      currentCount: 'The current count is on the usage page:',
      ctaControl: 'See the current count',
      // promote and notice
      lead: (used: number, cap: number, resetsOn: string) =>
        `${used} of ${cap} email actions have been used on your Free workspace this month. At ${cap}, email actions are refused until the count resets on ${resetsOn}, and any automations pause until then.`,
      after: (cap: number, resetsOn: string) =>
        `If you do nothing, everything keeps working until ${cap}, and the count resets on ${resetsOn}. Nothing is deleted.`,
    },
    limit: {
      subject: (used: number, cap: number, resetsOn: string) =>
        `${used} of ${cap} email actions used, paused until ${resetsOn}`,
      leadControl: (used: number, cap: number, resetsOn: string) =>
        `${used} of ${cap} email actions have been used on your Free workspace this month, so email actions are refused until the count resets on ${resetsOn}. Retrying will not help before then.`,
      automationsControl: (resetsOn: string) => `Any automations are paused and resume automatically on ${resetsOn}.`,
      ctaControl: 'See the usage page',
      lead: (cap: number, resetsOn: string) =>
        `All ${cap} email actions on your Free workspace are used for this month, so email actions are refused until the count resets on ${resetsOn}. Retrying will not help before then.`,
      after: (resetsOn: string) =>
        `If you wait, email actions and any paused automations resume on ${resetsOn} on their own. The inbox list, the dashboard and your data are not affected, and nothing is deleted.`,
    },
    automation: {
      subject: (rule: string, resetsOn: string) => `Automation "${rule}" paused until ${resetsOn}`,
      title: (resetsOn: string) => `Automation paused until ${resetsOn}`,
      lead: (rule: string, used: number, cap: number, resetsOn: string) =>
        `The automation "${rule}", and any other automation in this workspace, is paused because the workspace reached its monthly allowance (${used} of ${cap} email actions). They resume automatically on ${resetsOn}.`,
      keepsControl:
        'Nothing was deleted. Your rules, their settings and everything they already did are unchanged, and no other part of the account is affected.',
      ctaControl: 'See the automation',
      after: (resetsOn: string) =>
        `If you wait, they resume on ${resetsOn} on their own. Your rules, their settings and everything they already did are unchanged.`,
    },

    promote: {
      headingWarning: (cap: number) => `Skip the pause at ${cap}`,
      heading: 'Keep going today',
      pitchWarning: (monthly: string, cap: number) =>
        `Personal removes the monthly cap for ${monthly} a month, so nothing pauses at ${cap}.`,
      pitch: (monthly: string) => `Personal removes the monthly cap for ${monthly} a month.`,
      cta: (monthly: string) => `Upgrade to Personal, ${monthly} a month`,
      bulletNoCap: 'No monthly cap on email actions',
      bulletInboxes: (inboxes: number) => `Up to ${inboxes} inboxes`,
      bulletCancel: 'Cancel any time from the billing page',
      yearly: (price: string, saving: number | null) =>
        `Prefer to pay yearly? ${price} a year${saving ? `, ${saving}% less than monthly` : ''}.`,
      payYearly: 'Pay yearly',
      unsubReason: 'You are getting this because your Free workspace is close to or at its monthly allowance.',
      // The link sets the 'lifecycle' category, which also covers win-backs
      // and tips, so the label names all of it.
      unsubLabel: 'Unsubscribe from offers and tips',
      unsubAfter: 'Allowance and billing notices still arrive, without offers.',
    },
    notice: {
      heading: 'Your options',
      waitWarning: (cap: number, resetsOn: string) =>
        `Do nothing: everything keeps working until ${cap}, and the count resets on ${resetsOn}.`,
      waitAutomations: (resetsOn: string) => `Wait: automations resume on ${resetsOn} on their own.`,
      waitActions: (resetsOn: string) => `Wait: email actions resume on ${resetsOn} on their own.`,
      paid: (monthly: string) => `Or remove the monthly cap now with Personal, ${monthly} a month:`,
      switchLabel: 'Switch to Personal',
    },
  },

  /** Automations that switched themselves off after repeated failures. */
  automationOff: {
    subject: (count: number, rule: string) =>
      count === 1
        ? `Your automation "${rule}" has switched itself off`
        : `${count} of your automations have switched themselves off`,
    title: (count: number) =>
      count === 1 ? 'An automation has switched itself off' : `${count} automations have switched themselves off`,
    lead: (count: number, rule: string) =>
      count === 1
        ? `The automation "${rule}" stopped after five failed runs in a row. It is not processing new mail.`
        : `${count} automations each stopped after five failed runs in a row. They are not processing new mail.`,
    more: (count: number) => `and ${count} more`,
    whyHeading: 'Why',
    causes: {
      connection: 'The connection from your AI app has ended. Reconnect MCPEmails in the AI app.',
      key: 'The API key used for the runs was revoked, or it lacks permission for the action or the inbox. Choose a key that works.',
      inbox: 'The target inbox is no longer available.',
      search: 'The mailbox could not be searched. Check the inbox connection.',
      folder: 'The destination folder could not be found in the mailbox.',
      settings: 'The saved settings are no longer valid. Edit and save them again.',
      unknown: 'The run log on the automations page shows what happened.',
    },
    restart: (count: number): string =>
      count === 1
        ? 'It stays off until you fix the cause and switch it back on from the automations page. Nothing was deleted: the rule and its settings are unchanged.'
        : 'They stay off until you fix the cause and switch them back on from the automations page. Nothing was deleted: the rules and their settings are unchanged.',
    cta: 'Open automations',
  },

  dunning1: {
    subject: 'Your MCPEmails payment did not go through',
    title: 'Your payment did not go through',
    lead: (plan: string | null, amount: string | null) =>
      amount
        ? `Your bank declined the card we have on file, so the ${amount} renewal for ${yourPlan(plan)} did not go through.`
        : `Your bank declined the card we have on file, so the renewal for ${yourPlan(plan)} did not go through.`,
    running:
      'Your plan is still running and your agent has not lost anything. We keep paid access on while the card is being retried, so there is no rush in the next hour.',
    keepsFailingHeading: 'If it keeps failing',
    keepsFailing: (windowDays: number) =>
      `The card gets retried automatically over the next ${retryWindowPhrase(windowDays)}. If it never goes through, the subscription closes.`,
    fixHeading: 'Fix it in about a minute',
    fix: 'Update the card and the next retry picks it up on its own. You do not need to tell us.',
    stop: 'And if you meant to stop, you do not have to do anything or reply to this. Leave it and it closes itself.',
  },

  dunning3: {
    subject: 'The card on your MCPEmails account is still being declined',
    title: 'The card is still being declined',
    lead: (plan: string | null, amount: string | null) =>
      amount
        ? `Three days on, the ${amount} for ${yourPlan(plan)} still has not gone through.`
        : `Three days on, the renewal for ${yourPlan(plan)} still has not gone through.`,
    stillRunning: (daysLeft: number) =>
      `Your plan is still running. We do not cut access off while a card is being retried, and there are ${daysLeftPhrase(daysLeft)} of retries left.`,
    fixLine: 'Updating the card is the whole fix, and the retry picks it up automatically:',
    stop: 'If you would rather stop paying for this, that is a completely fine answer and you can ignore this. It closes on its own.',
  },

  dunning7: {
    subject: 'A week of failed payments on your MCPEmails account',
    title: 'A week of failed payments',
    lead: (plan: string | null, daysLeft: number) =>
      `It has been a week of the card being declined on ${yourPlan(plan)}, and there are ${daysLeftPhrase(daysLeft)} of retries left before the subscription closes.`,
    fixLine: 'One card update ends this:',
  },

  /** dunning_14 brought forward because Stripe already closed the subscription. */
  closed: {
    subject: 'Last note about your MCPEmails payment',
    title: 'Last note about your payment',
    lead: (plan: string | null) =>
      `This is the last email about the declined card on ${yourPlan(plan)}. The retries are finished, so the subscription is closing.`,
    restartLine: 'If you still want the plan, this link starts it again and takes about a minute:',
    price:
      'And if the price is the thing that stopped working, say so in a reply. At the size we are, that is a conversation and not a form.',
    cta: 'Start the plan again',
  },

  cardExpiry: {
    subjectSoon: 'Your MCPEmails card expires next week',
    subject: 'The card on your MCPEmails account expires next month',
    titleSoon: 'Your card expires next week',
    title: 'Your card expires next month',
    cardName: (brand: string, last4: string) => `${brand} ending ${last4}`,
    lead: (o: { card: string | null; expiryMonth: string | null; plan: string | null }) => {
      const card = o.card ?? 'the card on your account';
      const when = o.expiryMonth ? ` expires at the end of ${o.expiryMonth}` : ' is about to expire';
      return `Nothing is wrong. ${capitalise(card)}${when}, and ${yourPlan(o.plan)} renews on it.`;
    },
    nudgeSoon:
      'After that the renewal will be declined and we will have to email you about it, which is a worse email than this one.',
    nudge: 'Replacing it now means the renewal simply goes through and you never hear from us about it.',
    updateHere: 'Update it here:',
    cardLabel: 'Card',
    expiresLabel: 'Expires',
    renewsAtLabel: 'Renews at',
  },

  cancel: {
    subject: 'Your MCPEmails cancellation is confirmed',
    title: 'Your cancellation is confirmed',
    lead: (plan: string | null, endsOn: string | null) =>
      `You cancelled ${yourPlan(plan)}. ${
        endsOn
          ? `It stays active until ${endsOn}, which you have already paid for.`
          : 'It stays active until the end of the period you have already paid for.'
      }`,
    parking:
      'When your plan ends, one inbox stays active on Free and the others are parked, not deleted. They come back if you subscribe again.',
    withdrawalMaybe:
      'If your first charge was less than 14 days ago, you can also withdraw from the contract and we refund that charge in full',
    withdrawalInWindow:
      'Your first charge was less than 14 days ago, so you can also withdraw from the contract and we refund that charge in full',
    reasonLead: 'If you want to tell us why, one tap is enough:',
    reasonLeadReply: 'If you want to tell us why, just reply to this email.',
    replyLine: 'Or just reply to this email.',
    keep: (endsOn: string | null) =>
      endsOn
        ? `If you change your mind before ${endsOn}, you can keep your plan with one click from your billing page:`
        : 'If you change your mind, you can keep your plan with one click from your billing page:',
    offerPauseOrSmaller: (smallerPlan: string) =>
      `If you only need a break or a smaller plan: you can pause for up to 3 months, or switch to ${smallerPlan}, from your billing page. Either one replaces this cancellation.`,
    offerPause:
      'If you only need a break: you can pause for up to 3 months from your billing page. That replaces this cancellation.',
    reasons: CANCEL_REASON_EMAIL_LABELS,
  },

  pauseStarted: {
    subject: (startsOn: string | null) =>
      startsOn ? `Your MCPEmails plan is paused from ${startsOn}` : 'Your MCPEmails plan is paused',
    title: 'Your plan is paused',
    lead: (plan: string | null) => `You paused ${yourPlan(plan)}. Here is what that means.`,
    replaced: 'This pause replaces the cancellation you had scheduled, so your subscription continues after it.',
    untilStart: (startsOn: string | null) =>
      startsOn
        ? `Until ${startsOn} nothing changes: you keep the plan you have already paid for.`
        : 'Until the end of the period you have already paid for, nothing changes.',
    whileHeading: 'While the plan is paused',
    whileInbox:
      'One inbox stays active, the one you picked. Any others are parked, not deleted, and come back when billing resumes.',
    whileAllowance: (actions: number) =>
      `You have the Free allowance of ${actions} email actions a month, counted from the day the pause starts.`,
    whileScheduled: 'Scheduled sends you booked before the pause still go out as planned.',
    whileKeys: 'Your API keys, connections and settings stay exactly as they are.',
    resumes: (resumesOn: string | null, amount: string | null) =>
      resumesOn && amount
        ? `Billing resumes automatically on ${resumesOn} at ${amount}. We will email you 3 days before.`
        : resumesOn
          ? `Billing resumes automatically on ${resumesOn}. We will email you 3 days before.`
          : 'Billing resumes automatically at the end of the pause. We will email you 3 days before.',
    options: 'You can resume early, extend the pause or cancel at any time from your billing page:',
    pauseStartsLabel: 'Pause starts',
    thenBilledLabel: 'Then billed',
  },

  annualRenewal: {
    subject: (plan: string | null, renewsOn: string) =>
      plan ? `Your MCPEmails ${plan} plan renews on ${renewsOn}` : `Your MCPEmails plan renews on ${renewsOn}`,
    title: 'Your annual plan renews soon',
    lead: (plan: string | null, renewsOn: string, amount: string) =>
      `${capitalise(yourPlan(plan))} is billed once a year and renews on ${renewsOn}. On that day we charge ${amount} to the payment method on file.`,
    nothing: 'There is nothing to do if you want to keep it.',
    cancelText: (renewsOn: string) =>
      `If you would rather not renew, cancel before ${renewsOn} from your billing page. Your plan stays active until that date.`,
    monthlyText: (renewsOn: string) =>
      `To pay monthly instead, switch before ${renewsOn}. You see the exact amount before anything changes.`,
    planBilledYearly: (plan: string) => `${plan}, billed yearly`,
    renewsOnLabel: 'Renews on',
  },

  pauseEnding: {
    subject: (resumesOn: string | null) =>
      resumesOn ? `Your MCPEmails plan resumes on ${resumesOn}` : 'Your MCPEmails plan resumes soon',
    title: 'Your plan resumes soon',
    lead: (plan: string | null, resumesOn: string | null, amount: string | null) =>
      resumesOn && amount
        ? `Your pause ends soon. Billing for ${yourPlan(plan)} resumes on ${resumesOn} at ${amount}.`
        : resumesOn
          ? `Your pause ends soon. Billing for ${yourPlan(plan)} resumes on ${resumesOn}.`
          : `Your pause ends soon, and billing for ${yourPlan(plan)} resumes at the end of it.`,
    nothing: 'There is nothing to do if you want to continue: your plan and any parked inboxes come back on their own.',
    options:
      'If you would rather not continue yet, you can extend the pause or cancel before that date from your billing page:',
  },

  winback14: {
    subject: 'Your MCPEmails setup is still here',
    title: 'Your setup is still here',
    lead: (plan: string | null) => `It has been a couple of weeks since ${yourPlan(plan)} ended.`,
    stillThere:
      'Your inbox connections, API keys and settings are all still on the account. Nothing was deleted, so picking it back up is one click rather than a setup session.',
    tellMe:
      'If it was not doing what you needed, I would genuinely rather hear that than have you back. Reply and tell me what was missing.',
    cta: 'Pick it back up',
  },

  winback30: {
    subject: 'Last email from MCPEmails',
    title: 'Last email from MCPEmails',
    lead: 'This is the last one. After this you will not hear from me again unless you write first, or something happens on your account that you need to know about.',
    stays:
      'Your account and your inbox connections stay where they are, at no cost, on the Free plan. There is no expiry on that and nothing to do about it.',
    back: 'If you ever want the paid plan back it is here, and if you want to tell me what went wrong, that reply is still open.',
    cta: 'See the plans',
  },

  /** The 3-month Personal pass: ending in 7 days, and ended. */
  pass: {
    subjectEnding: (endsOn: string) => `Your MCPEmails Personal pass ends on ${endsOn}`,
    subjectEnded: 'Your MCPEmails Personal pass has ended',
    titleEnding: (endsOn: string) => `Your Personal pass ends on ${endsOn}`,
    titleEnded: 'Your Personal pass has ended',
    leadEnding: (endsOn: string, free: { actions: number; inboxes: number }) =>
      `Your Personal pass ends on ${endsOn}. After that this workspace goes back to Free: ${free.actions} email actions a month and ${free.inboxes === 1 ? 'one inbox' : `${free.inboxes} inboxes`} for new connections. Your inboxes, drafts and settings stay.`,
    leadEnded: (endsOn: string, free: { actions: number; inboxes: number }) =>
      `Your Personal pass ended on ${endsOn}, and the workspace is on Free: ${free.actions} email actions a month and ${free.inboxes === 1 ? 'one inbox' : `${free.inboxes} inboxes`} for new connections. Your inboxes, drafts and settings stay.`,
    askEnding: 'To keep Personal, pick one of these. Nothing happens unless you do.',
    askEnded: 'To go back to Personal, pick one of these. This is the only email about it.',
    optionMonthly: (price: string, firstChargeOn: string | null) =>
      `Subscribe monthly, ${price} a month${firstChargeOn ? `, first charge on ${firstChargeOn}` : ''}`,
    optionYearly: (price: string, firstChargeOn: string | null) =>
      `Yearly, ${price} a year${firstChargeOn ? `, first charge on ${firstChargeOn}` : ''}`,
    optionAgain: (price: string) => `Another 3 months, ${price}, paid once`,
  },

  /**
   * Plain-text wordings that differ from the HTML ones above: the hard wraps
   * this English copy has always had, and a colon before a link on its own
   * line. Optional per language.
   */
  text: {
    confirmD1How: 'Open the payment here and approve it when your bank asks. You do not need to tell us:',
    dunning1Running:
      'Your plan is still running and your agent has not lost anything. We keep\npaid access on while the card is being retried, so there is no rush in the\nnext hour.',
    dunning1Fix: 'Update the card here. The next retry picks it up on its own, and you do not\nneed to tell us:',
    dunning1Stop:
      'And if you meant to stop, you do not have to do anything or reply to this.\nLeave it and it closes itself.',
    dunning3Stop:
      'If you would rather stop paying for this, that is a completely fine answer\nand you can just ignore this. It closes on its own.',
    closedRestartLine: 'If you still want the plan, this link starts it again and takes about a\nminute:',
    closedPrice:
      'And if the price is the thing that stopped working, say so in a reply. At\nthe size we are, that is a conversation and not a form.',
    winback14StillThere:
      'Your inbox connections, API keys and settings are all still on the account.\nNothing was deleted, so picking it back up is one click rather than a setup\nsession:',
    winback14TellMe:
      'If it was not doing what you needed, I would genuinely rather hear that than\nhave you back. Reply and tell me what was missing.',
    winback30Stays:
      'Your account and your inbox connections stay where they are, at no cost, on\nthe Free plan. There is no expiry on that and nothing to do about it.',
    winback30Back:
      'If you ever want the paid plan back it is here, and if you want to tell me\nwhat went wrong, that reply is still open:',
  },
};
