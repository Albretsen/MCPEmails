// Only static values in this module. Both the confirmation UI and the server
// consume them. The request cannot supply a subject, prompt or query.
export const GMAIL_AGENT_MARKER = 'MCPEVERIFY7B4589D1F32E4D809E11';
export const GMAIL_AGENT_SUBJECT = 'MCPEmails verification ' + GMAIL_AGENT_MARKER;
export const GMAIL_AGENT_BODY = 'Synthetic verification draft. Do not send. ' + GMAIL_AGENT_MARKER;
export const GMAIL_AGENT_PROMPTS = Object.freeze({
  threads: 'Count non-draft Gmail threads with the MCPEmails verification marker in their subject.',
  labels: 'Count all Gmail labels, including system and custom labels. Show only the count.',
  search: 'Check whether my MCPEmails verification draft already exists.',
  create: 'Check for my MCPEmails verification draft and create it without recipients only if absent. Do not send.',
});
