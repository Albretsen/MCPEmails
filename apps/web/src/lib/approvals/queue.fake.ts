type Row = Record<string, unknown>;

/** approve_and_queue_send (20261223120000) over in-memory tables, for tests. */
export function approveAndQueueFake(approvals: Row[], sends: Row[], args: Row): boolean {
  const row = approvals.find(a => a.id === args.p_approval_id && a.workspace_id === args.p_workspace_id &&
    a.status === 'pending' && a.revision === args.p_revision &&
    (!a.expires_at || Date.parse(String(a.expires_at)) > Date.now()) &&
    (args.p_inbox_id === undefined || a.inbox_id === args.p_inbox_id) &&
    (args.p_created_at === undefined || a.created_at === args.p_created_at));
  if (!row) return false;
  Object.assign(row, { status: 'approved', decided_at: args.p_decided_at, decided_by: args.p_user_id, decided_via: args.p_via });
  sends.push({ workspace_id: row.workspace_id, inbox_id: row.inbox_id, payload: { approval_id: row.id },
    payload_encrypted: false, send_at: row.send_at ?? args.p_send_at, status: 'pending' });
  return true;
}

/** What PostgREST answers while a function is not there yet. */
export const missingFunction = { code: 'PGRST202', message: 'Could not find the function' };
