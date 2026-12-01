'use client';

import { useEffect, useState } from 'react';

/**
 * The signed-in user for a marketing page's Nav, or null.
 *
 * Marketing pages cannot count on rendering session state on the server (most
 * are meant to be cacheable), so the session is resolved in the browser and
 * signed-in visitors see "Dashboard" instead of "Sign in / Get started free".
 * `initialUser` lets a page that already read the session on the server (/help)
 * paint the right header first; the browser check then confirms or corrects it.
 *
 * The Supabase browser client is loaded on demand, not imported at the top:
 * it is only needed for this one check, and a static import put supabase-js
 * (about 67 KB gzipped) on the page's first load for every visitor.
 */
export function useSignedInUser(initialUser = null) {
  const [user, setUser] = useState(initialUser);
  useEffect(() => {
    let cancelled = false;
    let subscription = null;
    import('@/lib/supabase/client').then(({ createClient }) => {
      if (cancelled) return;
      const supabase = createClient();
      supabase.auth.getUser().then(({ data }) => {
        if (!cancelled) setUser(data.user ?? null);
      });
      ({ data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
        setUser(session?.user ?? null);
      }));
    });
    return () => {
      cancelled = true;
      subscription?.unsubscribe();
    };
  }, []);
  return user;
}
