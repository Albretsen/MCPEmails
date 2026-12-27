'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { leaveForClient } from '@/lib/oauth/leave-for-client';
import { useTranslations } from 'next-intl';
import { useDocumentTitle } from '../i18n/useDocumentTitle';

export function MobileConsent({ scheme, intent, client, fallback, path }) {
  const t = useTranslations('auth.connector');
  useDocumentTitle(useTranslations('auth')('authorize.metaTitle'));
  const [waiting, setWaiting] = useState(false);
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
      if (ticket && response.status === 409) {
        setWaiting(true);
        return;
      }
      if (!response.ok) throw Error();
      const result = await response.json();
      if (ticket) {
        if (redeemed.current) return;
        if (!result.ready) throw Error();
        // Keep the original navigation context, including the vendor's
        // authentication session. The server still renders explicit consent.
        leaveForClient(path);
        redeemed.current = true;
        return;
      }
      if (!/^(claude|chatgpt)\.\d{13}(\.[\w-]{43}){3}$/.test(result.ticket)) throw Error();
      setTicket(result.ticket);
      setWaiting(true);
      leaveForClient(scheme + '://consent/start?ticket=' + result.ticket);
    } catch {
      setFailed(true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }, [ticket, intent, path, scheme]);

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
      <section className="az-card az-pair">
        <h1>{ticket ? t('confirm') : t('pairTitle', { app: name })}</h1>
        <p>{ticket ? t('pairWait') : t('pairLead', { app: name })}</p>
        {failed && <p role="alert">{t('pairError')}</p>}
        {ticket && waiting && !failed && <p role="status">{t('pending')}</p>}
        {!ticket && !failed && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => proceed()}>
          {busy ? t('checking') : t('openApp')}
        </button>}
        {ticket && !failed && <a className="btn btn-primary" href={scheme + '://consent/start?ticket=' + ticket}>
          {t('reopen')}
        </a>}
        <a className={'btn ' + (failed ? 'btn-primary' : 'btn-secondary')} href={fallback}
          onClick={() => { redeemed.current = true; }}>{t('web')}</a>
        {ticket && !failed && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => proceed()}>
          {busy ? t('checking') : t('check')}
        </button>}
      </section>
    </div>
  </main>;
}
