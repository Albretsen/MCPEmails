'use client';

/**
 * The cover on the wall display, and the switch that decides whether the board
 * is fetched at all.
 *
 * COVERED MEANS NOTHING RUNS. Until 2026-12-22 the cover only hid a live board,
 * which kept refreshing every five minutes and polling health every two behind
 * it. The server now renders the board only for a request that carries the
 * reveal cookie, and this component sets that cookie for the length of one
 * reveal. So a covered display holds no numbers and has no poll to pay for.
 *
 * WHY A COOKIE and not a query parameter: the view, window and tile links on
 * the board are ordinary navigations, and every one of them would have to carry
 * the parameter or cover the board under the reader's finger. It grants
 * nothing. Access is still the kiosk cookie or an operator session.
 *
 * An outage no longer turns this screen red while it is covered (nor could
 * anyone see it before). /api/internal/outage-watch emails about those.
 */

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { KIOSK_PATH, KIOSK_REVEAL_COOKIE } from '../../../../components/admin/kiosk/kiosk-url';

const SHOW_MS = 60_000;
/** A cold board is a few seconds. Past this, say so and offer the button again. */
const LOAD_TIMEOUT_MS = 30_000;
/** Outlives the slowest load plus the reveal. Covering clears it sooner. */
const COOKIE_SECONDS = 120;
/** Picks up a new message or build, and renews the kiosk's 90 day cookie. */
const HARD_RELOAD_MS = 24 * 60 * 60 * 1000;

function setRevealCookie(on: boolean) {
  document.cookie = `${KIOSK_REVEAL_COOKIE}=1; Path=${KIOSK_PATH}; Max-Age=${on ? COOKIE_SECONDS : 0}; SameSite=Strict`;
}

type Phase = 'covered' | 'loading' | 'failed' | 'showing';

export function KioskReminder({
  message,
  deployment,
  boardAt,
  children,
}: {
  message: string;
  /** The build this page was rendered by. See app/api/kiosk/version. */
  deployment: string;
  /** When the server rendered the board in `children`; null when it did not. */
  boardAt: string | null;
  children?: ReactNode;
}) {
  const router = useRouter();
  // A board in the first render means the button was pressed just before a
  // reload onto a new build, so carry on with that reveal.
  const [phase, setPhase] = useState<Phase>(boardAt ? 'showing' : 'covered');
  /** The board already held when the button was pressed: never show it again. */
  const [previousBoard, setPreviousBoard] = useState<string | null>(null);
  const [heading, ...paragraphs] = message.split(/\r?\n\s*\n/);

  if (phase === 'loading' && boardAt && boardAt !== previousBoard) setPhase('showing');
  const showStats = phase === 'showing' && boardAt !== null;

  const cover = useCallback(() => {
    setRevealCookie(false);
    setPhase('covered');
    // The next press starts from the home view. The cookie is already gone, so
    // this renders the cover and reads no numbers.
    const params = new URLSearchParams(window.location.search);
    if (params.has('view') || params.has('days') || params.has('detail')) {
      const token = params.get('k');
      router.replace(token ? `${KIOSK_PATH}?k=${encodeURIComponent(token)}` : KIOSK_PATH);
    }
  }, [router]);

  useEffect(() => {
    if (!showStats) return;
    const timer = window.setTimeout(cover, SHOW_MS);
    window.addEventListener('pagehide', cover);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', cover);
    };
  }, [showStats, cover]);

  useEffect(() => {
    if (phase !== 'loading') return;
    const timer = window.setTimeout(() => {
      setRevealCookie(false);
      setPhase('failed');
    }, LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    if (showStats) return;
    const timer = window.setTimeout(() => window.location.reload(), HARD_RELOAD_MS);
    return () => window.clearTimeout(timer);
  }, [showStats]);

  async function reveal() {
    setPreviousBoard(boardAt);
    setPhase('loading');
    setRevealCookie(true);
    try {
      // Also the check that the site answers: a refresh with no network would
      // replace the cover with the browser's own error page.
      const response = await fetch('/api/kiosk/version', { cache: 'no-store' });
      if (response.ok) {
        const { deployment: live } = (await response.json()) as { deployment?: string };
        if (live && live !== deployment) {
          window.location.reload();
          return;
        }
      }
    } catch {
      setRevealCookie(false);
      setPhase('failed');
      return;
    }
    router.refresh();
  }

  if (showStats) return <div className="kiosk-reminder-stats">{children}</div>;

  return (
    <section className="kiosk kiosk-reminder">
      <h1>{heading}</h1>
      {paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
      <button type="button" disabled={phase === 'loading'} onClick={reveal}>
        {phase === 'loading' ? 'Loading stats…' : 'Show stats for 1 minute'}
      </button>
      {phase === 'failed' && <p role="alert">Could not load the stats. Try again.</p>}
    </section>
  );
}
