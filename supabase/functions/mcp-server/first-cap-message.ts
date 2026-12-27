import { PERSONAL_PRICE_USD, type PersonalPrice } from "./plan-price.ts";
import { type CheckoutLinkWording, freeCapUpgradeUrl, plansInfoUrl } from "./usage-limit-message.ts";

// Describe only the refused operation. Earlier steps of a multi-call task may
// have succeeded. Never interpolate a tool name, arguments or mailbox data.
const outcomes: Record<string, string> = {
  contact_search: "Your contact search didn't run.",
  draft_create: "No draft was created.",
  draft_delete: "Your draft wasn't deleted.",
  draft_list: "No drafts were listed.",
  draft_reply: "No reply was drafted.",
  draft_send: "Your draft wasn't sent.",
  draft_update: "Your draft wasn't updated.",
  email_archive: "No email was archived.",
  email_attachment: "No attachment was retrieved.",
  email_copy: "No email was copied.",
  email_copy_batch: "No emails were copied.",
  email_delete: "No email was deleted.",
  email_delete_batch: "No emails were deleted.",
  email_extract: "No data was extracted.",
  email_flag: "No email flags were changed.",
  email_forward: "No email was forwarded.",
  email_list: "No emails were listed.",
  email_move: "No email was moved.",
  email_move_batch: "No emails were moved.",
  email_original: "The original email wasn't retrieved.",
  email_read: "No email was opened.",
  email_read_batch: "No emails were opened.",
  email_thread: "The conversation wasn't retrieved.",
  email_reply: "Your reply wasn't sent.",
  email_search: "Your email search didn't run.",
  email_search_and_delete: "The search didn't run and no emails were deleted.",
  email_search_and_move: "The search didn't run and no emails were moved.",
  email_send: "Your email wasn't sent.",
  folder_create: "No folder was created.",
  folder_delete: "No folder was deleted.",
  folder_list: "No folders were listed.",
  folder_rename: "No folder was renamed.",
  schedule_cancel: "The scheduled send wasn't canceled.",
  schedule_create: "No email was scheduled.",
  schedule_list: "No scheduled emails were listed.",
  signature_get: "Your signature wasn't retrieved.",
  signature_set: "Your signature wasn't changed.",
  reminder_follow_up: "No follow-up reminder was set.",
  reminder_snooze: "Your reminder wasn't snoozed.",
  reminder_done: "Your reminder wasn't marked as done.",
  reminder_cancel: "Your reminder wasn't canceled.",
  reminder_list: "No reminders were listed.",
  automation_create: "No automation was created.",
  automation_list: "No automations were listed.",
  automation_get: "The automation wasn't retrieved.",
  automation_update: "The automation wasn't changed.",
  automation_enable: "The automation wasn't enabled.",
  automation_disable: "The automation wasn't disabled.",
  automation_delete: "The automation wasn't deleted.",
  automation_runs: "No automation runs were listed.",
  automation_preview: "The automation preview didn't run.",
};

/** Free treatment only. The caller guards directory clients and owns link authorization. */
export function firstCapMessage(
  toolName: string,
  used: number,
  cap: number,
  periodEnd: string,
  appOrigin: string,
  checkout: CheckoutLinkWording | null,
  showAnnualSavings: boolean,
  price: PersonalPrice = PERSONAL_PRICE_USD,
): string {
  const outcome = Object.hasOwn(outcomes, toolName) ? outcomes[toolName] : "This email action didn't run.";
  const reset = new Date(periodEnd).toISOString().slice(0, 16).replace("T", " ");
  const offer = showAnnualSavings
    ? `Personal removes this limit for ${price.monthly} or ${price.yearly}. Paying yearly saves ${price.saving} compared with 12 monthly payments.`
    : `Personal removes this limit for ${price.monthly}.`;
  const minutes = Math.max(1, Math.round(checkout?.minutes ?? 0));
  const options = checkout
    ? `Monthly checkout opens at ${checkout.url} for the next ${minutes} minute${minutes === 1 ? "" : "s"}. ` +
      `The link signs nobody in. All plans are at ${plansInfoUrl(appOrigin)}`
    : `Plans are at ${freeCapUpgradeUrl(appOrigin)}`;

  return `${outcome} You've used ${used} of ${cap} monthly email actions on Free.\n\n` +
    `Your allowance resets on ${reset} UTC. Retrying before then won't help unless the plan changes.\n` +
    `${offer} ${options}\n\n` +
    `You can ask again after the reset or once Personal is active. MCPEmails won't retry automatically.\n` +
    `You can still list inboxes and check usage at ${appOrigin}/dashboard/usage`;
}
