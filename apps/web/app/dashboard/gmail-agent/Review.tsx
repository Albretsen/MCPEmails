'use client';

import { useEffect, useRef, useState } from 'react';
import { GMAIL_AGENT_BODY, GMAIL_AGENT_MARKER, GMAIL_AGENT_PROMPTS, GMAIL_AGENT_SUBJECT } from '@/lib/gmail-agent/constants';
import styles from './review.module.css';

type Session = { email: string; csrf?: string; expiresAt?: number };
type Action = 'search' | 'create' | 'disconnect';
const api = '/api/gmail-agent';
const messages: Record<string, string> = {
  created: 'One draft saved without recipients. Open Gmail to verify and discard it.',
  already_exists: 'A matching draft exists. No new draft was created.',
  expired: 'The session expired. Reconnect to continue.',
  not_authorized: 'Google access is unavailable. Reconnect to continue.',
  screening_failed: 'Screening could not confirm this operation was safe. The operation stopped.',
  rate_limited: 'Please wait two minutes before trying again.',
  approval_required: 'Google requested an additional confirmation. This action was blocked.',
  invalid_response: 'The draft check was incomplete. No draft was created.',
  write_unconfirmed: 'A draft may have been created. Check Gmail before doing anything else.',
  upstream_error: 'Google could not complete the check. Try again later.',
  unavailable: 'The verification service is unavailable.',
};

export default function Review() {
  const [session, setSession] = useState<Session | null>();
  const [notice, setNotice] = useState('');
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState<Action>();
  const pending = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const result = await fetch(api, { cache: 'no-store', signal: controller.signal });
        if (!result.ok) throw Error();
        setSession(await result.json());
        if (new URLSearchParams(location.search).get('error') === 'consent') {
          setNotice('Consent was cancelled or could not be verified.');
        }
      } catch {
        if (!controller.signal.aborted) setSession(null);
      }
    }
    void load();
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!session?.expiresAt) return;
    const timer = setTimeout(() => {
      setSession({ email: session.email });
      setReview(false);
      setNotice(messages.expired);
    }, Math.max(0, session.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [session]);

  async function run(action: Action) {
    if (!session?.csrf || pending.current || (action === 'create' && !review)) return;
    pending.current = true;
    setBusy(action);
    setReview(false);
    setNotice(action === 'disconnect' ? 'Ending session…' : 'Screening and checking Gmail…');
    try {
      const result = await fetch(api, {
        method: 'POST', redirect: 'error', cache: 'no-store',
        headers: { 'x-gmail-agent-action': action, 'x-gmail-agent-confirm': 'approve-' + action,
          'x-gmail-agent-csrf': session.csrf },
      });
      const data = await result.json();
      if (data.ok && action === 'disconnect') {
        setSession({ email: session.email });
        setNotice('Local session ended. Google may retain your consent.');
      } else if (data.ok && data.code === 'searched') {
        setNotice(data.count === 0 ? 'No matching draft found.' : 'Matching drafts found · ' + data.count);
      } else {
        if (data.code === 'expired') setSession({ email: session.email });
        setNotice(messages[data.code] ?? messages.unavailable);
      }
    } catch {
      setNotice(action === 'create' ? messages.write_unconfirmed : messages.unavailable);
    } finally {
      pending.current = false;
      setBusy(undefined);
    }
  }

  return <main className={styles.shell}>
    <header><a href="/dashboard">← Dashboard</a><span>STAGING · OWNER ONLY</span></header>
    <h1>Gmail verification</h1>
    {session === undefined ? <p>Checking access…</p> : !session ? <p>This check is unavailable for this account.</p> :
      <>
        <p>{session.email} · {session.csrf ? 'Temporary access' : 'Disconnected'}</p>
        <section>
          {!session.csrf ? <>
            <h2>Connect for 15 minutes</h2>
            <p>Google grants permission to read, change and send Gmail messages. This test can only check for its own draft and save a draft with no recipients. It cannot send mail.</p>
            <p>Google Model Armor in the Netherlands screens the fixed prompts, test inputs and result counts or status. No existing email text is sent for screening. The encrypted session cookie expires within 15 minutes. No refresh token is saved.</p>
            <form method="post" action="/auth/gmail-agent">
              <input type="hidden" name="confirm" value="gmail-agent-check" />
              <button>Connect Google test account</button>
            </form>
          </> : <>
            <h2>{review ? 'Review before saving' : 'Recipient-free draft'}</h2>
            <p>{review ? GMAIL_AGENT_PROMPTS.create : GMAIL_AGENT_PROMPTS.search}</p>
            <dl>
              <dt>To</dt><dd>No recipients</dd>
              <dt>Subject</dt><dd>{GMAIL_AGENT_SUBJECT}</dd>
              <dt>Message</dt><dd>{GMAIL_AGENT_BODY}</dd>
            </dl>
            <div className={styles.actions}>
              {review ? <>
                <button disabled={!!busy} onClick={() => run('create')}>Approve and save once</button>
                <button disabled={!!busy} onClick={() => { setReview(false); setNotice('Denied. No draft was requested.'); }}>Deny</button>
              </> : <>
                <button disabled={!!busy} onClick={() => run('search')}>Check draft</button>
                <button disabled={!!busy} onClick={() => { setReview(true); setNotice(''); }}>Review draft</button>
              </>}
            </div>
          </>}
          <p role="status" aria-live="polite">{notice}</p>
        </section>
        {session.csrf && <footer>
          <a target="_blank" rel="noreferrer" href={'https://mail.google.com/mail/?authuser=' + encodeURIComponent(session.email) + '#search/' + encodeURIComponent('in:drafts subject:' + GMAIL_AGENT_MARKER)}>Verify in Gmail ↗</a>
          <button disabled={!!busy} onClick={() => run('disconnect')}>End session</button>
        </footer>}
        <p>Discard any test draft in Gmail before leaving. Ending this session leaves your Google account and existing mailboxes connected.</p>
      </>}
  </main>;
}
