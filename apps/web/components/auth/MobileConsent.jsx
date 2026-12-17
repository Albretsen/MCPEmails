'use client';

import { useState } from 'react';
import { MBtn } from '../MarketingPrimitives';

export function MobileConsent({ intent, client, fallback }) {
  const name = client === 'claude' ? 'Claude' : 'ChatGPT';
  const [ticket, setTicket] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function proceed() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch('/api/mobile/consent', {
        method: 'POST', credentials: 'same-origin', redirect: 'error', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ticket ? { action: 'review', ticket } : { action: 'start', intent }),
      });
      if (!response.ok) throw Error();
      const result = await response.json();
      if (ticket) {
        if (!result.ready) throw Error();
        window.location.reload();
        return;
      }
      if (!/^(claude|chatgpt)\.\d{13}(\.[\w-]{43}){3}$/.test(result.ticket)) throw Error();
      setTicket(result.ticket);
      window.location.assign('mcpemails-dev://consent/start?ticket=' + result.ticket);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-shell">
    <div className="az-wrap">
      <section className="az-card" style={{ padding: '32px 24px', display: 'grid', gap: 18 }}>
        <img src="/logo-mark.svg" alt="MCPEmails" width="48" height="48" />
        <h1 style={{ fontSize: '1.6rem', lineHeight: 1.2, margin: 0 }}>
          {ticket ? 'Confirm in MCPEmails' : `Connect ${name} to MCPEmails`}
        </h1>
        <p style={{ margin: 0, lineHeight: 1.5 }}>
          {ticket ? 'Confirm your account in the app, then come back here to review permissions. Nothing is shared until you allow access.'
            : `Continue only if you started this connection in your own ${name} account. Already signed in on this iPhone? You can confirm in the MCPEmails app.`}
        </p>
        {failed && <p role="alert">We couldn’t verify this browser. If the app couldn’t confirm, restart the connection in Safari on this iPhone.</p>}
        <MBtn variant="primary" disabled={busy} onClick={proceed}>
          {busy ? 'Checking…' : ticket ? 'Review permissions' : 'Use MCPEmails on this iPhone'}
        </MBtn>
        {ticket && <a href={'mcpemails-dev://consent/start?ticket=' + ticket}>Open MCPEmails again</a>}
        <a href={fallback}>Sign up or sign in on the web</a>
      </section>
    </div>
  </main>;
}
