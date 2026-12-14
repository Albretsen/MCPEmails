// Offline compatibility inventory, 2026-12-14. No dispatcher imports this file.
// Keys are the normalized per-operation names in supabase/functions/mcp-server/index.ts
// (CONSOLIDATED_SPECS.*.actions.*.legacy), never inferred from arbitrary arguments.
// https://developers.google.com/workspace/gmail/api/reference/mcp
// https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server
// https://developers.google.com/workspace/guides/configure-mcp-security
// https://developers.google.com/workspace/guides/mcp-elicitation
import { GMAIL_AGENT_SCOPES } from './constants.ts';

const reference = 'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/';

// The staging trial covers four fixed tools with granular permissions.
// The broader mailbox inventory below is for planning. Review the minimum
// scope of each future tool before enabling it. Never substitute a filter
// for a local automation.
type GoogleTool =
  | 'search_threads' | 'get_message' | 'get_thread'
  | 'list_labels' | 'create_label' | 'update_label' | 'update_message_labels'
  | 'trash_message' | 'send_message' | 'reply' | 'forward'
  | 'list_drafts' | 'get_draft' | 'create_draft' | 'update_draft';

type Coverage = 'candidate' | 'partial' | 'gap' | 'local' | 'unknown';
type Review = 'read' | 'write' | 'send' | 'none';

function describe(coverage: Coverage, review: Review, limit: string, ...tools: GoogleTool[]) {
  return Object.freeze({
    enabled: false as const,
    coverage,
    review,
    limit,
    // Candidates for design review only. This is neither a call sequence
    // nor evidence that a specific request or set of arguments is safe.
    candidates: Object.freeze(tools),
    sources: Object.freeze(tools.map(name => reference + name)),
    requirements: tools.length ? requirements : null,
  });
}

// Before any future integration: recheck the acting user, workspace, inbox,
// key scopes and agentic grant for each call. Preserve all local approvals,
// recipient checks and idempotency controls. Never retry ambiguous writes.
// Google may challenge ANY call, including reads. Only a human may respond
// to the exact form. Bind requestState to the unchanged call and account.
// Until supported, stop on input_required, denial or unknown responses.
const requirements = Object.freeze({
  endpoint: 'https://gmailmcp.googleapis.com/mcp/v1',
  protocol: '2026-07-28',
  // The trial grant does not authorize every candidate in this inventory.
  stagingTrialScopes: GMAIL_AGENT_SCOPES,
  plannedMailboxScopes: 'review-per-tool',
  screenPromptAndResponse: true,
  onInputRequired: 'stop-for-human',
  restFallback: false,
} as const);

const gap = (why: string) => describe('gap', 'none', why);
const local = (why: string) => describe('local', 'none', why);
const search = describe('partial', 'read',
  'Thread results sample up to five messages. Expand and re-filter individual hits. Drafts and policy-filtered mail are excluded. Offset paging and exhaustive results are unsafe.',
  'search_threads', 'get_thread');
const read = describe('partial', 'read',
  'One ID per call. Choose plain text or full content. No inline attachment bytes. Preserve per-message failures and truncation.',
  'get_message');
const bytes = gap('Attachment metadata only. No Gmail MCP download for arbitrary file bytes.');
const sweep = gap('An incomplete thread search cannot authorize a destructive message sweep.');
const move = describe('partial', 'write',
  'One message and resolved label IDs only. Add target and remove INBOX. Reject TRASH and SPAM as ordinary labels.',
  'update_message_labels');
const copy = describe('partial', 'write',
  'Gmail copies by adding a label without removing INBOX. Reject special destinations. No atomic batch.',
  'update_message_labels');
const trash = describe('partial', 'write',
  'Trash only. Refuse permanent deletion. Bind confirmation to each message, never the whole thread.',
  'trash_message');
const outgoing = 'Default sender only. No custom From, Reply-To or arbitrary headers. Check signatures and attachment sources. Inline uploads have a combined 25 MB Google limit.';
const unattended = gap('No unattended execution path for Google approval challenges. Keep background jobs disabled.');
const stored = local('MCPEmails records only. Reassess any step that reads or changes Gmail separately.');

const inventory = {
  inbox_list: describe('partial', 'read', 'Local inventory. No Google MCP Send As identity discovery.'),
  inbox_memory: stored,
  inbox_review_start: stored,
  inbox_review_finish: stored,
  inbox_review_discard: stored,
  inbox_shortcut_save: stored,
  inbox_shortcut_remove: stored,
  inbox_shortcut_use: stored,
  email_list: search,
  email_search: search,
  email_read: read,
  email_read_batch: read,
  email_thread: describe('partial', 'read', 'Resolve message_id to threadId. Drafts are omitted.', 'get_message', 'get_thread'),
  email_attachment: bytes,
  email_extract: bytes,
  email_original: describe('partial', 'read',
    'RAW only for simple body-only MIME. No reconstructed .eml for attachments, inline images, invites or complex MIME.', 'get_message'),
  email_save_to_cloud: gap('Requires source bytes and separate storage authorization. No automatic cross-service transfer.'),
  invoice_status: stored,
  send_status: stored,
  contact_search: describe('partial', 'read',
    'Bounded header scan only. Omitted messages change counts. No People API access.', 'search_threads', 'get_thread'),
  folder_list: describe('candidate', 'read', 'Map Gmail label IDs and counts to folders.', 'list_labels'),
  folder_create: describe('candidate', 'write', 'User labels only. Avoid implicit parent creation.', 'create_label'),
  folder_rename: describe('candidate', 'write', 'Resolve the existing user label ID before changing displayName.', 'update_label'),
  folder_delete: gap('No delete_label tool. Removing a label from messages is different.'),
  email_move: move,
  email_move_batch: move,
  email_copy: copy,
  email_copy_batch: copy,
  email_flag: describe('partial', 'write', 'Map read/unread and star/unstar to UNREAD and STARRED per message.', 'update_message_labels'),
  email_archive: describe('candidate', 'write', 'Remove INBOX from the selected message only.', 'update_message_labels'),
  email_delete: trash,
  email_delete_batch: trash,
  email_search_and_delete: sweep,
  email_search_and_move: sweep,
  email_send: describe('partial', 'send', outgoing, 'send_message'),
  email_reply: describe('partial', 'send', outgoing + ' Confirm replyAll recipients.', 'reply'),
  email_forward: describe('partial', 'send',
    outgoing + ' One message only. Original attachments are included. Refuse requests to omit them or forward as .eml.', 'forward'),
  draft_list: describe('partial', 'read', 'Use list_drafts even on empty pages with a continuation token. Check omittedContent.', 'list_drafts'),
  draft_read: describe('partial', 'read', 'Read the current draft ID. No local revision guarantee.', 'get_draft'),
  draft_create: describe('candidate', 'write', 'Reconcile signatures, attachments and uploaded files before creating.', 'create_draft'),
  draft_reply: describe('partial', 'write', 'replyToMessageId appends the original body. Verify recipients and reply-all behavior.', 'create_draft'),
  draft_update: describe('partial', 'write',
    'Merge preserves empty fields. Reject clears and unverified attachment or concurrent edits.', 'get_draft', 'update_draft'),
  draft_send: describe('partial', 'send',
    'Review fresh contents and recipients. No atomic revision guard. Never send a stale draft or silently drop overrides.', 'get_draft', 'send_message'),
  draft_editor_save: gap('No atomic revision check for a card save or send.'),
  draft_editor_hide: stored,
  draft_delete: gap('No delete_draft tool. Trashing a message is not draft deletion.'),
  draft_upload_link: stored,
  signature_get: stored,
  signature_set: stored,
  schedule_create: unattended,
  schedule_cancel: stored,
  schedule_list: stored,
  reminder_follow_up: unattended,
  reminder_snooze: unattended,
  reminder_list: stored,
  reminder_done: stored,
  reminder_cancel: describe('partial', 'write',
    'Cancelling a follow-up is local. Restoring snoozed mail also requires manage:folders and the original message ID.', 'update_message_labels'),
  automation_create: unattended,
  automation_enable: unattended,
  automation_update: unattended,
  automation_preview: gap('No equivalent preview over a complete mailbox search.'),
  automation_list: stored,
  automation_get: stored,
  automation_disable: stored,
  automation_delete: stored,
  automation_runs: stored,
  subscriptions_scan: gap('No equivalent complete subscription scan or List-Unsubscribe header guarantee.'),
  subscriptions_cleanup: gap('No equivalent subscription cleanup tool.'),
} as const;

const unknown = describe('unknown', 'none', 'No reviewed mapping. Stop.');
export function describeGmailOperation(operation: unknown): ReturnType<typeof describe> {
  if (typeof operation !== 'string' || !Object.hasOwn(inventory, operation)) return unknown;
  return inventory[operation as keyof typeof inventory];
}
