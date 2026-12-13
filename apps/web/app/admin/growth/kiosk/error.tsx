'use client';

/**
 * Error page for the kiosk board, and the reason it is not the site's.
 *
 * The site-wide app/error.js shows "Error 500 / Something went wrong" and waits
 * for somebody to press Try again. On the desk display nobody does. And the
 * page it replaces holds every timer the board has (the five-minute refresh,
 * the deploy check, the daily reload, the health poll), so after one crash the
 * board never fetched anything again. On 2026-12-13 the display sat on "Error
 * 500" from 13:30 Oslo until someone looked at it: its last request was 13:30:21,
 * and Vercel logged no 500 because the crash happened in the browser.
 *
 * This page does two things the site one cannot:
 *
 * 1. IT RELOADS ITSELF. A full reload, not reset(): a crash after a deploy is
 *    usually an old bundle meeting new data, which only a reload fixes. The
 *    wait grows with each crash in a row (30 s, 1, 2, 4, 8 min, then every 10
 *    min), so a crash that happens on every load cannot turn the display into
 *    a reload loop hammering production. The count lives in sessionStorage and
 *    resets after 30 minutes without a crash.
 *
 * 2. IT SAYS WHAT CRASHED. ce.js reports errors only on buy pages, so a kiosk
 *    crash was never recorded anywhere. This page sends one beacon to
 *    /api/analytics/client-event (public.client_events, kind 'error', path
 *    /admin/growth/kiosk, message prefixed "kiosk-boundary:") and prints the
 *    same message on screen, small, for whoever is at the desk.
 */

import { useEffect, useState } from 'react';
import { nextCrashCount, reloadDelayMs } from '../../../../components/admin/kiosk/crash-reload';

const STORAGE_KEY = 'mcpe-kiosk-crashes';

/** This crash's position in the current run of crashes, recorded. */
function recordCrash(now: number): number {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    const count = nextCrashCount(raw ? (JSON.parse(raw) as { count: number; at: number }) : null, now);
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ count, at: now }));
    return count;
  } catch {
    // Storage blocked: behave as a first crash every time, which still reloads.
    return 1;
  }
}

function describe(error: Error & { digest?: string }): string {
  const name = error?.name || 'Error';
  const message = error?.message || 'no message';
  const digest = error?.digest ? ` (digest ${error.digest})` : '';
  return `${name}: ${message}${digest}`;
}

function report(text: string): void {
  try {
    const body = JSON.stringify({
      e: [
        {
          k: 'error',
          p: window.location.pathname,
          m: `kiosk-boundary: ${text}`.slice(0, 300),
          w: window.innerWidth || 0,
        },
      ],
    });
    navigator.sendBeacon?.('/api/analytics/client-event', new Blob([body], { type: 'text/plain' }));
  } catch {
    // Reporting must never stop the reload.
  }
}

export default function KioskError({ error }: { error: Error & { digest?: string } }) {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const text = describe(error);

  useEffect(() => {
    console.error('[kiosk] board crashed', error);
    report(text);

    const count = recordCrash(Date.now());
    const due = Date.now() + reloadDelayMs(count);
    const tick = () => setSecondsLeft(Math.max(0, Math.ceil((due - Date.now()) / 1000)));
    tick();
    const countdown = setInterval(tick, 1000);
    const reload = setTimeout(() => window.location.reload(), due - Date.now());
    return () => {
      clearInterval(countdown);
      clearTimeout(reload);
    };
  }, [error, text]);

  return (
    <div
      role="alert"
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        padding: 24,
        background: '#0b1020',
        color: '#e5e9f5',
        fontFamily: 'var(--font-sans, system-ui, sans-serif)',
        textAlign: 'center',
      }}
    >
      <p style={{ margin: 0, fontSize: 28, fontWeight: 600 }}>Board crashed, reloading</p>
      <p style={{ margin: 0, fontSize: 18, color: '#9aa4bf' }}>
        {secondsLeft === null ? 'Reloading shortly' : `Next try in ${formatWait(secondsLeft)}`}
      </p>
      <p
        style={{
          margin: '16px 0 0',
          maxWidth: 720,
          fontFamily: 'var(--font-mono, ui-monospace, monospace)',
          fontSize: 12,
          color: '#6b7593',
          wordBreak: 'break-word',
        }}
      >
        {text}
      </p>
    </div>
  );
}

function formatWait(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
}
