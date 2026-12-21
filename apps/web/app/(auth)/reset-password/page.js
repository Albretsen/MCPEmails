import { cookies } from 'next/headers';
import { managedMobileReady, mobileScheme } from '@/lib/mobile/deployment';
import { ResetPasswordApp } from '../../../components/auth/ResetPasswordApp';

export const metadata = {
  title: 'Choose new password',
  description: 'Set a new password for your MCPEmails account',
};

/**
 * /reset-password: password reset completion page.
 *
 * Server Component shell: renders the ResetPasswordApp Client Component.
 *
 * The user arrives here after clicking the reset link in their email.
 * The /auth/callback route has already exchanged the code for a recovery
 * session before redirecting to this page. ResetPasswordApp verifies the
 * session on mount, then calls supabase.auth.updateUser({ password }) on
 * submit. On success it signs out and offers app return or redirects to /login.
 *
 * If the user navigates directly here without a valid session (expired or
 * already-used link), ResetPasswordApp shows an "expired" state with a
 * link back to /forgot-password.
 */
export default async function ResetPasswordPage({ searchParams }) {
  const params = await searchParams;
  const mobile = params.from === 'mobile' && managedMobileReady();
  const expected = mobile && params.expired !== '1' ? (await cookies()).get('__Host-mcpe-reset')?.value : null;
  const expired = params.expired === '1' || (mobile && !expected);
  return <ResetPasswordApp key={expired ? 'expired' : expected || 'reset'} expired={expired}
    expected={expected} appReturn={mobile ? mobileScheme() + '://password/return' : null} />;
}
