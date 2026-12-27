'use client';

import { useEffect, useState } from 'react';
import { useAppLocale } from '../../../components/i18n/AppLocaleProvider';
import type { Inbox, Job, Message } from '@/lib/a2a/types';
import { copy } from './copy.mjs';
import styles from './handoff.module.css';

type Text = typeof copy.en;
type Listing = { inboxes: Inbox[]; jobs: Job[] };
type Grant = { job: Job; token: string };
const endpoint = '/api/a2a';

async function owner<T>(payload: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/a2a/handoffs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload), cache: 'no-store', redirect: 'error', signal,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function errorKey(error: unknown): keyof Text {
  const code = error instanceof Error ? error.message : '';
  switch (code) {
    case 'unauthorized': case 'forbidden': case 'invalid': case 'rate_limited': case 'changed': case 'conflict':
      return code;
    default: return 'unavailable';
  }
}

function sendMessage(text: string, messageId: string) {
  return {
    jsonrpc: '2.0', id: 1, method: 'SendMessage',
    params: { message: { messageId, role: 'ROLE_USER', parts: [{ text }] } },
  };
}

function Copy({ t, label, value }: { t: Text; label: string; value: string }) {
  const [status, setStatus] = useState<'copied' | 'copyError'>();
  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(undefined), 3000);
    return () => window.clearTimeout(timer);
  }, [status]);
  return <>
    <button type="button" className="btn btn-secondary btn-sm" onClick={async () => {
      try {
        await navigator.clipboard.writeText(value);
        setStatus('copied');
      } catch {
        setStatus('copyError');
      }
    }}>{status === 'copied' ? t.copied : label}</button>
    {status === 'copyError' && <span role="alert">{t.copyError}</span>}
  </>;
}

function External({ t, token, id }: { t: Text; token: string; id: string }) {
  // Only a fixed, localized example belongs in a shell snippet. Neither the
  // capability nor user/agent-controlled text is rendered in the command.
  const url = new URL(endpoint, window.location.origin).href;
  const payload = JSON.stringify(sendMessage(t.sample, id)).replaceAll("'", "'\\''");
  const curl = [
    `printf 'Authorization: Bearer %s\\n' "$A2A_TOKEN" | curl -sS -H @- ${url}`,
    "-H 'A2A-Version: 1.0'", "-H 'Content-Type: application/json'", "--data-binary '" + payload + "'",
  ].join(' \\' + '\n  ');
  return <details>
    <summary>{t.external}</summary>
    <div className={styles.stack}>
      <p>{t.warning}</p>
      <div className={styles.row}>
        <Copy t={t} label={t.secret} value={token} />
        <Copy t={t} label={t.copy} value={url} />
        <a href="/.well-known/agent-card.json" target="_blank" rel="noreferrer">{t.card}</a>
      </div>
      <p>{t.example}</p>
      <pre>{curl}</pre>
      <div><Copy t={t} label={t.curl} value={curl} /></div>
    </div>
  </details>;
}

export default function Panel() {
  const { locale } = useAppLocale();
  const t = copy[locale as keyof typeof copy] ?? copy.en;
  const [listing, setListing] = useState<Listing>();
  const [inboxId, setInboxId] = useState('');
  const [messages, setMessages] = useState<Message[]>();
  const [messageId, setMessageId] = useState('');
  const [agent, setAgent] = useState<string>();
  const [reference, setReference] = useState('');
  const [grant, setGrant] = useState<Grant>();
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState('list');
  const [error, setError] = useState<keyof Text>();
  const [needsCheck, setNeedsCheck] = useState(false);
  const selected = messages?.find(message => message.id === messageId);
  const inbox = listing?.inboxes.find(item => item.id === inboxId);
  const job = grant?.job;
  const ready = job?.state === 'ready';
  const locked = Boolean(busy);

  useEffect(() => {
    const controller = new AbortController();
    owner<Listing>({ action: 'list' }, controller.signal).then(data => {
      if (!controller.signal.aborted) setListing(data);
    }, reason => {
      if (!controller.signal.aborted) setError(errorKey(reason));
    }).finally(() => { if (!controller.signal.aborted) setBusy(''); });
    return () => controller.abort();
  }, []);

  // The server also enforces expiry. Drop the only client copy when time runs out.
  useEffect(() => {
    if (!ready || !job) return;
    const timer = window.setTimeout(() => {
      const expired: Job = { ...job, state: 'expired' };
      setGrant({ job: expired, token: '' });
      setListing(data => data && { ...data, jobs: data.jobs.map(row => row.id === job.id ? expired : row) });
    }, Math.max(0, Date.parse(job.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [job, ready]);

  async function run(name: string, action: () => Promise<void>) {
    if (locked) return;
    setBusy(name);
    setError(undefined);
    try {
      await action();
    } catch (reason) {
      if (name === 'submit') {
        setNeedsCheck(true);
        setError('check');
      } else {
        const key = errorKey(reason);
        if (key === 'changed') setMessageId('');
        if (key === 'unauthorized' || key === 'forbidden') {
          setGrant(undefined);
          setListing(undefined);
          clearMessage();
        }
        setError(key);
      }
    } finally {
      setBusy('');
    }
  }

  function clearMessage() {
    setInboxId('');
    setMessages(undefined);
    setMessageId('');
    setReference('');
    setNeedsCheck(false);
    setReply('');
  }

  function refresh() {
    return run('list', async () => {
      const data = await owner<Listing>({ action: 'list' });
      setListing(data);
      const updated = data.jobs.find(row => row.id === job?.id);
      if (grant && updated) {
        setGrant({ job: updated, token: updated.state === 'ready' ? grant.token : '' });
      } else if (grant || !data.inboxes.some(row => row.id === inboxId)) {
        setGrant(undefined);
        clearMessage();
      }
      setNeedsCheck(false);
    });
  }

  function loadMessages(id: string) {
    return run('messages', async () => {
      setInboxId(id);
      setMessages(undefined);
      setMessageId('');
      if (id) setMessages((await owner<{ messages: Message[] }>({ action: 'messages', inboxId: id })).messages);
    });
  }

  function update(row: Job, token = '') {
    setListing(data => data && { ...data, jobs: [row, ...data.jobs.filter(item => item.id !== row.id)] });
    if (row.id === job?.id || token) {
      setGrant({ job: row, token });
      setNeedsCheck(false);
    }
  }

  function create() {
    if (!selected) return;
    return run('create', async () => {
      const result = await owner<Grant>({
        action: 'create', inboxId, messageId, sourceHash: selected.sourceHash,
        agent: (agent ?? t.defaultAgent).trim(), reference: reference.trim() || undefined,
      });
      update(result.job, result.token);
      setReply(t.sample);
    });
  }

  function cancel(id: string) {
    return run('cancel', async () => {
      const result = await owner<{ job: Job }>({ action: 'cancel', id });
      update(result.job);
    });
  }

  function submit() {
    if (!grant?.token || !ready) return;
    return run('submit', async () => {
      const response = await fetch(endpoint, {
        method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error',
        headers: { Authorization: 'Bearer ' + grant.token, 'Content-Type': 'application/json', 'A2A-Version': '1.0' },
        body: JSON.stringify(sendMessage(reply, crypto.randomUUID())),
      });
      const result = await response.json();
      const task = result?.result?.task;
      if (!response.ok || result.error || task?.id !== grant.job.id || task.status?.state !== 'TASK_STATE_COMPLETED') {
        // A transport failure does not mean the provider failed to save it.
        throw new Error('check');
      }
      update({ ...grant.job, state: 'completed' });
      setReply('');
    });
  }

  const format = (iso?: string) => iso && Number.isFinite(Date.parse(iso))
    ? new Date(iso).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })
    : '';
  const subject = (item: Message) => item.subject.replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ').trim() || t.noSubject;
  const revoke = (id: string) => <button className="btn btn-secondary btn-sm" disabled={locked} onClick={() => cancel(id)}>{t.cancel}</button>;
  return <main className={styles.page + ' ph-no-capture ph-mask'}>
    <header>
      <a href="/dashboard">← {t.back}</a>
      <h1><span>A2A</span> {t.title}</h1>
      <p>{t.intro}</p>
    </header>

    {!listing && !locked && <div><button className="btn btn-secondary" onClick={refresh}>{t.refresh}</button></div>}
    {listing && !job && <section>
      <h2>{t.pick}</h2>
      {!listing.inboxes.length ? <p>{t.noInbox}</p> : <>
        <label>{t.mailbox}
          <select value={inboxId} disabled={locked} onChange={e => loadMessages(e.target.value)}>
            <option value="">{t.choose}</option>
            {listing.inboxes.map(item => <option key={item.id} value={item.id}>{item.email}</option>)}
          </select>
        </label>
        {inboxId && <div className={styles.row}>
          <label>{t.message}
            <select value={messageId} disabled={locked || !messages?.length} onChange={e => setMessageId(e.target.value)}>
              <option value="">{messages?.length === 0 ? t.empty : t.select}</option>
              {messages?.map(item => <option key={item.id} value={item.id}>{[format(item.date), item.from, subject(item)].filter(Boolean).join(' · ')}</option>)}
            </select>
          </label>
          <button className="btn btn-secondary" disabled={locked} onClick={() => loadMessages(inboxId)}>{busy === 'messages' ? t.loading : t.refresh}</button>
        </div>}
      </>}
    </section>}

    {selected && inbox && <section>
      <h2><bdi>{subject(selected)}</bdi></h2>
      <dl>
        {format(selected.date) && <><dt>{t.date}</dt><dd>{format(selected.date)}</dd></>}
        <dt>{t.from}</dt><dd><bdi>{inbox.email}</bdi></dd>
        <dt>{t.destination}</dt><dd><strong><bdi>{selected.recipient}</bdi></strong></dd>
        {job && <><dt>{t.agent}</dt><dd><bdi>{job.agent}</bdi></dd></>}
        {ready && <><dt>{t.expires}</dt><dd>{format(job.expiresAt)}</dd></>}
      </dl>
      {!grant ? <>
        <div className={styles.row}>
          <label>{t.agent}<input autoComplete="off" disabled={locked} maxLength={64} value={agent ?? t.defaultAgent} onChange={e => setAgent(e.target.value)} /></label>
          <label>{t.ref}<input autoComplete="off" disabled={locked} maxLength={64} value={reference} onChange={e => setReference(e.target.value)} /></label>
        </div>
        <p>{t.scope}</p>
        <div><button className="btn btn-primary" disabled={locked || !(agent ?? t.defaultAgent).trim() || !selected.recipient} onClick={create}>{busy === 'create' ? t.loading : t.grant}</button></div>
      </> : <>
        <strong role="status" className={styles.status}>{t[grant.job.state]}</strong>
        {grant.job.state === 'completed' && <p>{t.review}</p>}
        {ready && grant.token && <>
          <h2>{t.test}</h2>
          <p>{t.testNote}</p>
          <label>{t.body}
            <textarea rows={4} value={reply} disabled={locked || needsCheck} maxLength={8000} onChange={e => setReply(e.target.value)} />
          </label>
          <div className={styles.row}>
            <button className="btn btn-primary" disabled={locked || !reply.trim() || needsCheck} onClick={submit}>{busy === 'submit' ? t.loading : t.submit}</button>
            {revoke(grant.job.id)}
          </div>
          {!needsCheck && <External t={t} token={grant.token} id={grant.job.id} />}
        </>}
        {!ready && grant.job.state !== 'working' && <div><button className="btn btn-secondary" disabled={locked} onClick={() => {
          clearMessage(); setGrant(undefined); setError(undefined);
        }}>{t.reset}</button></div>}
      </>}
    </section>}
    {(busy === 'list' || busy === 'cancel') && <p role="status">{t.loading}</p>}
    {error && <p role="alert">{t[error]}</p>}

    {listing && <section>
      <div className={styles.row}><h2>{t.recent}</h2><button className="btn btn-secondary btn-sm" disabled={locked} onClick={refresh}>{t.refresh}</button></div>
      {!listing.jobs.length && <p>{t.noJobs}</p>}
      {listing.jobs.map(row => <div className={styles.history} key={row.id}>
        <div><strong><bdi>{row.agent}</bdi></strong>{row.reference && <> · <bdi>{row.reference}</bdi></>}
          <p>{format(row.createdAt)} · <bdi>{listing.inboxes.find(item => item.id === row.inboxId)?.email}</bdi></p>
          <code>{row.id}</code>
        </div>
        <strong>{t[row.state]}</strong>
        {row.state === 'ready' && row.id !== job?.id && revoke(row.id)}
      </div>)}
    </section>}
  </main>;
}
