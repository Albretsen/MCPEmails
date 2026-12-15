import { sessionOptions } from './session-options.ts';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { Database } from '@/types/database.types';
import { supabaseFetch } from '@/lib/supabase/fetch-timeout';

/**
 * Creates a Supabase client for use in Server Components, Route Handlers,
 * and Server Actions.
 *
 * Reads session cookies from the incoming request and writes Set-Cookie
 * headers on the response via Next.js's cookies() API.
 *
 * Always call `supabase.auth.getUser()` (not `getSession()`) in server-side
 * code. getUser() validates the token server-side and detects revoked sessions.
 */
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      // A hung database must not hold the function open: see fetch-timeout.ts.
      ...sessionOptions(),
      global: { fetch: supabaseFetch },
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Called from a Server Component, where session refresh writes are
            // silently dropped here. Middleware handles the actual refresh.
          }
        },
      },
    }
  );
}
