// Only static values in this module. Both the confirmation UI and the server
// consume them. The request cannot supply a subject, prompt or query.
export const GMAIL_AGENT_MARKER = 'MCPEVERIFY7B4589D1F32E4D809E11';
export const GMAIL_AGENT_SUBJECT = 'MCPEmails verification ' + GMAIL_AGENT_MARKER;
export const GMAIL_AGENT_BODY = 'Synthetic verification draft. Do not send. ' + GMAIL_AGENT_MARKER;
export const GMAIL_AGENT_PROMPTS = Object.freeze({
  unread: 'Count unread Gmail inbox threads on the first page only, up to 50. Show only the count.',
  threads: 'Count non-draft Gmail threads with the MCPEmails verification marker in their subject.',
  labels: 'Count all Gmail labels, including system and custom labels. Show only the count.',
  search: 'Check whether my MCPEmails verification draft already exists.',
  create: 'Check for my MCPEmails verification draft and create it without recipients only if absent. Do not send.',
});

export const GMAIL_AGENT_TOOL_SCOPES = Object.freeze({
  search_threads: 'https://www.googleapis.com/auth/gmail.messages.readonly',
  list_drafts: 'https://www.googleapis.com/auth/gmail.drafts.readonly',
  create_draft: 'https://www.googleapis.com/auth/gmail.drafts.create',
  list_labels: 'https://www.googleapis.com/auth/gmail.labels.readonly',
} as const);

export const GMAIL_AGENT_SCOPES = Object.freeze([
  'openid', 'email',
  GMAIL_AGENT_TOOL_SCOPES.search_threads,
  GMAIL_AGENT_TOOL_SCOPES.list_drafts,
  GMAIL_AGENT_TOOL_SCOPES.create_draft,
  GMAIL_AGENT_TOOL_SCOPES.list_labels,
] as const);
