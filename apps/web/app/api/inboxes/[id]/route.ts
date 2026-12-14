import { isStaging } from '@/lib/env/app-env';
import { NextRequest, NextResponse, after } from 'next/server';
import { syncMailboxAddonForWorkspace } from '@/lib/stripe/mailbox-addon';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { decryptToken } from '@/lib/crypto';
import { cancelQueuedMail, revokeGoogleGrant, revokeOutlookToken } from '@/lib/inboxes/teardown';
import {
  sanitizeSignatureHtml,
  SIGNATURE_HTML_MAX_LENGTH,
} from '@/lib/sanitizeSignatureHtmlServer';
import {
  PENDING_INBOX_COLUMNS,
  runTolerantly,
  selectTolerantly,
} from '@/lib/approvals/columns';
import { normalizeSenderName } from '@/lib/inboxes/sender-name';
import { isRelayMode } from '@/lib/email/relay-mode';
import { CARD_LISTING_STALE } from '@/lib/mcp/card-listing';
import {
  canManageMailbox,
  canManageWorkspace,
  fetchWorkspaceRole,
  insufficientRoleBody,
  mailboxManageRefusal,
} from '@/lib/workspace/roles';
import type { Database } from '@/types/database.types';

type InboxUpdate = Database['public']['Tables']['inboxes']['Update'];

/**
 * DELETE /api/inboxes/[id]
 *
 * Disconnects an inbox:
 *  1. Authenticate the user.
 *  2. Fetch the inbox via the RLS-scoped client. The inboxes SELECT policy
 *     guarantees the row is in a workspace the user belongs to and is not
 *     already soft-deleted, so a returned row is proof of authorization.
 *     Then the role check: viewers may not disconnect.
 *  3. Best-effort revoke the OAuth grant with the email provider (tokens read
 *     with the service-role client). Failures are logged but never block
 *     local cleanup.
 *  4. Clear all credential columns, set status = 'revoked', and soft-delete
 *     (deleted_at = now()) in a single update.
 *  5. Write a token_revoked event to auth_logs.
 *
 * Steps 3 to 5 use the service-role client. They cannot run under the user's
 * RLS context: setting deleted_at moves the row out of the inboxes SELECT
 * policy (deleted_at IS NULL), which Postgres rejects as "new row violates
 * row-level security policy"; and auth_logs has no INSERT policy for
 * authenticated users (all writes are service-role). Authorization is already
 * established in step 2, and every service-role write is scoped to the inbox
 * id AND its workspace_id.
 *
 * Soft-delete (rather than hard delete) lets the same email address be
 * reconnected later via a fresh OAuth flow, and preserves activity_log rows
 * that reference the inbox id.
 */

// Provider revocation lives in lib/inboxes/teardown.ts, shared with workspace
// and account deletion. Best effort: errors are caught at the call site so a
// provider outage never blocks local cleanup.

// ─── Route handler ────────────────────────────────────────────────────────────

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id: inboxId } = await params;

  if (!inboxId || typeof inboxId !== 'string' || inboxId.length > 100) {
    return NextResponse.json({ error: 'Invalid inbox ID.' }, { status: 400 });
  }

  const supabase = await createClient();

  // 1. Authenticate the requesting user.
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  // 2. Fetch the inbox via the RLS-scoped client. The SELECT policy enforces
  //    that the row belongs to one of the user's workspaces and is not already
  //    deleted, so a returned row authorizes the disconnect. Non-secret
  //    columns only: authenticated cannot read the encrypted credentials
  //    (20261016160200); step 3 reads them with the service-role client.
  const { data: visibleInbox } = await supabase
    .from('inboxes')
    .select('id, workspace_id, provider, imap_host, visibility, owner_user_id')
    .eq('id', inboxId)
    .is('deleted_at', null)
    .single();

  // 2a. A COMPANY mailbox shared with chosen people the caller is not one of
  //     is hidden from the RLS read above, but a workspace owner or admin
  //     controls it and may still disconnect it (the Inboxes page lists it
  //     for them). The row is read with the service role and the caller's
  //     role is checked in ITS workspace. Someone else's PERSONAL mailbox is
  //     never reachable this way: only the person who connected it may
  //     disconnect it. Anyone else gets the same 404 as a missing id.
  let inbox = visibleInbox;
  if (!inbox) {
    const { data: hidden } = await createServiceRoleClient()
      .from('inboxes')
      .select('id, workspace_id, provider, imap_host, visibility, owner_user_id')
      .eq('id', inboxId)
      .is('deleted_at', null)
      .maybeSingle();
    const hiddenRole = hidden && hidden.visibility === 'company'
      ? await fetchWorkspaceRole(supabase, hidden.workspace_id, user.id)
      : null;
    if (hidden && hidden.visibility === 'company' && canManageWorkspace(hiddenRole)) inbox = hidden;
  }

  if (!inbox) {
    return NextResponse.json({ error: 'Inbox not found.' }, { status: 404 });
  }

  const workspaceId = inbox.workspace_id;

  // 2b. Membership is not permission. Step 2 only proves the caller belongs to
  //     the inbox's workspace, and this handler revokes the provider OAuth
  //     grant and soft-deletes the mailbox for EVERYONE in that workspace. A
  //     real `viewer` member of somebody else's workspace was proven to reach
  //     this point against production (a random id answered 404 "Inbox not
  //     found", which is the answer of a route that never consulted role; a
  //     real id would have destroyed the connection). Viewers are read-only.
  //     See lib/workspace/roles.ts for where the inbox line is drawn and why.
  //     Since per-mailbox access (20261201220000) the role alone is not
  //     enough either: a company mailbox is disconnected by owner/admin only,
  //     a personal one by the person who connected it (canManageMailbox).
  const callerRole = await fetchWorkspaceRole(supabase, workspaceId, user.id);
  if (!canManageMailbox(callerRole, inbox, user.id)) {
    return NextResponse.json(mailboxManageRefusal(inbox), { status: 403 });
  }

  const service = createServiceRoleClient();

  // 3. Best-effort provider revocation for OAuth inboxes. App-password inboxes
  //    (imap_host set, no OAuth token) have nothing to revoke. Prefer the
  //    refresh token so the whole grant is revoked, not just one access token.
  //    The encrypted tokens are read here, after the role check, through the
  //    service-role client scoped to the authorized id AND workspace. They are
  //    NEVER logged.
  const { data: tokens } = inbox.imap_host
    ? { data: null }
    : await service
        .from('inboxes')
        .select('oauth_access_token, oauth_refresh_token')
        .eq('id', inboxId)
        .eq('workspace_id', workspaceId)
        .is('deleted_at', null)
        .maybeSingle();
  if (tokens && (tokens.oauth_refresh_token || tokens.oauth_access_token)) {
    try {
      const encrypted = tokens.oauth_refresh_token ?? tokens.oauth_access_token;
      const token = decryptToken(encrypted as string);

      if (inbox.provider === 'gmail') {
        await revokeGoogleGrant(token);
      } else if (inbox.provider === 'outlook') {
        await revokeOutlookToken();
      }
    } catch (err) {
      // Local cleanup proceeds regardless; the provider token expires naturally
      // if revocation failed.
      if (isStaging()) console.error('[disconnect-inbox] operation failed');
      else console.error(
        `[disconnect-inbox] Provider revocation failed for inbox ${inboxId}:`,
        (err as Error).message
      );
    }
  }

  const now = new Date().toISOString();

  // 4. Clear credentials, mark revoked, and soft-delete in one update.
  //    Scoped to id AND workspace_id as defence-in-depth even though step 2
  //    already proved authorization.
  const { error: updateError } = await service
    .from('inboxes')
    .update({
      oauth_access_token: null,
      oauth_refresh_token: null,
      oauth_token_expires_at: null,
      oauth_scope: null,
      imap_password: null,
      status: 'revoked',
      deleted_at: now,
      updated_at: now,
    })
    .eq('id', inboxId)
    .eq('workspace_id', workspaceId);

  if (updateError) {
    if (isStaging()) console.error('[disconnect-inbox] Failed to disconnect inbox:');
    else console.error('[disconnect-inbox] Failed to disconnect inbox:', updateError.message);
    return NextResponse.json({ error: 'Failed to disconnect inbox.' }, { status: 500 });
  }

  // 4b. Mail still queued for this inbox is cancelled and its stored message
  //     removed (lib/inboxes/teardown.ts). Before 2026-10-30 a queued send
  //     failed at send time, or went out after all if the inbox was reconnected
  //     first. Best effort: the disconnect itself has already happened.
  await cancelQueuedMail(service, { inboxIds: [inboxId] }, 'disconnect-inbox');

  // One mailbox fewer on a Business bill from the next renewal (no credit for
  // the current period; see src/lib/stripe/mailbox-addon.ts). After the
  // response, never awaited by it.
  after(() => syncMailboxAddonForWorkspace(workspaceId).then(() => undefined));

  // 5. Audit log: best-effort (a logging failure does not fail the request).
  const { error: auditError } = await service.from('auth_logs').insert({
    event_type: 'token_revoked',
    provider: inbox.provider,
    user_id: user.id,
    workspace_id: workspaceId,
    metadata: { inbox_id: inboxId },
  });

  if (auditError) {
    if (isStaging()) console.error('[disconnect-inbox] Failed to write audit log:');
    else console.error('[disconnect-inbox] Failed to write audit log:', auditError.message);
  }

  return NextResponse.json({ success: true });
}

/**
 * PATCH /api/inboxes/[id]
 *
 * Updates the per-inbox email signature (Phase 3, dashboard editor). The send
 * paths in the MCP server append this signature on every send/reply/forward/
 * draft/scheduled message (see composeSignatureBlocks / applySignature).
 *
 * Authorization mirrors DELETE exactly:
 *  1. Authenticate the user.
 *  2. Fetch the inbox via the RLS-scoped client. The inboxes SELECT policy
 *     guarantees the row is in a workspace the user belongs to and is not
 *     soft-deleted, so a returned row is proof of authorization.
 *  3. Write via the service-role client, scoped to id AND workspace_id as
 *     defence-in-depth (the same two-key scoping DELETE uses).
 *
 * The dashboard edits the plain-text signature only; we write `signature_text`
 * and leave `signature_html` to be derived by the send path
 * (composeSignatureBlocks fills the missing half). Saving any edit stamps
 * `signature_source = 'manual'` and `signature_updated_at = now()`, which pins
 * the value so the Gmail auto-import gate never overwrites it.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id: inboxId } = await params;

  if (!inboxId || typeof inboxId !== 'string' || inboxId.length > 100) {
    return NextResponse.json({ error: 'Invalid inbox ID.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
  const input = body as Record<string, unknown>;

  // Validate and collect the writable signature fields. A field omitted entirely
  // is left unchanged; an explicitly-provided value (including an empty string,
  // to clear the signature) is written.
  const update: InboxUpdate = {};

  const htmlProvided = 'signature_html' in input;

  if ('signature_text' in input) {
    if (typeof input.signature_text !== 'string' || input.signature_text.length > 10000) {
      return NextResponse.json(
        { error: 'signature_text must be a string of at most 10000 characters.' },
        { status: 400 }
      );
    }
    update.signature_text = input.signature_text;
    // Text-only edit (no `signature_html` key present): clear any imported HTML
    // so the send path derives a fresh HTML signature from the new text rather
    // than mixing the user's edit with a stale imported HTML block. When the
    // rich editor also sends `signature_html`, that branch below owns the HTML
    // column and we must NOT clobber it here.
    if (!htmlProvided) {
      update.signature_html = null;
    }
  }

  // `signature_html` from the rich editor. Three cases:
  //  - key absent            → leave/clear per the text rules above (handled).
  //  - key present, non-empty → sanitize (server is the authority) and store.
  //  - key present, ''        → a deliberate "clear my HTML signature"; store ''.
  //    (sanitizeSignatureHtml returns '' for '' without throwing, so this falls
  //     through the same path.)
  // We do NOT derive plain text from the HTML here: the edge send path's
  // stripHtmlToText fills signature_text from html at send time when text is
  // empty, so we simply persist whatever the client sent for each column.
  if (htmlProvided) {
    if (typeof input.signature_html !== 'string') {
      return NextResponse.json(
        { error: 'signature_html must be a string.' },
        { status: 400 }
      );
    }
    // Server-side gate uses the dependency-free regex sanitizer, NOT the
    // DOMPurify one: isomorphic-dompurify needs jsdom, whose ESM-only
    // transitive deps crash with ERR_REQUIRE_ESM under the Vercel Node
    // runtime (this 500'd every signature save in production). The stored
    // HTML is re-sanitized by DOMPurify in the browser before preview render
    // and by the edge function again at send time.
    // Defensive pre-check: reject an oversized payload before sanitizing.
    if (input.signature_html.length > SIGNATURE_HTML_MAX_LENGTH) {
      return NextResponse.json({ error: 'Signature is too large.' }, { status: 400 });
    }
    let cleanHtml: string;
    try {
      cleanHtml = sanitizeSignatureHtml(input.signature_html);
    } catch {
      // The only throw path here is the >100KB guard (input is a validated
      // string); surface it as a 400 and write nothing.
      return NextResponse.json({ error: 'Signature is too large.' }, { status: 400 });
    }
    // Defensive post-check in case sanitized output still exceeds the limit.
    if (cleanHtml.length > SIGNATURE_HTML_MAX_LENGTH) {
      return NextResponse.json({ error: 'Signature is too large.' }, { status: 400 });
    }
    update.signature_html = cleanHtml;
  }

  if ('signature_enabled' in input) {
    if (typeof input.signature_enabled !== 'boolean') {
      return NextResponse.json(
        { error: 'signature_enabled must be a boolean.' },
        { status: 400 }
      );
    }
    update.signature_enabled = input.signature_enabled;
  }

  if ('signature_reply_mode' in input) {
    const mode = input.signature_reply_mode;
    if (mode !== 'always' && mode !== 'first_only' && mode !== 'never') {
      return NextResponse.json(
        { error: "signature_reply_mode must be one of 'always', 'first_only', 'never'." },
        { status: 400 }
      );
    }
    update.signature_reply_mode = mode;
  }

  // Send the signature's images inside the message (multipart/related, cid:)
  // instead of as remote https URLs. Read by the MCP edge function at send and
  // draft time; see supabase/functions/mcp-server/signature-images.ts.
  if ('signature_embed_images' in input) {
    if (typeof input.signature_embed_images !== 'boolean') {
      return NextResponse.json(
        { error: 'signature_embed_images must be a boolean.' },
        { status: 400 }
      );
    }
    update.signature_embed_images = input.signature_embed_images;
  }

  // Sender display name. The MCP edge function writes `display_name` verbatim
  // into the From header (`"<display_name>" <address>`) for every provider, so
  // the value is normalised here as a header boundary: control characters
  // (CR/LF included) and angle brackets are stripped, whitespace is collapsed,
  // and the result is capped at 100 chars. An empty name clears the column
  // (NULL), which makes the dashboard fall back to the address local-part.
  if ('display_name' in input) {
    const normalized = normalizeSenderName(input.display_name);
    if (!normalized.ok) {
      return NextResponse.json({ error: normalized.error }, { status: 400 });
    }
    update.display_name = normalized.value;
  }

  // Connection route (lib/email/relay-mode.ts): 'auto', 'direct' (never
  // through the relay) or 'relay' (always through its fixed address). Read by
  // the edge function on every IMAP and SMTP connection, and by the connect
  // check. Whoever manages the mailbox may change it, like its other settings.
  if ('relay_mode' in input) {
    if (!isRelayMode(input.relay_mode)) {
      return NextResponse.json(
        { error: "relay_mode must be one of 'auto', 'direct', 'relay'." },
        { status: 400 }
      );
    }
    update.relay_mode = input.relay_mode;
  }

  // Review mode: off | chat | inline | dashboard.
  //  - off        → the assistant sends without a human decision
  //  - chat       → the assistant must show the message and get a yes in the
  //                 conversation first (mcp-server chat-confirm.ts). Nothing
  //                 is held, so `send_approval_required` stays false.
  //  - inline     → a review card appears in the AI conversation; approving it
  //                 still opens the authenticated /approvals/[id] page
  //  - dashboard  → no card; decisions happen in the dashboard only
  // `send_approval_required` is kept in lockstep because the edge function
  // still gates on the boolean. Drop the mirroring once it reads the mode.
  if ('send_review_mode' in input) {
    const mode = input.send_review_mode;
    if (mode !== 'off' && mode !== 'chat' && mode !== 'inline' && mode !== 'dashboard') {
      return NextResponse.json(
        { error: "send_review_mode must be one of 'off', 'chat', 'inline', 'dashboard'." },
        { status: 400 }
      );
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (update as any).send_review_mode = mode;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (update as any).send_approval_required = mode === 'inline' || mode === 'dashboard';
  } else if ('send_approval_required' in input) {
    if (typeof input.send_approval_required !== 'boolean') {
      return NextResponse.json({ error: 'send_approval_required must be a boolean.' }, { status: 400 });
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (update as any).send_approval_required = input.send_approval_required;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (update as any).send_review_mode = input.send_approval_required ? 'dashboard' : 'off';
  }

  // The per-inbox draft-editor opt-out. A display preference, not a permission:
  // hiding the card changes nothing about what the assistant can do with drafts
  // in this inbox, only whether the result is rendered as an editor.
  if ('draft_editor_hidden' in input) {
    if (typeof input.draft_editor_hidden !== 'boolean') {
      return NextResponse.json(
        { error: 'draft_editor_hidden must be a boolean.' },
        { status: 400 }
      );
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (update as any).draft_editor_hidden = input.draft_editor_hidden;
  }

  if (Object.keys(update).length === 0) {
    return NextResponse.json(
      { error: 'Provide at least one supported inbox setting.' },
      { status: 400 }
    );
  }

  const supabase = await createClient();

  // 1. Authenticate the requesting user.
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  // 2. Fetch the inbox via the RLS-scoped client. A returned row authorizes the
  //    edit (the SELECT policy enforces workspace membership + not deleted).
  //    The current review setting is read too, so a body that merely restates
  //    it (the signature form sends the whole form) is not treated as a change
  //    to the owner/admin-only review gate below.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: inbox, error: fetchError } = await selectTolerantly<any>(
    ['id', 'workspace_id', 'visibility', 'owner_user_id', 'send_approval_required', 'send_review_mode'],
    PENDING_INBOX_COLUMNS,
    (columns) =>
      supabase
        .from('inboxes')
        .select(columns)
        .eq('id', inboxId)
        .is('deleted_at', null)
        .single(),
  );

  if (fetchError || !inbox) {
    return NextResponse.json({ error: 'Inbox not found.' }, { status: 404 });
  }

  const workspaceId: string = inbox.workspace_id;

  // 2b. Role gate. Two levels, because this handler writes two very different
  //     kinds of setting through one body:
  //
  //     - Signature fields: whoever manages the mailbox (canManageMailbox:
  //       owner/admin on a company mailbox, the owner of a personal one).
  //     - `send_review_mode` / `send_approval_required` govern the outbound
  //       APPROVAL GATE. Switching review off removes the human check on every
  //       send from this mailbox, and deciding an approval is owner/admin-only
  //       by design (see the SECURITY note in lib/approvals/decide.ts). A
  //       member who could turn review off could approve their own sends by
  //       abolishing approval, so that pair requires canManageWorkspace.
  //     Per mailbox (canManageMailbox): a company mailbox's settings are
  //     owner/admin only, a personal mailbox's are its owner's only.
  const callerRole = await fetchWorkspaceRole(supabase, workspaceId, user.id);
  if (!canManageMailbox(callerRole, inbox, user.id)) {
    return NextResponse.json(mailboxManageRefusal(inbox), { status: 403 });
  }
  //
  //     "Touches" means CHANGES. The dashboard's signature form sends the
  //     review fields with every save, so keying this on the mere presence of
  //     the keys refused every signature save by a member. A value equal to the
  //     stored one is dropped from the update and does not need owner/admin.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const reviewUpdate = update as any;
  if ('send_review_mode' in reviewUpdate || 'send_approval_required' in reviewUpdate) {
    const storedApproval = inbox.send_approval_required === true;
    const storedMode =
      inbox.send_review_mode === 'off' || inbox.send_review_mode === 'chat' ||
      inbox.send_review_mode === 'inline' || inbox.send_review_mode === 'dashboard'
        ? inbox.send_review_mode
        : storedApproval ? 'dashboard' : 'off';
    if (reviewUpdate.send_review_mode === storedMode && reviewUpdate.send_approval_required === storedApproval) {
      delete reviewUpdate.send_review_mode;
      delete reviewUpdate.send_approval_required;
    }
  }
  const touchesReviewGate = 'send_review_mode' in reviewUpdate || 'send_approval_required' in reviewUpdate;
  if (touchesReviewGate && !canManageWorkspace(callerRole)) {
    return NextResponse.json(
      insufficientRoleBody('Only workspace owners and admins can change the send review setting.'),
      { status: 403 },
    );
  }

  // "Ask in the chat first": a change TO it needs the workspace's rollout flag
  // (`workspaces.chat_send_confirm_enabled`), on for every workspace since
  // 2026-10-27 and kept as a kill switch. An unchanged 'chat' was dropped
  // above, so this never blocks a signature save.
  if (reviewUpdate.send_review_mode === 'chat') {
    const { data: ws } = await supabase
      .from('workspaces')
      .select('chat_send_confirm_enabled')
      .eq('id', workspaceId)
      .maybeSingle();
    if (ws?.chat_send_confirm_enabled !== true) {
      return NextResponse.json(
        { error: "send_review_mode must be one of 'off', 'inline', 'dashboard'." },
        { status: 400 },
      );
    }
  }

  // 3. Signature edits pin the signature as user-owned; approval is independent.
  const now = new Date().toISOString();
  if ('signature_text' in input || 'signature_html' in input || 'signature_enabled' in input || 'signature_reply_mode' in input) {
    update.signature_source = 'manual';
    update.signature_updated_at = now;
  }
  update.updated_at = now;

  const service = createServiceRoleClient();
  // `send_review_mode` is added by a migration that may land after this code,
  // so both the write and the read-back degrade to the pre-migration shape
  // rather than failing every signature save. See lib/approvals/columns.ts.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: saved, error: updateError } = await runTolerantly<any>(
    update,
    PENDING_INBOX_COLUMNS,
    (patch) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      selectTolerantly<any>(
        ['signature_text', 'signature_html', 'signature_enabled', 'signature_reply_mode',
          'signature_embed_images',
          'signature_source', 'signature_updated_at', 'send_approval_required', 'send_review_mode',
          'display_name', 'relay_mode'],
        // Only the READ-BACK tolerates a missing `signature_embed_images`. The
        // write does not: a patch that carries it fails loudly rather than
        // answering 200 for a preference that was never stored.
        [...PENDING_INBOX_COLUMNS, 'signature_embed_images', 'relay_mode'],
        (columns) =>
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (service as any)
            .from('inboxes')
            .update(patch)
            .eq('id', inboxId)
            .eq('workspace_id', workspaceId)
            .select(columns)
            .single(),
      ),
  );

  if (updateError || !saved) {
    if (isStaging()) console.error('[update-inbox-signature] Failed to save signature:');
    else console.error('[update-inbox-signature] Failed to save signature:', updateError?.message);
    return NextResponse.json({ error: 'Failed to save signature.' }, { status: 500 });
  }

  // Changing the card preference changes what tools/list advertises, and clients
  // cache that listing for the life of a connection. Marking every key in the
  // workspace stale makes the MCP server send notifications/tools/list_changed
  // on the next card-bearing tool call, so the change lands without a
  // reconnect. Best-effort: the preference is already saved, and the worst case
  // without it is the reconnect we started from.
  if ('draft_editor_hidden' in input) {
    const { error: staleError } = await service
      .from('api_keys')
      .update({ card_build_notified: CARD_LISTING_STALE })
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null);
    if (staleError) {
      if (isStaging()) console.warn('[update-inbox] card listing invalidation failed:');
      else console.warn('[update-inbox] card listing invalidation failed:', staleError.message);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sendApprovalRequired = (saved as any).send_approval_required ?? false;
  return NextResponse.json({
    success: true,
    signature: saved,
    sendApprovalRequired,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    sendReviewMode: (saved as any).send_review_mode ?? (sendApprovalRequired ? 'dashboard' : 'off'),
    // The sender display name after normalisation; null when unset/cleared.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    display_name: (saved as any).display_name ?? null,
    // The connection route as stored; 'auto' before its migration lands.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    relay_mode: (saved as any).relay_mode ?? 'auto',
  });
}
