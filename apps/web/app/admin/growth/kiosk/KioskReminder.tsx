'use client';

import { useEffect, useState, type ReactNode } from 'react';

export function KioskReminder({ message, children }: { message: string; children: ReactNode }) {
  const [showStats, setShowStats] = useState(false);
  const [heading, ...paragraphs] = message.split(/\r?\n\s*\n/);

  useEffect(() => {
    if (!showStats) return;
    const cover = () => setShowStats(false);
    const timer = window.setTimeout(cover, 60_000);
    window.addEventListener('pagehide', cover);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', cover);
    };
  }, [showStats]);

  // Keep version checks and health polling running even while the board is hidden.
  return (
    <>
      <div className="kiosk-reminder-stats" hidden={!showStats}>{children}</div>
      {!showStats && (
        <section className="kiosk kiosk-reminder">
          <h1>{heading}</h1>
          {paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
          <button type="button" onClick={() => setShowStats(true)}>Show stats for 1 minute</button>
        </section>
      )}
    </>
  );
}
