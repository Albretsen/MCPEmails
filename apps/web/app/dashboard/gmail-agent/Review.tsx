'use client';

import { useEffect, useRef, useState } from 'react';
import { GMAIL_AGENT_MARKER, GMAIL_AGENT_PROMPTS } from '@/lib/gmail-agent/constants';
import Approval, { DraftDetails, parseChallenge, type Challenge, type Decision } from './Approval';
import { requestedTask, forgetTask, tasks, type Highlight, type ReadRequest } from './task';
import Share, { type CountReview, type ShareAction } from './Share';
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
  shareExpired: 'Sharing expired. No count was shared.',
  unconfirmed: 'Sharing could not be confirmed. This page will not retry.',
  refused: 'You declined locally. No count was shared. The server could not confirm the refusal.',
};

const screening = 'Google Model Armor in the Netherlands screens the fixed prompts, tool inputs and Google approval form text. For mailbox results, it receives only counts or status.';

export default function Review() {
  const [highlight, setHighlight] = useState<Highlight | null>(null);
  const [session, setSession] = useState<Session | null>();
  const [notice, setNotice] = useState('');
  const [readNotice, setReadNotice] = useState<false | 'unread' | 'checks'>(false);
  const [review, setReview] = useState(false);
  const [challenge, setChallenge] = useState<(Challenge & { binding?: ReadRequest }) | null>(null);
  const [share, setShare] = useState<CountReview | null>(null);
  const [busy, setBusy] = useState<Action | ShareAction>();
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
          setNotice('Consent was cancelled or the permissions could not be verified. Reconnect with the test account and approve the listed permissions.');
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
      setShare(null);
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

  useEffect(() => {
    if (!share) return;
    const timer = setTimeout(() => {
      setShare(null);
      setNotice(messages.shareExpired);
    }, Math.max(0, share.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [share]);

  async function decideSharing(action: ShareAction) {
    if (!share || pending.current || !session?.csrf) return;
    setShare(null);
    if (Date.now() >= share.expiresAt) {
      setNotice(messages.shareExpired);
      return;
    }
    pending.current = true;
    setBusy(action);
    setNotice(action === 'share' ? 'Sharing the count…' : 'Declining sharing…');
    const failure = action === 'share' ? messages.unconfirmed : messages.refused;
    try {
      const headers: Record<string, string> = {
        'x-gmail-agent-action': action, 'x-gmail-agent-confirm': 'approve-' + action,
        'x-gmail-agent-csrf': session.csrf, 'x-gmail-agent-request': share.request,
      };
      if (action === 'share') headers['x-gmail-agent-receipt'] = share.receipt;
      const result = await fetch(api, { method: 'POST', redirect: 'error', cache: 'no-store', headers });
      const data = await result.json();
      if (!result.ok || data.ok !== true || data.code !== (action === 'share' ? 'shared' : 'declined')) {
        if (data.code === 'expired') setSession({ email: session.email });
        setNotice(failure);
      } else {
        setNotice(action === 'share' ? 'Count available for one collection before expiry.' : 'Sharing declined. No count was shared.');
      }
    } catch {
      setNotice(failure);
    } finally {
      pending.current = false;
      setBusy(undefined);
    }
  }

  async function run(action: Action, choice?: Decision) {
    if (!session?.csrf || pending.current || (action === 'create' && !review && !choice)) return;
    if ((share || challenge) && !choice && action !== 'disconnect') return;
    if (choice && (!challenge || challenge.action !== action || Date.now() >= challenge.expiresAt)) {
      setChallenge(null);
      setNotice(messages.invalid);
      return;
    }
    const binding = choice ? challenge?.binding :
      highlight?.request !== undefined && action === highlight.task ? highlight : undefined;
    clearTask();
    setShare(null);
    if (binding && (binding.task !== action || Date.now() >= binding.expiresAt)) {
      setChallenge(null);
      setNotice(messages.shareExpired);
      return;
    }
    const headers: Record<string, string> = {
      'x-gmail-agent-action': action, 'x-gmail-agent-confirm': 'approve-' + action,
      'x-gmail-agent-csrf': session.csrf,
    };
    if (binding) headers['x-gmail-agent-request'] = binding.request;
    if (choice && challenge) {
      headers['x-gmail-agent-ticket'] = challenge.ticket;
      headers['x-gmail-agent-choice'] = choice;
    }
    setChallenge(null);
    pending.current = true;
    setBusy(action);
    setReadNotice(action === 'unread' ? 'unread' : action === 'threads' || action === 'labels' ? 'checks' : false);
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
        setChallenge(next && binding
          ? { ...next, binding, expiresAt: Math.min(next.expiresAt, binding.expiresAt) } : next);
        setNotice(next ? '' : messages.invalid);
      } else if (data.ok && action === 'disconnect') {
        setSession({ email: session.email });
        setNotice('Local session ended. Google may retain your consent.');
      } else if (data.ok && (action === 'threads' || action === 'labels' || action === 'search' || action === 'unread')) {
        const expected = action === 'search' ? 'searched' : action;
        if (!result.ok || data.ok !== true || data.code !== expected || !Number.isSafeInteger(data.count) || data.count < 0) {
          setNotice(messages.invalid_response);
        } else if (action === 'unread') {
          // An owner-only result never enters the assistant sharing flow.
          setNotice(data.count <= 50 && choice !== 'DENY_ONCE'
            ? 'Unread inbox threads on the first page · ' + data.count
            : messages.invalid_response);
        } else if (binding) {
          const expiresAt = Math.min(binding.expiresAt, session.expiresAt ?? Infinity, Date.now() + 120_000);
          if (Date.now() >= expiresAt) setNotice(messages.shareExpired);
          else if (choice === 'DENY_ONCE' || typeof data.receipt !== 'string' || !/^[A-Za-z0-9_-]{1,1024}$/.test(data.receipt)) {
            setNotice('Sharing unavailable. No count was shared.');
          } else {
            setShare({ ...binding, count: data.count, receipt: data.receipt, expiresAt });
            setNotice('');
          }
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
        {!share && !challenge && !review && <>
          <p>This owner-only test runs fixed checks on your Google account. It does not connect a full mailbox. The staging test assistant can request a check and see its status. You decide separately whether to share the count.</p>
          <ol className={styles.steps}>
            <li>{session.csrf ? 'Google account connected' : 'Connect your Google account'}</li>
            <li>Choose a check or review the draft</li>
            <li>Verify in Gmail and end the session</li>
          </ol>
          {highlight && <aside className={styles.hint} id="task-hint">
            <strong>Requested action · {tasks[highlight.task]}</strong>
            <p>{GMAIL_AGENT_PROMPTS[highlight.task]}</p>
            {highlight.request
              ? 'This staging test assistant requests a count. Run the highlighted check yourself, then decide separately whether to share the count once. The request expires ten minutes after creation.'
              : 'This link only highlights a button.'} {session.csrf ? 'Choose it yourself to continue.' : 'Connect first, then choose it yourself.'}
          </aside>}
        </>}
        {session.csrf && <p>{screening}</p>}
        {session.csrf && share ? <Share result={share} decide={decideSharing} />
          : session.csrf && challenge ? <Approval challenge={challenge}
          decide={choice => run(challenge.action, choice)}
          cancel={() => { setChallenge(null); setNotice('Cancelled locally. No decision was sent to Google.'); }}
        /> : <>
        {session.csrf && !review && <section>
          <h2>Unread inbox · Owner only</h2>
          <p>{GMAIL_AGENT_PROMPTS.unread}</p>
          <code>in:inbox is:unread</code>
          <p>This checks only the first page of up to 50 threads. It requests no message text and leaves read status unchanged. Google Model Armor screens the count. The assistant cannot request or receive it.</p>
          <button disabled={!!busy} onClick={() => run('unread')}>Check unread inbox</button>
          <p role="status" aria-live="polite">{readNotice === 'unread' && notice}</p>
        </section>}
        {session.csrf && !review && <section>
          <h2>Read-only checks</h2>
          <p>{GMAIL_AGENT_PROMPTS.threads} Gmail returns only thread IDs, which the server counts and discards.</p>
          <code>subject:&quot;{GMAIL_AGENT_MARKER}&quot;</code>
          <button aria-describedby={highlight?.task === 'threads' ? 'task-hint' : undefined} disabled={!!busy} onClick={() => run('threads')}>Check threads</button>
          <div className={styles.labels}>
            <p>{GMAIL_AGENT_PROMPTS.labels} The server discards label names and IDs after counting.</p>
            <button aria-describedby={highlight?.task === 'labels' ? 'task-hint' : undefined} disabled={!!busy} onClick={() => run('labels')}>Count labels</button>
          </div>
          <p role="status" aria-live="polite">{readNotice === 'checks' && notice}</p>
        </section>}
        <section>
          {!session.csrf ? <>
            <h2>Connect for 15 minutes</h2>
            <p>Google verifies your account and email address. We request permission to read messages, drafts and labels and to create drafts. You can count up to 50 unread inbox threads on the first page, check threads with a fixed subject marker, count labels and look for a test draft. Only a separate approval can save that draft without recipients. This test cannot send mail.</p>
            <p>{screening}</p>
            <p>Reconnect if you used an earlier version with broader permissions. The encrypted session cookie expires within 15 minutes. No refresh token is saved.</p>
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
