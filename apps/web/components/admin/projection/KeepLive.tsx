'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { startVisiblePoll } from '@/lib/polling/visible-poll';

/** Re-reads the board every five minutes while it is on screen, without a visible reload. */
export function KeepLive() {
  const router = useRouter();
  useEffect(() => {
    const loop = startVisiblePoll({ poll: () => router.refresh(), intervalMs: () => 5 * 60_000 });
    return () => loop.stop();
  }, [router]);
  return null;
}
