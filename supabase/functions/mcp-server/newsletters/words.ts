/**
 * The English sentences of the tools and the chat card. The AI app translates
 * them. Each says what did not happen first, then what would help.
 */
import { LIMITS } from "./contract.ts";
import { timeLabel } from "./schedule-time.ts";
import type { Problem, Refusal } from "./views.ts";

export const count = (n: number) => n.toLocaleString("en-US");
export const people = (n: number | null) => n === null ? "size unknown" : `${count(n)} ${n === 1 ? "person" : "people"}`;

export interface Place {
  platform: string;
  /** `https://mcpemails.com` */
  app: string;
  timeZone: string;
  editUrl?: string | null;
}

const settings = (at: Place) => `${at.app}/dashboard/newsletters`;
const label = (iso: string, at: Place) => timeLabel(new Date(iso), at.timeZone);

export function problemText(p: Pick<Problem, "code" | "detail">, at: Place): string {
  switch (p.code) {
    case "missing_address":
      return `The postal address is missing, and every newsletter needs one. The user can add it here: ${settings(at)}`;
    case "missing_unsubscribe":
      return "There is no unsubscribe link.";
    case "unverified_sender":
      return `${p.detail ?? "The sender"} is not a verified sender in ${at.platform}.`;
    case "missing_pictures":
      return `${p.detail === "1" ? "One picture has" : `${p.detail ?? "Some"} pictures have`} no address yet.`;
    case "placeholder":
      return `The text still has a placeholder${p.detail ? `: ${p.detail}` : "."}`;
    case "no_people":
      return p.detail ? `Nobody is on ${p.detail}.` : "The selected audience has no eligible recipients.";
    case "list_gone":
      return `${p.detail ?? "The list"} no longer exists in ${at.platform}.`;
    case "list_unclear":
      return `The recipients were changed in ${at.platform} to something other than one list or one part of a list.`;
    case "stopped":
      return `It was stopped on its way out, so some people may already have it. ${at.platform} shows who got it${at.editUrl ? `: ${at.editUrl}` : "."}`;
    case "unconfirmed":
      return `Nobody has confirmed this, so whoever approves sees it marked: ${(p.detail ?? "").split("\n").map((s) => `"${s}"`).join("; ")}`;
    case "reconnect":
      return `${at.platform} no longer accepts the connection. An owner or admin can reconnect it here: ${settings(at)}`;
    case "platform_plan":
      return `The ${at.platform} plan does not include scheduling. Scheduling needs a supported provider plan and permission in MCPEmails.`;
    case "drafts_only":
      return "This account is set to drafts only.";
    case "bad_link":
      return `This link does not work as written: ${p.detail}`;
    case "dead_link":
      return `This link leads to a page that does not exist: ${p.detail}`;
    case "weekday_mismatch":
      return `The weekday and the date do not match: ${p.detail}`;
    case "date_passed":
      return `This date is before the newsletter goes out: ${p.detail}`;
    case "repeat":
      return `A newsletter with this subject already went to the list${p.detail ? `: ${label(p.detail, at)}` : "."}`;
    case "too_large":
      return "It is so long that Gmail will cut it off.";
  }
}

const FIELD: Record<string, string> = { subject: "subject", preview_text: "preview text", body: "text", html: "text" };
const MOST: Record<string, number> = { subject: LIMITS.subject, preview_text: LIMITS.previewText, body: LIMITS.body };

/** Why it did not happen and what would help. Never tells that something worked. */
export function refusalText(r: Refusal, at: Place): string {
  const d = r.detail ?? "";
  const times = (r.suggestions ?? []).map((iso) => `${label(iso, at)}, ${iso}`).join("; or ");
  switch (r.code) {
    case "not_enabled":
      return "Newsletters are not switched on for this workspace.";
    case "plan_required":
      return `Newsletters come with the Pro and Business plans. More about them: ${settings(at)}`;
    case "not_connected":
    case "no_access":
      return `No newsletter account is connected for this app. The user can connect one, or give this app access, here: ${settings(at)}`;
    case "not_allowed":
      return "Only an owner or admin of the workspace can do that.";
    case "reconnect":
      return `${at.platform} no longer accepts the connection. The drafts there are not touched. An owner or admin can reconnect it here: ${settings(at)}`;
    case "ambiguous_list":
      return "More than one account has this list ID. Use newsletter_list to identify the intended account and include its account_id.";
    case "unknown_list":
      return d ? `There is no such list. The lists are: ${d}. If it is not clear which one, ask the user.` : "There is no such list.";
    case "unknown_part":
      return d ? `That list has no such tag or segment. It has: ${d}.` : "That list has no tags or segments.";
    case "unknown_sender":
      return d ? `The sender has to be one of these addresses: ${d}. If it is not clear which one, ask the user.` : "The account has no such sender.";
    case "no_sender":
      return `The account has no sender address yet. The user can add one in ${at.platform}.`;
    case "empty":
      return FIELD[d] ? `The ${FIELD[d]} is empty.` : "None of these emails could be used.";
    case "too_long":
      return FIELD[d] ? `The ${FIELD[d]} is too long. At most ${count(MOST[d] ?? 0)} characters fit.` : `At most ${d} people fit in one request.`;
    case "too_large":
      return "It is too large: Gmail cuts a newsletter off at about 100 KB. A shorter text or simpler HTML fits.";
    case "placeholder":
      return `The text still has a placeholder: ${d}. Ask the user for the missing words, or leave the sentence out.`;
    case "bad_link":
      return `These links do not work as written: ${d}. A link needs the full https address, from the user or their email.`;
    case "bad_picture":
      return "That picture cannot be used.";
    case "not_found":
      return "There is no such newsletter here. newsletter_list shows the recent ones.";
    case "gone":
      return `It no longer exists in ${at.platform}.`;
    case "made_on_platform":
      return `This newsletter was created in ${d || at.platform}. You can read it here and manage it there.`;
    case "edited_on_platform":
      return `Somebody changed it in ${at.platform} after it was saved here. newsletter_read shows the text as it is now. ` +
        "Those changes are lost if it is replaced, so the user has to agree first; then set replace_platform_edits to true.";
    case "is_scheduled":
      return `It is scheduled${d ? ` for ${label(d, at)}` : ""}. It has to be cancelled first, then changed and approved again.`;
    case "is_sending":
      return `${at.platform} has already started sending it.`;
    case "is_sent":
      return "It has already been sent.";
    case "being_changed":
      return "Somebody else changed, approved or scheduled this newsletter at the same moment. newsletter_read shows how it stands now.";
    case "half_saved":
      return d === "audience"
        ? `The text is in ${at.platform}, but ${at.platform} does not show the list that was chosen. newsletter_read shows what is chosen now. ` +
          `The user can choose it in ${at.platform}${at.editUrl ? `: ${at.editUrl}` : "."}`
        : `The draft is in ${at.platform}, but the last change may be missing${d ? `. ${at.platform} said: ${d}` : "."} ` +
          "Saving the same newsletter again is safe, and has to happen before anybody is asked to approve it.";
    case "other_account":
      return `That is another ${at.platform} account${d ? ` than ${d}` : ""}. Nothing was changed.`;
    case "nothing_to_cancel":
      return "It is not scheduled and does not wait for approval, so nothing will be sent.";
    case "bad_time":
      return `send_at needs a date, a time and an offset${times ? `, for example ${times}` : ""}.`;
    case "not_quarter":
      return `Newsletters go out on the quarter hour. The nearest times: ${times}.`;
    case "too_soon":
      return `That is too soon: a person has to approve it first. The earliest time now is ${times}.`;
    case "too_far":
      return "That is more than a year ahead.";
    case "changed":
      return problemText({ code: "list_unclear", detail: null }, at);
    case "platform_refused":
      return d ? `${at.platform} refused it: ${d}` : `${at.platform} refused it and gave no reason.`;
    case "platform_busy":
      return `${at.platform} is taking no more requests right now. Trying again in a few minutes is safe.`;
    case "platform_unavailable":
      return `${at.platform} did not answer. Trying again in a few minutes is safe.`;
    case "unknown_outcome":
      return `${at.platform} gave no clear answer, so it is not certain what happened. ` +
        `newsletter_read and newsletter_list show what is there now.${at.editUrl ? ` In ${at.platform}: ${at.editUrl}` : ""}`;
    case "test_not_available":
      return `${at.platform} does not let other apps send a test. The user can send one there${d ? `: ${d}` : "."}`;
    case "stopped":
    case "platform_plan":
    case "drafts_only":
    case "missing_address":
    case "missing_unsubscribe":
    case "missing_pictures":
    case "unverified_sender":
    case "no_people":
      return problemText({ code: r.code, detail: r.detail ?? null }, at);
    default:
      return "It could not be done.";
  }
}
