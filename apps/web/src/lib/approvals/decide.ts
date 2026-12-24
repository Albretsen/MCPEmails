import { PENDING_APPROVAL_COLUMNS, runTolerantly } from './columns';
import { isUnsendableLegacyDraft } from './payload';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * The single place an outbound send is approved or rejected.
 *
 * SECURITY — read `docs/mcp-apps/contract.md` §6 before touching this file.
 * `_meta.ui.visibility` on an MCP tool is a host UI hint, not an authorisation
 * boundary: the server cannot tell an app-originated `tools/call` from a
 * model-originated one. A prompt-injected agent can therefore reach every tool
 * the review card can reach. The mitigation is structural, not cosmetic:
 *
 *   • Approving is reachable ONLY from an authenticated browser session with
 *     an owner/admin role — never from the MCP channel. `approval_decide`
 *     accepts `decision: "reject"` and nothing else.
 *   • Both authenticated callers (the dashboard panel and the /approvals/[id]
 *     review page) funnel through `decideApproval` so the atomic claim and the
 *     `scheduled_sends` dispatcher marker exist on exactly one code path.
 *
 * Do not add a second approve path. Do not relax the `.eq('status','pending')`
 * claim: it is what makes a double-click, a stale review card and two
 * simultaneous reviewers safe.
 *
 * AN APPROVAL IS OF A VERSION (security review 2026-10-16, F-04-02). The MCP
 * channel can still rewrite a pending send (`approval_update`,
 * `approval_schedule`), and every such write bumps `send_approvals.revision`
 * (a trigger, migration 20261016160600). Both approve surfaces submit the
 * revision they RENDERED, and the claim below is `.eq('revision', submitted)`,
 * so a click on a page showing an older version matches no row and is answered
 * `changed`: the UI reloads the current content and the human looks again.
 * Rejecting needs no revision: it is fail-safe whatever the content says.
 */

/** Where the human made the call. Persisted for audit provenance. */
export type DecisionSurface = 'dashboard' | 'review_page' | 'email' | 'slack' | 'mobile_app';

export type ApprovalDecision = 'approve' | 'reject';

export type DecisionFailureCode =
  | 'not_pending'
  | 'expired'
  | 'changed'
  | 'not_sendable'
  | 'usage_limit'
  | 'queue_failed'
  | 'write_failed';

/** What a reviewer is told when the request changed after their page rendered it. */
export const CHANGED_ERROR = 'This request changed after you opened it. Review it again before deciding.';

/**
 * The revision a decision request says it rendered: a positive integer, or
 * null when it sent none or something else (which can never approve).
 */
export function parseRenderedRevision(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : null;
}

export type DecisionOutcome =
  | { ok: true; decision: ApprovalDecision }
  | { ok: false; code: DecisionFailureCode; status: number; error: string };

/** Roles allowed to decide. Mirrored by ApprovalsPanel's `canDecide`. */
export const DECIDING_ROLES = ['owner', 'admin'] as const;

export function canDecide(role: string | null | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

/** True when a still-`pending` row has passed its expiry (if the column exists). */
export function isExpired(approval: { expires_at?: string | null } | null): boolean {
  const expiresAt = approval?.expires_at;
  if (!expiresAt) return false;
  const at = Date.parse(expiresAt);
  return Number.isFinite(at) && at <= Date.now();
}

/** Ask the scheduled-send dispatcher to run now. Never throws. */
export async function kickDispatch(db: any): Promise<void> {
  try {
    const { error } = await db.rpc('dispatch_scheduled_sends');
    if (error) console.warn('[approvals] dispatch_kick_failed', error.message);
  } catch (err) {
    console.warn('[approvals] dispatch_kick_failed', err instanceof Error ? err.message : String(err));
  }
}

export interface DecideArgs {
  /** Service-role client. RLS would reject the status write from a user client. */
  db: any;
  approvalId: string;
  /** Resolved from the approval row itself, never from a client-supplied value. */
  workspaceId: string;
  userId: string;
  decision: ApprovalDecision;
  via: DecisionSurface;
  /**
   * The `revision` of the approval the human was shown, as the page submitted
   * it. Required to approve; null approves nothing.
   */
  revision: number | null;
  /**
   * When an approved send should go, where that is not "now" or the time on the
   * approval. "Approve all" paces its rows with this (approve-all.ts).
   */
  dispatchAt?: string;
  /** Mobile submits the exact displayed incarnation, including on rejection. */
  rendered?: { mailboxId: string; createdAt: string };
  /** False when the caller asks the dispatcher to run itself, once, for many rows. */
  kick?: boolean;
  /** One reading of the allowance shared by decisions made together. */
  allowance?: ForwardAllowance;
}

/**
 * What the allowance has left for rules' forwards.
 *
 * Reads the one definition of the allowance (`workspace_action_allowance`), so
 * this and the edge function's reservation agree. Exempt, in grace and failed
 * lookups are all "no": the allowance is a plan rule, and an outage in it must not
 * stop a person approving a send. The dispatcher's reservation is what enforces.
 */
async function forwardsLeft(db: any, workspaceId: string): Promise<number> {
  const { data, error } = await db
    .rpc('workspace_action_allowance', { p_workspace_id: workspaceId })
    .maybeSingle();
  if (error || !data || data.exempt || data.in_grace || data.cap === null || data.remaining === null) return Infinity;
  // A forward counts when it is sent. One approved a moment ago, in another
  // request, is still on its way and has to come out of what is left.
  const queued = await db.rpc('queued_rule_forwards', { p_workspace_id: workspaceId });
  return data.remaining - (queued.error ? 0 : Number(queued.data) || 0);
}

interface Claim {
  approval: any;
  workspaceId: string;
  userId: string;
  via: DecisionSurface;
  revision: number;
  now: string;
  sendAt: string;
  rendered?: DecideArgs['rendered'];
}

/**
 * approved   approved by this decision, and its one marker is queued
 * missed     no longer that version, or no longer pending
 * waiting    the write failed, and the request still waits
 * unclear    the write failed, and what it did could not be read
 */
type ClaimResult = 'approved' | 'missed' | 'waiting' | 'unclear';

/** After a write without an answer: did this very decision land? */
async function landed(db: any, { approval, workspaceId, userId, via, now }: Claim): Promise<ClaimResult> {
  const { data, error } = await db.from('send_approvals').select('status, decided_at, decided_by, decided_via')
    .eq('id', approval.id).eq('workspace_id', workspaceId).maybeSingle();
  if (error || !data) return 'unclear';
  if (data.status === 'pending') return 'waiting';
  return data.status === 'approved' && data.decided_by === userId && Date.parse(data.decided_at) === Date.parse(now) &&
    (data.decided_via === undefined || data.decided_via === via) ? 'approved' : 'missed';
}

/**
 * Approves the version the person was shown and queues it, in one transaction
 * (20261223120000_approve_and_queue_send.sql). An approved request without a
 * queued send would be gone from every list and never sent.
 */
async function approveAndQueue(db: any, claim: Claim): Promise<ClaimResult> {
  const { approval, workspaceId, userId, via, revision, now, sendAt, rendered } = claim;
  const { data, error } = await db.rpc('approve_and_queue_send', {
    p_approval_id: approval.id, p_workspace_id: workspaceId, p_revision: revision, p_user_id: userId, p_via: via,
    p_decided_at: now, p_send_at: sendAt,
    ...(rendered ? { p_inbox_id: rendered.mailboxId, p_created_at: rendered.createdAt } : {}),
  });
  if (!error) return data === true ? 'approved' : 'missed';
  if (error.code === 'PGRST202' || error.code === '42883') return approveThenQueue(db, claim);
  return landed(db, claim);
}

/**
 * The same as two statements, for a database without the function yet.
 * DELETE THIS once 20261223120000 is applied everywhere.
 */
async function approveThenQueue(db: any, claim: Claim): Promise<ClaimResult> {
  const { approval, workspaceId, userId, via, revision, now, sendAt, rendered } = claim;
  const { data: claimed, error: claimError } = await runTolerantly<any>(
    { status: 'approved', decided_at: now, decided_by: userId, decided_via: via },
    PENDING_APPROVAL_COLUMNS,
    (patch) => {
      const query = db.from('send_approvals').update(patch).eq('id', approval.id)
        .eq('status', 'pending').eq('revision', revision);
      return (rendered ? asRendered(query, workspaceId, rendered) : query).select('id').maybeSingle();
    },
  );
  if (claimError) {
    const result = await landed(db, claim);
    if (result !== 'approved') return result;
  } else if (!claimed) return 'missed';

  const { error: queued } = await db.from('scheduled_sends').insert({
    workspace_id: workspaceId,
    inbox_id: approval.inbox_id,
    payload: { approval_id: approval.id },
    payload_encrypted: false,
    send_at: sendAt,
    status: 'pending',
  });
  if (!queued) return 'approved';
  // The marker may be there although its answer was lost. One canceled by an
  // earlier hold sends nothing, so it does not count. Otherwise release the
  // claim, so the send can be retried rather than silently lost.
  const { data: marker, error: unread } = await db.from('scheduled_sends').select('id')
    .eq('workspace_id', workspaceId).eq('payload_encrypted', false).eq('payload->>approval_id', approval.id)
    .in('status', ['pending', 'sending', 'sent']).limit(1);
  if (unread) return 'unclear';
  if (marker?.length) return 'approved';
  const { error: held } = await runTolerantly(
    { status: 'pending', decided_at: null, decided_by: null, decided_via: null },
    PENDING_APPROVAL_COLUMNS,
    (patch) =>
      db.from('send_approvals').update(patch).eq('id', approval.id).eq('status', 'approved'),
  );
  return held ? 'unclear' : 'waiting';
}

/** Only the exact row the phone displayed, and only while it is live. */
const asRendered = (query: any, workspaceId: string, rendered: { mailboxId: string; createdAt: string }) =>
  query.eq('workspace_id', workspaceId).eq('inbox_id', rendered.mailboxId)
    .eq('created_at', rendered.createdAt).or('expires_at.is.null,expires_at.gt.now');

export interface ForwardAllowance {
  /** Claims room for one forward, or false when there is none. */
  take(): Promise<boolean>;
  /** Gives the room back when that forward was not approved after all. */
  release(): void;
}

/**
 * Reads the allowance once, on first use. A forward counts when it is sent, so
 * decisions made together would each read the same number: they share one of these.
 */
export function forwardAllowance(db: any, workspaceId: string): ForwardAllowance {
  let reading: Promise<number> | undefined;
  let taken = 0;
  return {
    async take() {
      const left = await (reading ??= forwardsLeft(db, workspaceId));
      if (taken >= left) return false;
      taken++;
      return true;
    },
    release() { taken--; },
  };
}

const isRuleForward = (approval: any) =>
  approval.operation === 'email_forward' && typeof approval.triage_rule_name === 'string';

/**
 * Applies a decision to a pending approval.
 *
 * Callers MUST have already established that `userId` is an owner/admin of
 * `workspaceId`; this function re-scopes every statement to that workspace but
 * does not itself authenticate or authorise.
 */
export async function decideApproval({
  db,
  approvalId,
  workspaceId,
  userId,
  decision,
  via,
  revision,
  dispatchAt,
  rendered,
  kick = true,
  allowance = forwardAllowance(db, workspaceId),
}: DecideArgs): Promise<DecisionOutcome> {
  const { data: approval, error } = await db
    .from('send_approvals')
    .select('*')
    .eq('id', approvalId)
    .eq('workspace_id', workspaceId)
    .eq('status', 'pending')
    .maybeSingle();

  if (error || !approval) {
    return {
      ok: false,
      code: 'not_pending',
      status: 409,
      error: 'This approval is no longer pending.',
    };
  }

  if (rendered && (approval.inbox_id !== rendered.mailboxId || approval.created_at !== rendered.createdAt ||
      approval.revision !== revision || revision === null)) {
    return { ok: false, code: 'changed', status: 409, error: CHANGED_ERROR };
  }
  const now = new Date().toISOString();

  // An expired request must never be sendable, even by an authorised human
  // arriving from a stale review card. Retire the row so the next visit reads
  // a terminal state rather than a live one. Dated at its own deadline, with no
  // `decided_via`, because nobody decided it: pressing a button afterwards changed
  // nothing. (The MCP tools and retention write it the same way.)
  if (isExpired(approval)) {
    await db
      .from('send_approvals')
      .update({ status: 'expired', decided_at: approval.expires_at })
      .eq('id', approvalId)
      .eq('status', 'pending');
    return {
      ok: false,
      code: 'expired',
      status: 409,
      error: 'This approval expired before it was decided.',
    };
  }

  if (decision === 'approve') {
    // The page must say which version it showed, and it must be this one. A
    // missing revision (a page rendered before this check existed) is treated
    // as stale, never as "any version".
    if (revision === null || approval.revision !== revision) {
      return { ok: false, code: 'changed', status: 409, error: CHANGED_ERROR };
    }
    // The dispatcher would refuse it anyway; approving it would only queue a
    // send that fails. Both UIs disable Approve for it; this is the backstop.
    if (isUnsendableLegacyDraft(approval)) {
      return {
        ok: false,
        code: 'not_sendable',
        status: 409,
        error:
          'This draft send was prepared before a copy of the draft was recorded, so it cannot be sent. Reject it and send the draft again.',
      };
    }
    // A rule's forward counts when it is sent, so this is the moment the allowance
    // is its business. Refused here it stays pending and can be approved once the
    // allowance is back, inside its expiry. The dispatcher checks again, for the
    // approvals that pass this together.
    const counted = isRuleForward(approval);
    if (counted && !(await allowance.take())) {
      return {
        ok: false,
        code: 'usage_limit',
        status: 409,
        error:
          'This workspace has used its included actions for this period, so this forward cannot be sent yet. It stays here until it expires.',
      };
    }
    // Atomic claim: only one caller can move pending → approved, and only for
    // the revision it rendered. An edit landing between the read above and
    // this write bumps the revision, so the claim matches nothing.
    //
    // The same step queues the send. The edge dispatcher resolves the encrypted
    // approval snapshot and invokes its original outbound operation. The marker
    // contains no email content, and it is the ONLY dispatch path: the dashboard
    // panel, the review page and the phone all land here.
    const result = await approveAndQueue(db, {
      approval, workspaceId, userId, via, revision, now, rendered, sendAt: approval.send_at ?? dispatchAt ?? now,
    });
    if (counted && (result === 'missed' || result === 'waiting')) allowance.release();
    if (result === 'missed') {
      // Lost to an edit (still pending, newer revision) or to another decision.
      const { data: current } = await db
        .from('send_approvals')
        .select('status, revision')
        .eq('id', approvalId)
        .eq('workspace_id', workspaceId)
        .maybeSingle();
      if (current?.status === 'pending' && current.revision !== revision) {
        return { ok: false, code: 'changed', status: 409, error: CHANGED_ERROR };
      }
      return {
        ok: false,
        code: 'not_pending',
        status: 409,
        error: 'This approval is no longer pending.',
      };
    }
    if (result === 'waiting') {
      return {
        ok: false,
        code: 'queue_failed',
        status: 500,
        error: 'Could not queue this approved email.',
      };
    }
    if (result === 'unclear') {
      return {
        ok: false,
        code: 'write_failed',
        status: 500,
        error: 'Could not confirm this decision. Reload to see whether it was recorded.',
      };
    }

    // Send now rather than on the next per-minute cron tick: the person just
    // pressed Approve and is watching. `dispatch_scheduled_sends()` is what the
    // cron calls (pg_net POST to the mcp-server dispatcher, returns at once),
    // and the dispatcher's pending -> sending claim makes racing the cron safe.
    // A failure here is logged only: the row is queued and the cron sends it.
    if (kick && (!approval.send_at || Date.parse(approval.send_at) <= Date.now())) {
      await kickDispatch(db);
    }

    return { ok: true, decision: 'approve' };
  }

  const { data: rejected, error: updated } = await runTolerantly(
    { status: 'rejected', decided_at: now, decided_by: userId, decided_via: via },
    PENDING_APPROVAL_COLUMNS,
    (patch) => {
      const query = db.from('send_approvals').update(patch).eq('id', approvalId).eq('status', 'pending');
      return rendered ? asRendered(query, workspaceId, rendered).eq('revision', revision).select('id').maybeSingle() : query;
    },
  );
  if (rendered && !updated && !rejected) return { ok: false, code: 'changed', status: 409, error: CHANGED_ERROR };
  if (updated) {
    return {
      ok: false,
      code: 'write_failed',
      status: 500,
      error: 'Could not record decision.',
    };
  }

  return { ok: true, decision: 'reject' };
}
