'use client';

import { useEffect } from 'react';
import { POSTHOG_CONFIG, posthogKey, syncPostHogIdentity } from '@/lib/analytics/posthog';

// Read at build time: Next inlines NEXT_PUBLIC_* into the client bundle.
const KEY = posthogKey(process.env.NEXT_PUBLIC_POSTHOG_KEY);

/**
 * Starts PostHog once per page load and keeps its identity in step with the
 * Supabase session. Rendered from the root layout, so it survives client-side
 * navigation. Both libraries are imported lazily, and only when a key is set,
 * so pages without analytics carry none of the code.
 */
export default function PostHogAnalytics() {
  useEffect(() => {
    if (!KEY) return;
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    (async () => {
      const [{ default: posthog }, { createClient }] = await Promise.all([
        import('posthog-js'),
        import('@/lib/supabase/client'),
      ]);
      if (cancelled) return;
      if (!posthog.__loaded) posthog.init(KEY, POSTHOG_CONFIG);

      // The browser client is a singleton, so this listener also hears the
      // SIGNED_OUT that the sidebar's sign-out button emits.
      const supabase = createClient();
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        syncPostHogIdentity(posthog, event, session?.user);
      });
      unsubscribe = () => data.subscription.unsubscribe();
    })().catch(() => {
      // Analytics must never break the page.
    });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  return null;
}
