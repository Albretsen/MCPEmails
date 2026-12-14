'use client';

import { useEffect, useRef, useState } from 'react';
import { GMAIL_AGENT_MARKER, GMAIL_AGENT_PROMPTS } from '@/lib/gmail-agent/constants';
import Approval, { DraftDetails, parseChallenge, type Challenge, type Decision } from './Approval';
import { requestedTask, forgetTask, tasks, type Highlight } from './task';
import styles from './review.module.css';

type Session = { email: string; csrf?: string; expiresAt?: number };
type Action = keyof typeof GMAIL_AGENT_PROMPTS | 'disconnect';
const api = '/api/gmail-agent';
const messages: Record<string, string> = {
  created: 'One draft saved without recipients. Open Gmail to verify and discard it.',
  already_exists: 'A matching draft exists. No new draft was created.',
  denied: 'Access denied. The check stopped.',
  invalid: 'Approval denied. The request was invalid or expired.',
  expired: 'The session expired. Reconnect to continue.',
  not_authorized: 'Google access is unavailable. Reconnect to continue.',
  screening_failed: 'Screening could not confirm this operation was safe. The operation stopped.',
  rate_limited: 'Wait one minute before another read check.',
  approval_required: 'Google requested an additional confirmation. This action was blocked.',
  invalid_response: 'Google returned an incomplete result. The check stopped.',
  write_unconfirmed: 'A draft may have been created. Check Gmail before doing anything else.',
  upstream_error: 'Google could not complete the check. Try again later.',
  unavailable: 'The verification service is unavailable.',
};

const screening = 'Google Model Armor in the Netherlands screens the fixed prompts, tool inputs and Google approval form text. For mailbox results, it receives only counts or status.';

export default function Review() {
  const [highlight, setHighlight] = useState<Highlight | null>(null);
  const [session, setSession] = useState<Session | null>();
  const [notice, setNotice] = useState('');
  const [readNotice, setReadNotice] = useState(false);
  const [review, setReview] = useState(false);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [busy, setBusy] = useState<Action>();
  const pending = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const result = await fetch(api, { cache: 'no-store', signal: controller.signal });
        if (!result.ok) throw Error();
        const current = await result.json();
        if (controller.signal.aborted) return;
        setSession(current);
        setHighlight(requestedTask());
        if (new URLSearchParams(window.location.search).get('error') === 'consent') {
          setNotice('Consent was cancelled or could not be verified.');
        }
      } catch {
        if (!controller.signal.aborted) setSession(null);
      }
    }
    void load();
    return () => controller.abort();
  }, []);
  function clearTask() {
    forgetTask();
    setHighlight(null);
  }

  useEffect(() => {
    if (!highlight) return;
    const timer = setTimeout(clearTask, Math.max(0, highlight.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [highlight]);

  useEffect(() => {
    if (!session?.expiresAt) return;
    const timer = setTimeout(() => {
      setSession({ email: session.email });
      clearTask();
      setReview(false);
      setChallenge(null);
      setReadNotice(false);
      setNotice(messages.expired);
    }, Math.max(0, session.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [session]);

  useEffect(() => {
    if (!challenge) return;
    const timer = setTimeout(() => {
      setChallenge(null);
      setNotice(messages.invalid);
    }, Math.max(0, challenge.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [challenge]);

  async function run(action: Action, choice?: Decision) {
    if (!session?.csrf || pending.current || (action === 'create' && !review && !choice)) return;
    if (challenge && !choice && action !== 'disconnect') return;
    if (choice && (!challenge || challenge.action !== action || Date.now() >= challenge.expiresAt)) {
      setChallenge(null);
      setNotice(messages.invalid);
      return;
    }
    clearTask();
    const headers: Record<string, string> = {
      'x-gmail-agent-action': action, 'x-gmail-agent-confirm': 'approve-' + action,
      'x-gmail-agent-csrf': session.csrf,
    };
    if (choice && challenge) {
      headers['x-gmail-agent-ticket'] = challenge.ticket;
      headers['x-gmail-agent-choice'] = choice;
    }
    setChallenge(null);
    pending.current = true;
    setBusy(action);
    setReadNotice(action === 'threads' || action === 'labels');
    setReview(false);
    setNotice(action === 'disconnect' ? 'Ending session…' : 'Screening and checking Gmail…');
    try {
      const result = await fetch(api, {
        method: 'POST', redirect: 'error', cache: 'no-store',
        headers,
      });
      const data = await result.json();
      if (data.code === 'input_required') {
        const next = result.ok && !choice && data.ok === false && action !== 'disconnect'
          && (!session.expiresAt || Date.now() < session.expiresAt) ? parseChallenge(action, data) : null;
        setChallenge(next);
        setNotice(next ? '' : messages.invalid);
      } else if (data.ok && action === 'disconnect') {
        setSession({ email: session.email });
        setNotice('Local session ended. Google may retain your consent.');
      } else if (data.ok && (action === 'threads' || action === 'labels' || action === 'search')) {
        const expected = action === 'search' ? 'searched' : action;
        if (data.code !== expected || !Number.isSafeInteger(data.count) || data.count < 0) {
          setNotice(messages.invalid_response);
        } else if (action === 'threads') {
          setNotice('Matching threads · ' + data.count);
        } else if (action === 'labels') {
          setNotice('System and custom labels · ' + data.count);
        } else {
          setNotice(data.count === 0 ? 'No matching draft found.' : 'Matching drafts found · ' + data.count);
        }
      } else {
        if (data.code === 'expired') setSession({ email: session.email });
        if (choice && data.code === 'expired') setNotice('Approval denied. ' + messages.expired);
        else if (action === 'create' && data.code === 'rate_limited') {
          setNotice('Check Gmail for an existing draft. Wait six minutes before another draft attempt.');
        } else setNotice(Object.hasOwn(messages, data.code) ? messages[data.code] : messages.unavailable);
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
        <p>Signed in as <strong>{session.email}</strong> · {session.csrf ? 'Temporary Gmail access' : 'Gmail disconnected'}</p>
        {!challenge && !review && <>
          <p>This owner-only test runs fixed checks against your Google account. It does not connect a full mailbox or give an assistant access.</p>
          <ol className={styles.steps}>
            <li>{session.csrf ? 'Google account connected' : 'Connect your Google account'}</li>
            <li>Choose a check or review the draft</li>
            <li>Verify in Gmail and end the session</li>
          </ol>
          {highlight && <aside className={styles.hint} id="task-hint">
            <strong>Requested action · {tasks[highlight.task]}</strong>
            <p>{GMAIL_AGENT_PROMPTS[highlight.task]}</p>
            This link only highlights a button. {session.csrf ? 'Choose it yourself to continue.' : 'Connect first, then choose it yourself.'}
          </aside>}
        </>}
        {session.csrf && <p>{screening}</p>}
        {session.csrf && challenge ? <Approval challenge={challenge}
          decide={choice => run(challenge.action, choice)}
          cancel={() => { setChallenge(null); setNotice('Cancelled locally. No decision was sent to Google.'); }}
        /> : <>
        {session.csrf && !review && <section>
          <h2>Read-only checks</h2>
          <p>{GMAIL_AGENT_PROMPTS.threads} Gmail returns only thread IDs, which the server counts and discards.</p>
          <code>subject:&quot;{GMAIL_AGENT_MARKER}&quot;</code>
          <button aria-describedby={highlight?.task === 'threads' ? 'task-hint' : undefined} disabled={!!busy} onClick={() => run('threads')}>Check threads</button>
          <div className={styles.labels}>
            <p>{GMAIL_AGENT_PROMPTS.labels} The server discards label names and IDs after counting.</p>
            <button aria-describedby={highlight?.task === 'labels' ? 'task-hint' : undefined} disabled={!!busy} onClick={() => run('labels')}>Count labels</button>
          </div>
          <p role="status" aria-live="polite">{readNotice && notice}</p>
        </section>}
        <section>
          {!session.csrf ? <>
            <h2>Connect for 15 minutes</h2>
            <p>Google grants permission to read, change and send Gmail messages. This test can ask Gmail to count threads matching a fixed subject marker, list labels for counting and check for a test draft. Only a separate approval can save that draft without recipients. This test cannot send mail.</p>
            <p>{screening}</p>
            <p>The encrypted session cookie expires within 15 minutes. No refresh token is saved.</p>
            <form method="post" action="/auth/gmail-agent">
              <input type="hidden" name="confirm" value="gmail-agent-check" />
              <button>Connect Google test account</button>
            </form>
          </> : <>
            <h2>{review ? 'Review before saving' : 'Recipient-free draft'}</h2>
            <p>{review ? GMAIL_AGENT_PROMPTS.create : GMAIL_AGENT_PROMPTS.search}</p>
            {review && <p>Google may ask you to confirm again. New draft attempts have a six-minute cooldown.</p>}
            <DraftDetails />
            <div className={styles.actions}>
              {review ? <>
                <button disabled={!!busy} onClick={() => run('create')}>Approve and save once</button>
                <button disabled={!!busy} onClick={() => { setReview(false); setNotice('Denied. No draft was requested.'); }}>Deny</button>
              </> : <>
                <button aria-describedby={highlight?.task === 'search' ? 'task-hint' : undefined} disabled={!!busy} onClick={() => run('search')}>Check draft</button>
                <button aria-describedby={highlight?.task === 'create' ? 'task-hint' : undefined} disabled={!!busy} onClick={() => { clearTask(); setReview(true); setReadNotice(false); setNotice(''); }}>Review draft</button>
              </>}
            </div>
          </>}
          <p role="status" aria-live="polite">{(!readNotice || !session.csrf) && notice}</p>
        </section>
        </>}
        {session.csrf && <footer>
          <a target="_blank" rel="noreferrer" href={'https://mail.google.com/mail/?authuser=' + encodeURIComponent(session.email) + '#search/' + encodeURIComponent('in:drafts subject:' + GMAIL_AGENT_MARKER)}>Verify in Gmail ↗</a>
          <button disabled={!!busy} onClick={() => run('disconnect')}>End session</button>
        </footer>}
        <p>Discard any test draft in Gmail before leaving. Ending this session leaves your Google account and existing mailboxes connected.</p>
      </>}
  </main>;
}
