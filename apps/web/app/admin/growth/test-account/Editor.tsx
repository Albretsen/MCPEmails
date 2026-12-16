'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Operation, Snapshot } from './access';
import styles from './editor.module.css';

import type { Copy } from './copy';

const scenarios = ['arrival', 'failure', 'schedule', 'history', 'disconnect', 'restore', 'clear', 'reset'] as const;

function values(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget));
}

export default function Editor({ copy: t }: { copy: Copy }) {
  const [state, setState] = useState<Snapshot>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [updated, setUpdated] = useState('');
  const [confirm, setConfirm] = useState<Operation>();
  const execute = useCallback(async (operation: Operation, data?: unknown) => {
    setBusy(true);
    setError('');
    setConfirm(undefined);
    try {
      const response = await fetch('/admin/growth/test-account/action', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation, data }), redirect: 'error',
      });
      if (!response.ok) {
        setError(t.error);
        return;
      }
      setState(await response.json());
      setUpdated((operation === 'snapshot' ? t.loaded : t.saved) + ' · ' + new Date().toLocaleTimeString());
    } catch {
      setError(t.error);
    } finally {
      setBusy(false);
    }
  }, [t]);
  useEffect(() => {
    const timer = window.setTimeout(() => void execute('snapshot'), 0);
    return () => window.clearTimeout(timer);
  }, [execute]);

  return <main className={styles.editor}>
    <header><span>EU staging</span></header>
    <div className={styles.row}><h1>{t.heading}</h1>
      <button disabled={busy} onClick={() => execute('snapshot')}>{t.refresh}</button>
    </div>
    <p>mobile@fixture.invalid · {t.info}</p>
    <p role="status">{busy ? t.working : error || updated}</p>
    {state && <fieldset disabled={busy || !!error}>
      <section>
        <h2>{t.attention}</h2>
        <div className={styles.stats}>
          <strong>{state.pending.length} {t.pending}</strong><strong>{state.failed} {t.failed}</strong>
          <strong>{state.scheduled} {t.scheduled}</strong>
          <strong>{state.inboxes.filter(box => box.status !== 'active').length} {t.disconnected}</strong>
        </div>
        {state.pending.length > 0 && <ul>{state.pending.map((subject, i) => <li key={i}>{subject}</li>)}</ul>}
        <div className={styles.grid}>{scenarios.map(key =>
          <div key={key}>
            <p>{t[`${key}Hint`]}</p>
            {confirm === key ? <div className={styles.row}>
              <button className={styles.danger} onClick={() => execute(key)}>{t.confirm} · {t[key]}</button>
              <button onClick={() => setConfirm(undefined)}>{t.cancel}</button>
            </div> : <button onClick={() => key === 'reset' || key === 'clear' ? setConfirm(key) : execute(key)}>{t[key]}</button>}
          </div>)}</div>
      </section>
      <section>
        <h2>{t.profile}</h2>
        <form className={styles.row} key={JSON.stringify([state.name, state.workspace])}
          onSubmit={e => execute('profile', values(e))}>
          <label>{t.name}<input required maxLength={60} name="name" defaultValue={state.name} /></label>
          <label>{t.workspace}<input required maxLength={60} name="workspace" defaultValue={state.workspace} /></label>
          <button>{t.save}</button>
        </form>
      </section>
      <h2>{t.boxes}</h2>
      <div className={styles.grid}>{state.inboxes.map(box =>
        <section key={JSON.stringify(box)}>
          <h3>{box.address}</h3><p>{box.provider} · {box.status === 'active' ? t.connected : t.disconnected}</p>
          <form className={styles.row} onSubmit={e => execute('mailbox', { ...values(e), inboxId: box.inboxId })}>
            <label>{t.label}<input required maxLength={60} name="label" defaultValue={box.label} /></label>
            <label>{t.status}<select name="status" defaultValue={box.status}>
              <option value="active">{t.connected}</option><option value="error">{t.disconnected}</option>
            </select></label>
            <label>{t.policy}<select name="policy" defaultValue={box.policy}>
              {(['dashboard', 'inline', 'chat', 'off'] as const).map(mode => <option key={mode} value={mode}>{mode === 'off' ? t.no : t[mode]}</option>)}
            </select></label>
            <button>{t.save}</button>
          </form>
          <form className={styles.row} onSubmit={e => {
            const fields = values(e);
            const { inboxId, quietStart, quietEnd, quietTimezone } = box;
            void execute('notifications', { inboxId, quietStart, quietEnd, quietTimezone,
              enabled: fields.enabled === 'yes', payloadMode: fields.payloadMode });
          }}>
            <label>{t.notifications}<select name="enabled" defaultValue={box.enabled ? 'yes' : 'no'}>
              <option value="yes">{t.yes}</option><option value="no">{t.no}</option>
            </select></label>
            <label>{t.preview}<select name="payloadMode" defaultValue={box.payloadMode}>
              <option value="private">{t.private}</option><option value="rich">{t.rich}</option>
            </select></label>
            <button>{t.save}</button>
          </form>
        </section>)}</div>
    </fieldset>}
  </main>;
}
