import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

/**
 * PATCH /api/user/password
 *
 * Changes the authenticated user's password after verifying their current one.
 *
 * Steps:
 *   1. Authenticate the requesting user via Supabase session cookie.
 *   2. Validate the request body: currentPassword and newPassword.
 *   3. Verify the current password by calling supabase.auth.signInWithPassword.
 *      If incorrect, return 400 with a clear error message.
 *   4. Update the password via supabase.auth.updateUser({ password: newPassword }).
 *   5. Return { success: true }.
 *
 * Setting a FIRST password (MCPE-16): an account made with Google or GitHub
 * has no password, so it has no current one to give. A request without
 * currentPassword is accepted only when public.my_has_password() says the
 * account has none; if that lookup fails, the current password stays required.
 * If Supabase refuses the update because it wants a fresh sign-in
 * ("secure password change", off on both projects as of 2026-12-04), a first
 * password falls back to a recovery link sent to the account email, and the
 * response is { success: true, emailSent: true }.
 *
 * Security:
 *   - Requires a valid session cookie (authenticated dashboard user).
 *   - Verifies the current password before allowing any change, preventing
 *     a session-hijacking attack from silently resetting the password.
 *   - New password minimum 8 characters enforced server-side (in addition to
 *     client-side validation).
 *   - Passwords are never logged.
 */
// Supabase error codes for "sign in again before changing the password".
const REAUTH_CODES = new Set([
  'reauthentication_needed',
  'reauthentication_not_valid',
  'current_password_required',
]);

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  const supabase = await createClient();

  // 1. Authenticate: reject unauthenticated callers immediately.
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  // 2. Parse and validate request body.
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Request body must be a JSON object.' }, { status: 400 });
  }

  const { currentPassword, newPassword } = body as {
    currentPassword?: unknown;
    newPassword?: unknown;
  };

  const currentGiven = typeof currentPassword === 'string' && currentPassword.length > 0;
  let settingFirstPassword = false;
  if (!currentGiven) {
    const { data: hasPassword, error: lookupError } = await supabase.rpc('my_has_password');
    settingFirstPassword = !lookupError && hasPassword === false;
    if (!settingFirstPassword) {
      return NextResponse.json(
        { error: 'Current password is required.' },
        { status: 400 },
      );
    }
  }

  if (typeof newPassword !== 'string' || newPassword.length === 0) {
    return NextResponse.json(
      { error: 'New password is required.' },
      { status: 400 },
    );
  }

  if (newPassword.length < 8) {
    return NextResponse.json(
      { error: 'New password must be at least 8 characters.' },
      { status: 400 },
    );
  }

  if (!settingFirstPassword && currentPassword === newPassword) {
    return NextResponse.json(
      { error: 'New password must be different from your current password.' },
      { status: 400 },
    );
  }

  if (!settingFirstPassword && !user.email) {
    // OAuth-only accounts have no password to change.
    return NextResponse.json(
      { error: 'Password change is not available for accounts without an email/password login.' },
      { status: 400 },
    );
  }

  // 3. Verify the current password by re-authenticating with email + password.
  //    This proves the caller knows the existing credential before we allow a change.
  //    On success, signInWithPassword refreshes the user's session cookies,
  //    an acceptable side-effect that keeps the session alive post-change.
  const { error: signInError } = settingFirstPassword
    ? { error: null }
    : await supabase.auth.signInWithPassword({
        email: user.email as string,
        password: currentPassword as string,
      });

  if (signInError) {
    // Do not reveal whether the account exists or describe the exact failure.
    return NextResponse.json(
      { error: 'Current password is incorrect.' },
      { status: 400 },
    );
  }

  // 4. Update the password for the authenticated user.
  const { error: updateError } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (updateError && settingFirstPassword && user.email && REAUTH_CODES.has(updateError.code ?? '')) {
    const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin;
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(user.email, {
      redirectTo: `${origin}/auth/callback?next=/reset-password`,
    });
    if (!resetError) {
      return NextResponse.json({ success: true, emailSent: true }, { status: 200 });
    }
    console.error('[password-change] recovery link fallback failed:', resetError.message);
  }

  if (updateError) {
    console.error('[password-change] updateUser failed:', updateError.message);
    return NextResponse.json(
      { error: 'Failed to update password. Please try again.' },
      { status: 500 },
    );
  }

  return NextResponse.json({ success: true }, { status: 200 });
}
