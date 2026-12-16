import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';
import { supabaseFetch } from './fetch-timeout.ts';

// Per request, without browser cookie fallback or service-role authority.
// getUser(token) must validate the bearer before querying the session RPC.
export function createBearerClient(token: string) {
  return createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { fetch: supabaseFetch, headers: { Authorization: 'Bearer ' + token } },
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}
