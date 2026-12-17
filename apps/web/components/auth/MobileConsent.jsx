'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { leaveForClient } from '@/lib/oauth/leave-for-client';
import { MBtn } from '../MarketingPrimitives';

export function MobileConsent({ intent, client, fallback, path }) {
  const name = client === 'claude' ? 'Claude' : 'ChatGPT';
  const [ticket, setTicket] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef(false);
  const redeemed = useRef(false);

  const proceed = useCallback(async (automatic = false) => {
    if (redeemed.current || pending.current || (automatic && (!ticket || document.hidden))) return;
    pending.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch('/api/mobile/consent', {
        method: 'POST', credentials: 'same-origin', redirect: 'error', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ticket ? { action: 'review', ticket } :
          { action: 'start', intent, path: path.length <= 2450 ? path : undefined }),
      });
      // Safari can briefly regain focus during the system sign-in prompt.
      if (automatic && response.status === 409) return;
      if (!response.ok) throw Error();
      const result = await response.json();
      if (ticket) {
        if (!result.ready) throw Error();
        // Keep the original navigation context, including the vendor's
        // authentication session. The server still renders explicit consent.
        leaveForClient(path);
        redeemed.current = true;
        return;
      }
      if (!/^(claude|chatgpt)\.\d{13}(\.[\w-]{43}){3}$/.test(result.ticket)) throw Error();
      setTicket(result.ticket);
      leaveForClient('mcpemails-dev://consent/start?ticket=' + result.ticket);
    } catch {
      setFailed(true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }, [ticket, intent, path]);

  useEffect(() => {
    if (!ticket) return;
    const resume = () => void proceed(true);
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('focus', resume);
    window.addEventListener('pageshow', resume);
    return () => {
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('focus', resume);
      window.removeEventListener('pageshow', resume);
    };
  }, [ticket, proceed]);

  return <main className="auth-shell">
    <div className="az-wrap">
      <section className="az-card" style={{ padding: '32px 24px', display: 'grid', gap: 18 }}>
        <img src="/logo-mark.svg" alt="MCPEmails" width="48" height="48" />
        <h1 style={{ fontSize: '1.6rem', lineHeight: 1.2, margin: 0 }}>
          {ticket ? 'Confirm in MCPEmails' : `Connect ${name} to MCPEmails`}
        </h1>
        <p style={{ margin: 0, lineHeight: 1.5 }}>
          {ticket ? 'After confirming, return here. Permissions will open automatically.'
            : `If you started this in your own ${name} account, confirm your identity in the MCPEmails app. You’ll choose what to share next.`}
        </p>
        {failed && <p role="alert">We couldn’t verify this tab. If you’ve already confirmed, check your other tabs or start again in {name}.</p>}
        <MBtn variant="primary" disabled={busy} onClick={() => proceed()}>
          {busy ? 'Checking…' : ticket ? 'Review permissions' : 'Continue in MCPEmails'}
        </MBtn>
        {ticket ? <a href={'mcpemails-dev://consent/start?ticket=' + ticket}>Open MCPEmails again</a>
          : <a href={fallback}>Sign up or sign in on the web</a>}
      </section>
    </div>
  </main>;
}
