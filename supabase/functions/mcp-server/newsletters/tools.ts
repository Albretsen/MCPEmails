/**
 * The newsletter tools as an AI app sees them. Descriptions state facts and
 * give no orders. There is no tool that sends now, adds people or shows who is
 * on a list, and the one that asks to schedule cannot schedule.
 *
 * Access does not follow the email scopes: an owner or admin gives each app a
 * yes or no per connected account (`newsletter_access`), checked on every call.
 */
import type { NewsletterPolicy } from "./rollout.ts";

const id = (description: string) => ({ type: "string", minLength: 1, maxLength: 240, description });
const text = (description: string, maxLength: number) => ({ type: "string", maxLength, description });

const account_id = id("From newsletter_list. Required when several connected accounts have the same list ID.");
const newsletter_id = id("From newsletter_list or newsletter_create.");
const WRITING = {
  subject: text("The subject line.", 400),
  preview_text: text("The line that mail apps show after the subject. One sentence that adds something to it. A date includes the year if supplied.", 400),
  body: text(
    "The newsletter in Markdown: # and ## headings, **bold**, *italic*, lists, > for a box, --- for a line, " +
      "[text](https://...) for links, ![what it shows](https://...) for pictures. A link alone in its paragraph becomes a button. " +
      "Everything it says about the business comes from the user or their email: prices, dates, offers, links, what a product is like, " +
      "whether places are limited, how to book or reply, what follows later. What is not known is left out, and named to the user. " +
      "The logo, postal address and unsubscribe link are added.",
    60_000,
  ),
  html: text("The user's own finished HTML, used in place of body.", 250_000),
  from: text("One of the account's sender addresses. Left out: the list's usual sender.", 320),
  language: text("The language it is written in, as a code such as en, nb or pt-BR. Sets the words in the footer.", 35),
};

const unconfirmed = (description: string) => ({
  type: "array", items: { type: "string", minLength: 1, maxLength: 300 }, maxItems: 20, description,
});

function tool(
  name: string, title: string, description: string, properties: Record<string, unknown>, required: string[],
  hints: { readOnly?: true; destructive?: true } = {},
) {
  return {
    name, title, description,
    // Never checked for these tools: see `securityScopes` and the note above.
    requiredScope: "read:email" as const,
    securityScopes: [] as string[],
    inputSchema: { type: "object", properties, required, additionalProperties: false },
    outputSchema: { type: "object", additionalProperties: true },
    annotations: {
      title, readOnlyHint: hints.readOnly === true, destructiveHint: hints.destructive === true, idempotentHint: hints.readOnly === true,
      openWorldHint: true,
    },
  };
}

export const newsletterTools = [
  tool(
    "newsletter_list", "List newsletters and lists",
    "The user's connected newsletter accounts: lists with their sizes and parts (tags or segments), sender addresses, recent newsletters " +
      "with status, and the current time in the account's time zone. It never returns the people on a list.",
    {}, [], { readOnly: true },
  ),
  tool(
    "newsletter_read", "Read a newsletter",
    "One newsletter as the platform holds it now: status, list, sender, text and checks, and totals after it was sent. " +
      "can.edit reports whether the draft is editable without a trial change. Only sent_to_list: true confirms a list send. People approve and the platform sends outside the chat, " +
      "so each question about where it stands needs a new read.",
    { newsletter_id, request_id: id("In place of newsletter_id: a request made by newsletter_unsubscribe.") }, [], { readOnly: true },
  ),
  tool(
    "newsletter_create", "Save a newsletter draft",
    "Saves a new draft in the user's newsletter platform. Nothing is sent and nothing is scheduled.",
    {
      list_id: id("Who gets it, from newsletter_list."),
      part_id: id("A tag or segment of that list, from newsletter_list. Left out: everyone on the list."),
      ...WRITING,
      unconfirmed: unconfirmed(
        "Statements in the text about the business that neither the user nor their email gave, word for word. " +
          "The person who approves sees them marked. Empty when there are none.",
      ),
      account_id,
    },
    ["list_id", "subject", "preview_text", "language", "unconfirmed"],
  ),
  tool(
    "newsletter_update", "Change a newsletter draft",
    "Changes a draft. To check editability without writing, newsletter_read returns can.edit. What is left out stays as it is. If the draft waits for approval, that request is withdrawn and a new one is needed.",
    {
      newsletter_id,
      ...WRITING,
      body: { ...WRITING.body, description: "The whole new text in Markdown, as in newsletter_create. newsletter_read returns the current one." },
      unconfirmed: unconfirmed("The new list of such statements, as in newsletter_create. Left out: the ones that are still in the text."),
      list_id: id("Another list."),
      part_id: id("A tag or segment of the list, or \"all\" for everyone on it."),
      replace_platform_edits: {
        type: "boolean",
        description: "True only after the user agreed to lose the changes somebody made in the platform itself.",
      },
    },
    ["newsletter_id"], { destructive: true },
  ),
  tool(
    "newsletter_test", "Email a test to the user",
    "Emails one preview to a connected inbox. This is separate from a list send and does not confirm inbox delivery.",
    { newsletter_id, inbox_id: id("Which of the user's inboxes, from inbox_list. Left out: the user's own or the last one used.") },
    ["newsletter_id"], { destructive: true },
  ),
  tool(
    "newsletter_schedule", "Ask to schedule a newsletter",
    "Asks for approval to send a draft at a set time and returns the link where an owner or admin of the workspace decides, " +
      "signed in, in the browser. Nothing is scheduled before that. Approval in the chat does not count.",
    {
      newsletter_id,
      send_at: {
        type: "string",
        description: "Date and time with an offset, on a quarter hour, at least 15 minutes ahead: 2027-01-08T09:00:00+01:00.",
      },
    },
    ["newsletter_id", "send_at"], { destructive: true },
  ),
  tool(
    "newsletter_cancel", "Cancel a newsletter",
    "Withdraws a request for approval, or cancels a scheduled newsletter that has not started going out. The draft stays in the platform.",
    { newsletter_id }, ["newsletter_id"], { destructive: true },
  ),
  tool(
    "newsletter_unsubscribe", "Ask to take people off a list",
    "Asks for approval to take people off a list because they wrote an email asking for it. Takes those emails, never typed addresses. " +
      "Nobody is removed before an owner or admin approves in the browser.",
    {
      account_id,
      list_id: id("From newsletter_list."),
      inbox_id: id("The inbox the emails are in, from inbox_list."),
      message_ids: {
        type: "array", items: id("From email_read."), minItems: 1, maxItems: 20,
        description: "One email from each person who asked to leave the list.",
      },
    },
    ["list_id", "inbox_id", "message_ids"], { destructive: true },
  ),
];

export type NewsletterTool = (typeof newsletterTools)[number];

/** What this workspace's apps are shown. Requests to leave a list are read from email, so that one needs its scope. */
export const listedNewsletterTools = (policy: NewsletterPolicy, scopes: readonly string[]): NewsletterTool[] =>
  newsletterTools.filter((t) => t.name !== "newsletter_unsubscribe" || (policy.removals && scopes.includes("read:email")));

export const isNewsletterTool = (name: string) => newsletterTools.some((t) => t.name === name);

/** Tools whose answer the chat card draws. `newsletter_list` has none. */
export const NEWSLETTER_CARD_TOOL_NAMES: readonly string[] = newsletterTools.map((t) => t.name).filter((n) => n !== "newsletter_list");
