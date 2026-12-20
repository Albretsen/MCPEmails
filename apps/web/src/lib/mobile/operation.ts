export const reads = ['email_list', 'email_search', 'email_read', 'email_read_batch', 'email_thread', 'email_extract', 'email_attachment'];
export const drafts = ['draft_create', 'draft_reply', 'draft_update', 'draft_delete'];
export const sends = ['draft_send', 'email_reply', 'email_send', 'email_forward'];
export const operations = [...reads, ...drafts, ...sends];
type Event = { tool_name: string; created_at: string; status: string; error_code: string | null };
export function operation(row: Event | undefined) {
  if (!row || !operations.includes(row.tool_name)) return null;
  const code = row.error_code?.toLowerCase() ?? '';
  const kind = reads.includes(row.tool_name) ? 'read' : drafts.includes(row.tool_name) ? 'draft' : 'send';
  const outcome = row.status === 'success' ? 'success'
    : row.status === 'rate_limited' || /rate_limit|too_many_requests/.test(code) ? 'limit'
    : /timeout|timed_out/.test(code) ? 'timeout'
    : /invalid_folder|folder_not_found/.test(code) ? 'folder'
    : /permission|scope|forbidden|unauthorized|access_denied/.test(code) ? 'permission'
    : /smtp/.test(code) ? 'smtp'
    : row.status === 'error' || row.status === 'failed' ? 'failed' : 'unknown';
  return { kind, outcome, at: new Date(row.created_at).toISOString() };
}
