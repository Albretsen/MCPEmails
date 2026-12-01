import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { normalizeSignatureField, SIGNATURE_PHONE_MAX_CHARS, SIGNATURE_TITLE_MAX_CHARS } from '@/lib/workspace/mail-settings';
import { withMailSettingsSchema } from '@/lib/workspace/mail-settings-db';

/**
 * /api/user/profile: the signed-in user's own profile.
 *
 *   GET    { displayName, signatureTitle, signaturePhone }
 *   PATCH  { displayName?, signatureTitle?, signaturePhone? }
 *
 * displayName is 1-100 characters and is synced to the Supabase Auth
 * metadata (full_name) so sidebar initials stay consistent. signatureTitle
 * (at most 100) and signaturePhone (at most 40) are what {title} and {phone}
 * become in a company signature (MCPE-15, migration 20261201190000); empty
 * clears them. A key left out is not changed; at least one must be given.
 *
 * Security: only the caller's own row is written (eq user.id), on the user's
 * session, under the users_update_own RLS policy.
 */

async function signedInUser() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  return { supabase, user: authError ? null : user };
}

export async function GET(): Promise<NextResponse> {
  const { supabase, user } = await signedInUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  const { data, error } = await withMailSettingsSchema(supabase)
    .from('users')
    .select('display_name, signature_title, signature_phone')
    .eq('id', user.id)
    .maybeSingle();
  if (error) {
    // 42703: the columns are not there yet (migration not applied).
    if (error.code === '42703') return NextResponse.json({ error: 'unavailable' }, { status: 503 });
    console.error('[profile] read failed:', error.message);
    return NextResponse.json({ error: 'Failed to load profile.' }, { status: 500 });
  }
  const row = (data ?? {}) as { display_name?: string | null; signature_title?: string | null; signature_phone?: string | null };
  return NextResponse.json({
    displayName: row.display_name ?? null,
    signatureTitle: row.signature_title ?? null,
    signaturePhone: row.signature_phone ?? null,
  });
}

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  const { supabase, user } = await signedInUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Request body must be a JSON object.' }, { status: 400 });
  }
  const input = body as Record<string, unknown>;
  const update: Record<string, string | null> = {};

  let displayName: string | null = null;
  if ('displayName' in input) {
    const trimmed = typeof input.displayName === 'string' ? input.displayName.trim() : '';
    if (trimmed.length === 0) {
      return NextResponse.json({ error: 'Display name is required.' }, { status: 400 });
    }
    if (trimmed.length > 100) {
      return NextResponse.json({ error: 'Display name must be 100 characters or fewer.' }, { status: 400 });
    }
    displayName = trimmed;
    update.display_name = trimmed;
  }
  if ('signatureTitle' in input) {
    const parsed = normalizeSignatureField(input.signatureTitle, SIGNATURE_TITLE_MAX_CHARS);
    if (!parsed.ok) {
      return NextResponse.json({ error: `Title must be ${SIGNATURE_TITLE_MAX_CHARS} characters or fewer.` }, { status: 400 });
    }
    update.signature_title = parsed.value;
  }
  if ('signaturePhone' in input) {
    const parsed = normalizeSignatureField(input.signaturePhone, SIGNATURE_PHONE_MAX_CHARS);
    if (!parsed.ok) {
      return NextResponse.json({ error: `Phone must be ${SIGNATURE_PHONE_MAX_CHARS} characters or fewer.` }, { status: 400 });
    }
    update.signature_phone = parsed.value;
  }
  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: 'Display name is required.' }, { status: 400 });
  }

  const { error: updateError } = await withMailSettingsSchema(supabase)
    .from('users')
    .update({ ...update, updated_at: new Date().toISOString() })
    .eq('id', user.id);
  if (updateError) {
    console.error('[profile-update] DB update failed:', updateError.message);
    return NextResponse.json({ error: 'Failed to update profile.' }, { status: 500 });
  }

  // Keep the Auth metadata in step with the display name. Non-fatal: the
  // users row is the authoritative source.
  if (displayName !== null) {
    const { error: metaError } = await supabase.auth.updateUser({ data: { full_name: displayName } });
    if (metaError) console.error('[profile-update] Auth metadata update failed:', metaError.message);
  }

  return NextResponse.json(
    {
      ...(displayName !== null ? { displayName } : {}),
      ...('signature_title' in update ? { signatureTitle: update.signature_title } : {}),
      ...('signature_phone' in update ? { signaturePhone: update.signature_phone } : {}),
    },
    { status: 200 },
  );
}
