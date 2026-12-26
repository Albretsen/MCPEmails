import type { InboxScope, InboxTool } from "./inbox-surface.ts";

/**
 * What `tools/list` shows on the OAuth-only endpoint: one tool per operation,
 * with only the arguments that operation takes there. The handlers, and the
 * schemas that validate a call, stay the ones in index.ts; each schema here is
 * a subset of the server's own for the same operation (inbox-catalog.test.ts).
 *
 * No JSON-schema `default` on a boolean: some clients fill defaults in, and a
 * call was then refused for an argument nobody set. Defaults are in words.
 */
export interface InboxToolDefinition {
  name: InboxTool;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    title: string;
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
  scope: InboxScope;
}

type Properties = Record<string, Record<string, unknown>>;

const object = (properties: Properties, required: string[] = []): Record<string, unknown> => ({
  type: "object",
  properties,
  ...(required.length > 0 ? { required } : {}),
  additionalProperties: false,
});

const text = (description: string, extra: Record<string, unknown> = {}) => ({ type: "string", ...extra, description });
const flag = (description: string) => ({ type: "boolean", description });
const count = (minimum: number, maximum: number | null, description: string) => ({
  type: "integer",
  minimum,
  ...(maximum === null ? {} : { maximum }),
  description,
});
const addresses = (description: string, extra: Record<string, unknown> = {}) => ({
  type: "array",
  items: { type: "string", format: "email" },
  ...extra,
  description,
});
const messageIds = (maxItems: number, description: string) => ({
  type: "array",
  items: { type: "string" },
  minItems: 1,
  maxItems,
  description,
});

/** Which mailbox a call acts on. Neither is needed when only one is connected. */
const MAILBOX: Properties = {
  inbox_id: text("Id of the mailbox, from inbox_list. Optional when only one mailbox is connected.", { format: "uuid" }),
  inbox: text("Email address of the mailbox, as an alternative to inbox_id."),
};
const RETRY: Properties = {
  idempotency_key: text(
    "Optional key for safe retries. Within 24 hours, an identical call with the same key runs only once.",
    { minLength: 1, maxLength: 200 },
  ),
};
const MESSAGE_ID = text("Id of the message, from email_list, email_search or email_thread.");
const DRAFT_ID = text("Id of the draft, from draft_list or the latest result for that draft.");
const FOLDER_ID = text("Id of the folder, from folder_list.");
const ATTACHMENTS = (description: string) => ({
  type: "array",
  maxItems: 20,
  items: {
    type: "object",
    properties: {
      source_message_id: text("Id of a message in the same mailbox that already holds the file. The file is copied from it."),
      attachment_index: count(0, null, "Zero-based position of the file on source_message_id. Optional when that message has one attachment."),
      filename: text("File name the recipient sees. With source_message_id it selects the attachment by name instead."),
      mime_type: text("MIME type of data, for example application/pdf."),
      data: text("File content, base64 encoded."),
    },
    anyOf: [{ required: ["source_message_id"] }, { required: ["filename", "mime_type", "data"] }],
    additionalProperties: false,
  },
  description:
    `${description} Each entry is a file from a message in the same mailbox (source_message_id, attachment_index) or base64 content (filename, mime_type, data).`,
});
const FILES = ATTACHMENTS("Files to attach, 15 MB in total.");
const SIGNATURE = flag("Whether to add the mailbox's saved signature, if it has one. Added when omitted.");
const DESTINATION = text(
  "Destination folder: a name or id from folder_list, or one of inbox, sent, drafts, trash, archive, spam. Trash also needs the delete:email permission, and so does Drafts on Fastmail and Zoho.",
);
const INLINE_FILES = flag(
  "true also returns attachment content as base64, 10 MB in total. A file over 2 MB is listed without its content.",
);
const SEND_ANYWAY = flag(
  "true sends even if another person who shares this mailbox answered the same conversation in the last 24 hours. Such a send is refused when omitted.",
);

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const SEND = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true };
/**
 * Every write is marked destructive, the additive ones too: Anthropic's
 * directory asks for one of the two hints on each tool, and the server's own
 * directory listing (toolsForListing) already does the same.
 */
const write = (idempotentHint: boolean) => ({
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint,
  openWorldHint: false,
});

function tool(
  name: InboxTool,
  title: string,
  scope: InboxScope,
  hints: Omit<InboxToolDefinition["annotations"], "title">,
  description: string,
  inputSchema: Record<string, unknown>,
): InboxToolDefinition {
  return { name, title, description, inputSchema, annotations: { title, ...hints }, scope };
}

export const INBOX_CATALOG: readonly InboxToolDefinition[] = [
  tool("inbox_list", "List mailboxes", "read:email", READ,
    "Lists the mailboxes this connection can use, with their id, email address, display name, provider and connection status. Changes nothing.",
    object({
      inbox: text("Return only this mailbox: its email address or id."),
      include_capabilities: flag("Whether to include what each mailbox supports. Included when omitted."),
    })),
  tool("folder_list", "List folders", "read:email", READ,
    "Lists every folder in one mailbox with its id, name and message counts. Changes nothing.",
    object({ ...MAILBOX })),
  tool("email_list", "List messages", "read:email", READ,
    "Lists messages in one folder, newest first, with sender, subject, date, preview and read status. Results come in pages: has_more true means the next page starts at next_offset. Changes nothing and does not mark messages as read.",
    object({
      ...MAILBOX,
      folder: text("Folder to list: a name or id from folder_list, or one of inbox, sent, drafts, trash, archive, spam. The inbox when omitted."),
      unread: flag("true returns only unread messages, false only read ones. Both when omitted."),
      limit: count(1, 100, "Messages per page. 20 when omitted."),
      offset: count(0, null, "Start of the page: next_offset from the previous page. 0 when omitted."),
    })),
  tool("email_search", "Search messages", "read:email", READ,
    "Finds messages in one mailbox that match every filter given; at least one filter is needed. On Microsoft, a search by from, to, cc, subject, body or text matches whole words and does not apply unread, has_attachment, flagged, since or before; Fastmail and Zoho do not apply has_attachment. The result names each filter that was not applied, and says so when the search reached its 30-second limit and is incomplete. Changes nothing.",
    object({
      ...MAILBOX,
      from: text("Sender address, name or part of one."),
      to: text("To recipient address, name or part of one."),
      cc: text("Cc recipient address, name or part of one."),
      subject: text("Text in the subject."),
      body: text("Text in the message body."),
      text: text("Text anywhere in the message, headers included."),
      unread: flag("true returns only unread messages, false only read ones. Both when omitted."),
      has_attachment: flag("true returns only messages with an attachment. false has no effect."),
      flagged: flag("true returns only flagged messages. false has no effect."),
      since: text("Received on or after this date or time, for example 2026-06-01, 2026-06-01T09:30:00Z or \"7 days ago\". UTC when no offset is given."),
      before: text("Received before this date or time, in the same formats as since."),
      include_folders: {
        type: "array",
        items: { type: "string" },
        description:
          "Folders to search, each a name or id from folder_list, or \"*\" for all folders except trash (on Fastmail and Zoho also except spam). When omitted, Microsoft searches all folders except trash, and Fastmail and Zoho search the inbox only. Microsoft searches at most 4 named folders.",
      },
      limit: count(1, 100, "Messages per page. 20 when omitted."),
      offset: count(0, null, "Start of the page: next_offset from the previous page. 0 when omitted."),
    })),
  tool("email_read", "Read a message", "read:email", READ,
    "Returns one message: sender, recipients, subject, date, plain-text body and a list of its attachments. A long body comes in parts: body_truncated true means the next part starts at body_next_offset. Does not mark the message as read.",
    object({
      ...MAILBOX,
      message_id: MESSAGE_ID,
      include_html: flag("true also returns the sanitized HTML body."),
      include_attachments: INLINE_FILES,
      body_offset: count(0, null, "Start of the plain-text part: body_next_offset from the previous result."),
      body_html_offset: count(0, null, "Start of the HTML part: body_html_next_offset from the previous result."),
      body_max_chars: count(0, 50000, "Body characters to return. 8000 when omitted. 0 returns headers only."),
    }, ["message_id"])),
  tool("email_read_batch", "Read several messages", "read:email", READ,
    "Returns up to 50 messages by id in one call. An id that cannot be read is listed in errors and the rest are still returned. A body longer than body_max_chars is cut and marked body_truncated. Does not mark messages as read.",
    object({
      ...MAILBOX,
      message_ids: messageIds(50, "Ids of the messages to read. Duplicates are ignored."),
      include_html: flag("true also returns each sanitized HTML body."),
      include_attachments: INLINE_FILES,
      body_max_chars: count(0, 50000, "Body characters per message. 2000 when omitted. 0 returns headers only."),
    }, ["message_ids"])),
  tool("email_thread", "Read a conversation", "read:email", READ,
    "Returns the messages in the conversation that one message belongs to, across folders, oldest first. Old replies and replies with a changed subject can be missing. partial true means the answer is incomplete, and partial_reason says why. Does not mark messages as read.",
    object({
      ...MAILBOX,
      message_id: text("Id of any message in the conversation.", { minLength: 1 }),
      limit: count(1, 50, "How many of the most recent messages to return. 20 when omitted."),
      include_html: flag("true also returns each sanitized HTML body."),
      body_max_chars: count(0, 50000, "Body characters per message. 2000 when omitted. 0 returns headers only."),
    }, ["message_id"])),
  tool("email_attachment", "Download an attachment", "read:email", READ,
    "Returns one attachment as a file, with its name, type and size. The attachment is chosen by content_id, attachment_index or filename; none is needed when the message has one attachment. A file too large for one answer, about 10 MB in Claude, is refused. Changes nothing.",
    object({
      ...MAILBOX,
      message_id: MESSAGE_ID,
      attachment_index: count(0, null, "Zero-based position in the message's attachments list. filename is then ignored."),
      filename: text("Exact file name of the attachment. Not case-sensitive."),
      content_id: text("Content-ID of an inline image shown in the HTML body. attachment_index and filename are then ignored."),
    }, ["message_id"])),
  tool("email_extract", "Read an attachment as text", "read:email", READ,
    "Returns the text of one attachment: PDF, Word, .xlsx, .pptx, OpenDocument, RTF, EPUB, email, calendar, contact, archive and plain-text files up to 25 MB. Long text is cut and marked truncated. Images and scanned pages come back as images, without text recognition. Changes nothing.",
    object({
      ...MAILBOX,
      message_id: MESSAGE_ID,
      attachment_index: count(0, null, "Zero-based position in the message's attachments list. filename is then ignored. Optional when the message has one attachment."),
      filename: text("Exact file name of the attachment. Not case-sensitive."),
    }, ["message_id"])),
  tool("draft_list", "List drafts", "manage:drafts", READ,
    "Lists the drafts saved in one mailbox with their id, subject, recipients and creation time, without the text. Changes nothing.",
    object({ ...MAILBOX, limit: count(1, 50, "Maximum number of drafts to return. 20 when omitted.") })),
  tool("draft_read", "Read a draft", "manage:drafts", READ,
    "Returns one draft that has not been sent: recipients, subject, text and attachment names. Changes nothing.",
    object({ ...MAILBOX, draft_id: DRAFT_ID }, ["draft_id"])),
  tool("send_status", "Check a send", "read:email", READ,
    "Reports what happened to an earlier send by this person from one of the connected mailboxes, from MCPEmails' own records: for example sent, in_progress, failed or not_found. Takes exactly one of idempotency_key or send_id. Sends nothing.",
    object({
      idempotency_key: text("The idempotency_key the send used.", { minLength: 1, maxLength: 200 }),
      send_id: text("The send_id the send returned."),
    })),
  tool("draft_create", "Create a draft", "manage:drafts", write(false),
    "Saves a new draft in the mailbox's Drafts folder and returns its id. Each call makes another draft. Nothing is sent.",
    object({
      ...MAILBOX,
      to: addresses("To recipients. A draft can have none."),
      cc: addresses("Cc recipients."),
      bcc: addresses("Bcc recipients."),
      subject: text("Subject line.", { maxLength: 989 }),
      body: text("Plain-text body.", { minLength: 1 }),
      html_body: text("HTML version of the body."),
      attachments: FILES,
      include_signature: SIGNATURE,
      ...RETRY,
    }, ["body"])),
  tool("draft_reply", "Create a reply draft", "manage:drafts", write(false),
    "Saves a draft that answers an existing message, with the original quoted below the text. It is addressed to the message's Reply-To address, or to its sender when there is none. Each call makes another draft. Nothing is sent.",
    object({
      ...MAILBOX,
      message_id: MESSAGE_ID,
      body: text("Plain-text body of the reply.", { minLength: 1 }),
      html_body: text("HTML version of the reply."),
      reply_all: flag("true also addresses the original To and Cc recipients. Only the sender when omitted."),
      attachments: FILES,
      include_signature: SIGNATURE,
      ...RETRY,
    }, ["message_id", "body"])),
  tool("draft_update", "Change a draft", "manage:drafts", write(false),
    "Overwrites the fields given on a saved draft, at least one, and keeps the others; the earlier version cannot be restored. A reply draft keeps its quoted original. On Fastmail and Zoho the draft gets a new id, returned in the result, and the old id stops working. Nothing is sent.",
    object({
      ...MAILBOX,
      draft_id: DRAFT_ID,
      to: addresses("New To recipients, replacing the stored ones. An empty list removes them."),
      cc: addresses("New Cc recipients, replacing the stored ones. An empty list removes them."),
      bcc: addresses("New Bcc recipients, replacing the stored ones. An empty list removes them."),
      subject: text("New subject line.", { minLength: 1, maxLength: 989 }),
      body: text("New plain-text body."),
      html_body: text("New HTML body. Used only together with body."),
      attachments: ATTACHMENTS("Files to add, 15 MB in total. Files already on the draft stay."),
      include_signature: SIGNATURE,
      ...RETRY,
    }, ["draft_id"])),
  tool("draft_delete", "Delete a draft", "manage:drafts", write(true),
    "Deletes one saved draft without sending it. This connection cannot restore it: on Fastmail and Zoho the draft is erased, and on Microsoft only the mailbox's own recovery may bring it back.",
    object({ ...MAILBOX, draft_id: DRAFT_ID, ...RETRY }, ["draft_id"])),
  tool("draft_send", "Send a draft", "send:email", SEND,
    "Sends a saved draft and removes it from Drafts. At least one recipient is needed, on the draft or in the call. The email leaves the mailbox and cannot be recalled.",
    object({
      ...MAILBOX,
      draft_id: DRAFT_ID,
      to: addresses("To recipients, replacing the stored ones."),
      cc: addresses("Cc recipients, replacing the stored ones."),
      bcc: addresses("Bcc recipients, replacing the stored ones."),
      send_anyway: SEND_ANYWAY,
      ...RETRY,
    }, ["draft_id"])),
  tool("email_send", "Send an email", "send:email", SEND,
    "Sends a new email from a connected mailbox. The email leaves the mailbox and cannot be recalled. Each call sends another email, except a repeat with the same idempotency_key.",
    object({
      ...MAILBOX,
      to: addresses("To recipients.", { minItems: 1, maxItems: 50 }),
      cc: addresses("Cc recipients."),
      bcc: addresses("Bcc recipients."),
      reply_to: text("Address that replies go to instead of the sender.", { format: "email" }),
      subject: text("Subject line.", { minLength: 1, maxLength: 989 }),
      body: text("Plain-text body.", { minLength: 1 }),
      html_body: text("HTML version of the body."),
      attachments: FILES,
      include_signature: SIGNATURE,
      ...RETRY,
    }, ["to", "subject", "body"])),
  tool("email_reply", "Reply to an email", "send:email", SEND,
    "Sends a reply to an existing message, with the original quoted below the text. It goes to the message's Reply-To address, or to its sender when there is none. The email leaves the mailbox and cannot be recalled.",
    object({
      ...MAILBOX,
      message_id: MESSAGE_ID,
      body: text("Plain-text body of the reply.", { minLength: 1 }),
      html_body: text("HTML version of the reply."),
      reply_all: flag("true also sends to the original To and Cc recipients, up to 50 recipients. Only the sender when omitted."),
      cc: addresses("Extra Cc recipients."),
      bcc: addresses("Bcc recipients."),
      attachments: FILES,
      include_signature: SIGNATURE,
      send_anyway: SEND_ANYWAY,
      ...RETRY,
    }, ["message_id", "body"])),
  tool("email_forward", "Forward an email", "send:email", SEND,
    "Sends an existing message on to other recipients, with an optional note above it. The email leaves the mailbox and cannot be recalled. An original over 40 MB is refused on Fastmail and Zoho.",
    object({
      ...MAILBOX,
      message_id: MESSAGE_ID,
      to: addresses("To recipients.", { minItems: 1, maxItems: 50 }),
      cc: addresses("Cc recipients."),
      bcc: addresses("Bcc recipients."),
      body: text("Plain-text note placed above the forwarded message."),
      html_body: text("HTML version of the note."),
      include_attachments: flag("Whether to include the original's attachments. Included when omitted. Images shown in the body are included either way."),
      as_attachment: flag("true attaches the original message as an .eml file instead of showing it in the body. On Microsoft the original can then be up to 25 MB."),
      attachments: FILES,
      include_signature: SIGNATURE,
      ...RETRY,
    }, ["message_id", "to"])),
  tool("email_move", "Move a message", "manage:folders", write(true),
    "Moves one message to another folder in the same mailbox. It can be moved back. On Fastmail and Zoho the message gets a new id, returned as new_message_id when it is known.",
    object({ ...MAILBOX, message_id: MESSAGE_ID, destination_folder_id: DESTINATION, ...RETRY }, ["message_id", "destination_folder_id"])),
  tool("email_move_batch", "Move several messages", "manage:folders", write(true),
    "Moves up to 500 messages to another folder in the same mailbox and reports the outcome of each. They can be moved back. A large batch can stop before the end; remaining_message_ids then lists the messages left untouched. On Fastmail and Zoho moved messages get new ids.",
    object({
      ...MAILBOX,
      message_ids: messageIds(500, "Ids of the messages to move. Duplicates are ignored."),
      destination_folder_id: DESTINATION,
      ...RETRY,
    }, ["message_ids", "destination_folder_id"])),
  tool("email_copy", "Copy a message", "manage:folders", write(false),
    "Copies one message into another folder in the same mailbox. The original stays where it is. Each call makes another copy.",
    object({ ...MAILBOX, message_id: MESSAGE_ID, destination_folder_id: DESTINATION, ...RETRY }, ["message_id", "destination_folder_id"])),
  tool("email_flag", "Mark messages", "manage:folders", write(true),
    "Marks up to 500 messages as read or unread, or adds or removes their flag or answered mark. The opposite flag_action reverses it. On Microsoft, answered and unanswered are refused and nothing changes.",
    object({
      ...MAILBOX,
      message_ids: messageIds(500, "Ids of the messages to mark. Duplicates are ignored."),
      flag_action: text("The mark to set on every message.", { enum: ["read", "unread", "flag", "unflag", "answered", "unanswered"] }),
      ...RETRY,
    }, ["message_ids", "flag_action"])),
  tool("email_archive", "Archive a message", "manage:folders", write(true),
    "Moves one message to the mailbox's archive folder, where it is kept. It can be moved back. On Fastmail and Zoho the archive folder is created if there is none, and the message gets a new id.",
    object({ ...MAILBOX, message_id: MESSAGE_ID, ...RETRY }, ["message_id"])),
  tool("email_delete", "Delete a message", "delete:email", write(false),
    "Moves one message to Trash (Deleted Items on Microsoft), where it can be moved back. On Fastmail and Zoho it gets a new id there, returned as new_message_id when it is known. With permanent true the message skips Trash and this cannot be undone: Fastmail and Zoho erase it, and Microsoft hides it from the mailbox and removes it after its retention period.",
    object({
      ...MAILBOX,
      message_id: MESSAGE_ID,
      permanent: flag("true deletes the message permanently instead of moving it to Trash. Moved to Trash when omitted."),
      ...RETRY,
    }, ["message_id"])),
  tool("email_delete_batch", "Delete several messages", "delete:email", write(false),
    "Moves up to 500 messages to Trash (Deleted Items on Microsoft), where they can be moved back, and reports the outcome of each. With permanent true they skip Trash and this cannot be undone: Fastmail and Zoho erase them, and Microsoft hides them from the mailbox and removes them after its retention period. A large batch can stop before the end; remaining_message_ids then lists the messages left untouched.",
    object({
      ...MAILBOX,
      message_ids: messageIds(500, "Ids of the messages to delete. Duplicates are ignored."),
      permanent: flag("true deletes the messages permanently instead of moving them to Trash. Moved to Trash when omitted."),
      ...RETRY,
    }, ["message_ids"])),
  tool("folder_create", "Create a folder", "manage:folders", write(false),
    "Creates a folder in one mailbox and returns its id. If a folder with that name exists, its id is returned and nothing is created. On Microsoft, a name such as Parent/Child creates a folder inside another one.",
    object({ ...MAILBOX, name: text("Name of the new folder.", { minLength: 1, maxLength: 255 }) }, ["name"])),
  tool("folder_rename", "Rename a folder", "manage:folders", write(false),
    "Renames a folder. The messages in it stay. On Fastmail and Zoho the folder id is the name with its parent folders, so the id changes too: folder_id in the result is the new one.",
    object({
      ...MAILBOX,
      folder_id: FOLDER_ID,
      new_name: text("New name of the folder. On Fastmail and Zoho this is the full name, parent folders included.", { minLength: 1, maxLength: 255 }),
    }, ["folder_id", "new_name"])),
  tool("folder_delete", "Delete a folder", "manage:folders", write(false),
    "Deletes a folder together with the messages in it; on Microsoft its subfolders are deleted too. This connection cannot undo it, and whether the messages can still be recovered depends on the provider. A folder that holds messages also needs the delete:email permission.",
    object({ ...MAILBOX, folder_id: FOLDER_ID }, ["folder_id"])),
];
