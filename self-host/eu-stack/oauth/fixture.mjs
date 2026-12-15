// Process-local doubles for the web application's external dependencies.
// No Supabase project, provider, billing, analytics or persistent session.
import assert from 'node:assert/strict';

export const fixture = { user: null, state: null, mailbox: null };
export const NextRequest = Request;
export const NextResponse = Response;
export function after() {} // Do not schedule billing or analytics jobs.

const db = {
  auth: { getUser: () => ({ data: { user: fixture.user } }) },
  from(table) {
    if (table === 'inboxes') return {
      upsert(row) {
        assert.equal(fixture.mailbox, null);
        fixture.mailbox = row;
        return {};
      },
    };
    if (table === 'workspaces') return {
      select: () => ({ eq: () => ({ maybeSingle: () => ({ data: null }) }) }),
    };
    assert.equal(table, 'oauth_states');
    let row = fixture.state;
    let deleting = false;
    function result() {
      if (deleting && row) fixture.state = null;
      return { data: row };
    }
    return {
      insert(values) {
        fixture.state = { id: crypto.randomUUID(), ...values };
        return {};
      },
      select() { return this; },
      delete() { deleting = true; return this; },
      eq(key, value) { if (row?.[key] !== value) row = null; return this; },
      gt(key, value) { if (!(row?.[key] > value)) row = null; return this; },
      single: result,
      maybeSingle: result,
      then(resolve) { resolve(result()); },
    };
  },
};

export const createClient = () => db;
export const createServiceRoleClient = () => db;
export const resolveActiveWorkspaceId = () => 'synthetic-workspace';
export const fetchWorkspaceRole = () => 'owner';
export const canManageInboxes = role => role === 'owner';
export const resolveEffectiveWorkspacePlan = () => ({ resolved: true, plan: 'solo' });
export const loadGmailOAuthCapState = () => ({ closed: false });
export const decideGmailOAuthAccess = () => ({ allowed: true });
export const inboxExistsForEmail = () => false;
export const checkInboxLimit = () => ({ plan: 'solo', atLimit: false });
export const checkPrivateInboxLimit = () => ({ atLimit: false });
export const checkConnectTarget = () => ({ ok: true });
export const findOtherProviderInbox = () => ({ conflict: false });
export const connectedInAnotherAccount = () => false;
export const mailboxConsent = () => ({});
export const clientGuidePath = () => '/dashboard';
export const INSUFFICIENT_ROLE_REDIRECT_CODE = 'insufficient_role';
export const INBOX_OWNED_BY_OTHER_CODE = 'owned_by_other';
export const PRIVATE_INBOX_LIMIT_CODE = 'private_limit';
export const INBOX_EXISTS_OTHER_PROVIDER = 'conflict';
export const CONNECTED_ELSEWHERE_PARAM = 'elsewhere';
export function recordProductFunnelEvent() {}
export function recordOAuthCallbackFailure() {}
export {
  unexpected as contactCallback, unexpected as calendarCallback,
  unexpected as googleCalendarCallback, unexpected as handleCloudStorageCallback,
  unexpected as recordInboxCapHit, unexpected as syncMailboxAddonForWorkspace,
  unexpected as alertGmailOAuthCapClosed, unexpected as captureError,
};
function unexpected() { throw Error('Unexpected service call'); }
