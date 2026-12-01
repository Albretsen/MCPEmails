import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { isJsonRequest, isSameOrigin } from '@/lib/http/same-origin';
import { resolveEffectiveWorkspacePlan } from '@/lib/plans/effective-plan';
import { canManageWorkspace, fetchWorkspaceRole } from '@/lib/workspace/roles';
import { recordWorkspaceAuditEvent } from '@/lib/workspace/audit-events';
import { sanitizeSignatureHtml } from '@/lib/sanitizeSignatureHtmlServer';
import { isMissingSchema, withMailSettingsSchema } from '@/lib/workspace/mail-settings-db';
import {
  COMPANY_SIGNATURE_HTML_MAX_CHARS,
  COMPANY_SIGNATURE_TEXT_MAX_CHARS,
  looksLikeHtml,
  normalizeWorkspaceInstructionsInput,
  WORKSPACE_INSTRUCTIONS_MAX_CHARS,
} from '@/lib/workspace/mail-settings';

/**
 * /api/workspaces/[id]/mail-settings: workspace AI instructions (MCPE-13) and
 * the company signature (MCPE-15), in public.workspace_mail_settings
 * (migration 20261201190000). Settings > Workspace > Company mailboxes.
 *
 *   GET  any member: { instructions, signature, canEdit, available, max_chars }
 *        signature   the template as written (HTML or plain text), or null
 *        canEdit     owner or admin
 *        available   the workspace is on Business (effective plan 'pro')
 *   PUT  owner or admin, same origin, JSON:
 *        { instructions?: string|null, signature?: string|null }
 *        A key left out is kept. Empty or null clears. Setting either needs
 *        Business; clearing never does. A signature containing markup is
 *        stored as sanitized HTML (the shared allow-list sanitizer), else as
 *        plain text. Every change is a workspace_audit_events row.
 *
 * Written with the service role: members have no write privilege on the
 * table, so the role check and the sanitizer here cannot be skipped.
 * GET and PUT are the only exported methods; any other is 405 from Next.js.
 */

type Params = { params: Promise<{ id: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface StoredSettings {
  ai_instructions: string | null;
  signature_html: string | null;
  signature_text: string | null;
}

async function caller(params: Params['params']) {
  const { id: workspaceId } = await params;
  if (!workspaceId || !UUID_RE.test(workspaceId)) {
    return { ok: false, response: NextResponse.json({ error: 'Workspace not found.' }, { status: 404 }) } as const;
  }
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return { ok: false, response: NextResponse.json({ error: 'Unauthorized.' }, { status: 401 }) } as const;
  }
  const role = await fetchWorkspaceRole(supabase, workspaceId, user.id);
  if (!role) {
    return { ok: false, response: NextResponse.json({ error: 'Workspace not found.' }, { status: 404 }) } as const;
  }
  return { ok: true, supabase, user, role, workspaceId } as const;
}

async function isBusiness(supabase: Awaited<ReturnType<typeof createClient>>, workspaceId: string): Promise<boolean> {
  const plan = await resolveEffectiveWorkspacePlan(supabase, workspaceId);
  return plan.resolved && plan.plan === 'pro';
}

function signatureOf(row: StoredSettings | null): string | null {
  return row?.signature_html ?? row?.signature_text ?? null;
}

async function readSettings(workspaceId: string) {
  return await withMailSettingsSchema(createServiceRoleClient())
    .from('workspace_mail_settings')
    .select('ai_instructions, signature_html, signature_text')
    .eq('workspace_id', workspaceId)
    .maybeSingle();
}

export async function GET(_request: NextRequest, { params }: Params): Promise<NextResponse> {
  const c = await caller(params);
  if (!c.ok) return c.response;

  const { data, error } = await readSettings(c.workspaceId);
  if (error) {
    if (isMissingSchema(error)) return NextResponse.json({ error: 'unavailable' }, { status: 503 });
    console.error('[mail-settings] read failed:', error.message);
    return NextResponse.json({ error: 'load_failed' }, { status: 500 });
  }
  const row = data as StoredSettings | null;
  return NextResponse.json({
    instructions: row?.ai_instructions ?? null,
    signature: signatureOf(row),
    canEdit: canManageWorkspace(c.role),
    available: await isBusiness(c.supabase, c.workspaceId),
    max_chars: WORKSPACE_INSTRUCTIONS_MAX_CHARS,
  });
}

type SignatureInput =
  | { ok: true; value: { signature_html: string | null; signature_text: string | null } }
  | { ok: false; error: 'invalid_signature' | 'signature_too_long' };

function normalizeSignatureInput(raw: unknown): SignatureInput {
  if (raw === null) return { ok: true, value: { signature_html: null, signature_text: null } };
  if (typeof raw !== 'string') return { ok: false, error: 'invalid_signature' };
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: true, value: { signature_html: null, signature_text: null } };
  if (!looksLikeHtml(trimmed)) {
    if (trimmed.length > COMPANY_SIGNATURE_TEXT_MAX_CHARS) return { ok: false, error: 'signature_too_long' };
    return { ok: true, value: { signature_html: null, signature_text: trimmed } };
  }
  if (trimmed.length > COMPANY_SIGNATURE_HTML_MAX_CHARS) return { ok: false, error: 'signature_too_long' };
  let clean: string;
  try {
    clean = sanitizeSignatureHtml(trimmed).trim();
  } catch {
    return { ok: false, error: 'signature_too_long' };
  }
  if (clean === '') return { ok: true, value: { signature_html: null, signature_text: null } };
  if (clean.length > COMPANY_SIGNATURE_HTML_MAX_CHARS) return { ok: false, error: 'signature_too_long' };
  return { ok: true, value: { signature_html: clean, signature_text: null } };
}

export async function PUT(request: NextRequest, { params }: Params): Promise<NextResponse> {
  if (!isSameOrigin(request) || !isJsonRequest(request)) {
    return NextResponse.json({ error: 'Bad request.' }, { status: 403 });
  }
  const c = await caller(params);
  if (!c.ok) return c.response;
  if (!canManageWorkspace(c.role)) {
    return NextResponse.json(
      { error: 'Only workspace owners and admins can change company mailbox settings.', error_code: 'insufficient_role' },
      { status: 403 },
    );
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }
  const input = body as Record<string, unknown>;
  const hasInstructions = 'instructions' in input;
  const hasSignature = 'signature' in input;
  if (!hasInstructions && !hasSignature) {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }

  const patch: Partial<StoredSettings> = {};
  if (hasInstructions) {
    const parsed = normalizeWorkspaceInstructionsInput(input.instructions);
    if (!parsed.ok) {
      return NextResponse.json(
        parsed.error === 'too_long' ? { error: 'too_long', max_chars: WORKSPACE_INSTRUCTIONS_MAX_CHARS } : { error: 'invalid_instructions' },
        { status: 400 },
      );
    }
    patch.ai_instructions = parsed.value;
  }
  if (hasSignature) {
    const parsed = normalizeSignatureInput(input.signature);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    Object.assign(patch, parsed.value);
  }

  // Setting is a Business feature. Clearing never is: a workspace that left
  // Business must still be able to lift what it set before.
  const sets = Boolean(patch.ai_instructions) || Boolean(patch.signature_html) || Boolean(patch.signature_text);
  if (sets && !(await isBusiness(c.supabase, c.workspaceId))) {
    return NextResponse.json(
      { error: 'business_required', error_code: 'business_required', upgrade_url: '/pricing' },
      { status: 403 },
    );
  }

  const { data: before, error: readError } = await readSettings(c.workspaceId);
  if (readError) {
    if (isMissingSchema(readError)) return NextResponse.json({ error: 'unavailable' }, { status: 503 });
    console.error('[mail-settings] read failed:', readError.message);
    return NextResponse.json({ error: 'save_failed' }, { status: 500 });
  }
  const previous = (before as StoredSettings | null) ?? { ai_instructions: null, signature_html: null, signature_text: null };
  const next: StoredSettings = { ...previous, ...patch };

  const { data: saved, error } = await withMailSettingsSchema(createServiceRoleClient())
    .from('workspace_mail_settings')
    .upsert(
      {
        workspace_id: c.workspaceId,
        ...next,
        updated_at: new Date().toISOString(),
        updated_by: c.user.id,
      },
      { onConflict: 'workspace_id' },
    )
    .select('ai_instructions, signature_html, signature_text')
    .maybeSingle();
  if (error || !saved) {
    console.error('[mail-settings] save failed:', error?.message ?? 'no row');
    return NextResponse.json({ error: 'save_failed' }, { status: 500 });
  }
  const row = saved as StoredSettings;

  const instructionsChanged = previous.ai_instructions !== row.ai_instructions;
  const signatureChanged = signatureOf(previous) !== signatureOf(row);
  if (instructionsChanged || signatureChanged) {
    const logged = await recordWorkspaceAuditEvent(createServiceRoleClient(), {
      workspaceId: c.workspaceId,
      actorUserId: c.user.id,
      kind: 'mail_settings_changed',
      target: null,
      details: {
        ...(instructionsChanged ? { instructions: row.ai_instructions ? 'set' : 'cleared' } : {}),
        ...(signatureChanged ? { signature: signatureOf(row) ? 'set' : 'cleared' } : {}),
      },
    });
    if (!logged) {
      console.error('[mail-settings] AUDIT ROW LOST for a saved mail settings change', { workspace_id: c.workspaceId });
    }
  }

  return NextResponse.json({ instructions: row.ai_instructions ?? null, signature: signatureOf(row) });
}
