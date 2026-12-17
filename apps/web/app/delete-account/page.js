import { createClient } from '@/lib/supabase/server';
import AccountRemoval from './AccountRemoval';

export const metadata = { robots: { index: false } };

// Public even after uninstall. A GET never changes account state. The only
// identity shown and accepted is the one verified by the browser session.
export default async function DeleteAccountPage() {
  const client = await createClient();
  const { data, error } = await client.auth.getUser();
  return <AccountRemoval email={error ? null : data.user?.email ?? null} />;
}
