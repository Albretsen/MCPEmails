import { managedMobileReady, mobileScheme } from '@/lib/mobile/deployment';
import { ForgotPasswordApp } from '../../../components/auth/ForgotPasswordApp';

export const metadata = {
  title: 'Reset password',
  description: 'Reset your MCPEmails account password',
};

/**
 * /forgot-password: password reset request page.
 *
 * Server Component shell: renders the ForgotPasswordApp Client Component
 * which handles email input, calls supabase.auth.resetPasswordForEmail(),
 * and transitions to a "check your email" success state.
 *
 * App-initiated requests stay in the browser for PKCE. Only the fixed
 * link back to the sign-in screen can cross into the app.
 */
export default async function ForgotPasswordPage({ searchParams }) {
  const mobile = (await searchParams).from === 'mobile' && managedMobileReady();
  return <ForgotPasswordApp appReturn={mobile ? mobileScheme() + '://password/return' : null} />;
}
