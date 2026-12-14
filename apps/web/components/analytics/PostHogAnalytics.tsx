'use client';

import { useEffect } from 'react';
import { posthogKey, schedulePostHog } from '@/lib/analytics/posthog-idle';

export default function PostHogAnalytics() {
  useEffect(() => schedulePostHog(
    window,
    posthogKey(process.env.NEXT_PUBLIC_POSTHOG_KEY),
    async (key) => {
      const [{ default: posthog }, { createClient }, { POSTHOG_CONFIG, syncPostHogIdentity }] = await Promise.all([
        import('posthog-js'),
        import('@/lib/supabase/client'),
        import('@/lib/analytics/posthog'),
      ]);
      return () => {
        if (!posthog.__loaded) {
          // Give the memory-only SDK an explicit, disposable anonymous id.
          // This avoids its warning about the intentional loss of identity on reload.
          posthog.init(key, {
            ...POSTHOG_CONFIG,
            bootstrap: { distinctID: crypto.randomUUID(), isIdentifiedID: false },
          });
        }
        const { data } = createClient().auth.onAuthStateChange((event, session) => {
          syncPostHogIdentity(posthog, event, session?.user);
        });
        return () => data.subscription.unsubscribe();
      };
    },
  ), []);
  return null;
}
