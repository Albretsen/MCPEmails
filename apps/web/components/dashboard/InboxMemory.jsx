'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAirDashboard } from '@/components/DashboardDesign';
import { Btn } from '../Primitives';
import { useAppLocale } from '../i18n/AppLocaleProvider';
import { memoryCopy } from './inbox-memory-copy.mjs';

const tabs = ['review', 'waiting', 'documents', 'workflows'];
export function InboxMemory({ inboxes, onGoToAutomations }) {
  const { locale } = useAppLocale();
  const t = memoryCopy[locale] ?? memoryCopy.en;
  const active = inboxes.filter((i) => !i.parked && !['pending', 'error', 'parked', 'disabled'].includes(i.status));
  const [selected, setSelected] = useState('');
  const inbox = active.find((i) => i.id === selected) ?? active[0];
  if (!inbox) return null;
  return (
    <section className={'card mcpe-memory-box'} aria-label={t.title}>
      <div className={'mcpe-memory-header'}>
        <strong>{t.title}</strong>
        {active.length > 1 ? (
          <select aria-label={t.inbox} className="input" value={inbox.id} onChange={(e) => setSelected(e.target.value)}>
            {active.map((i) => (
              <option key={i.id} value={i.id}>
                {i.address || i.label}
              </option>
            ))}
          </select>
        ) : (
          <span>{inbox.address || inbox.label}</span>
        )}
      </div>
      <InboxPanel key={inbox.id} inbox={inbox} t={t} locale={locale} manage={onGoToAutomations} />
    </section>
  );
}

function InboxPanel({ inbox, t, locale, manage }) {
  const air = useAirDashboard();
  const endpoint = '/api/inbox-memory?inbox=' + encodeURIComponent(inbox.id);
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('review');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState(null);
  const [started, setStarted] = useState(false);
  const [preview, setPreview] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [remove, setRemove] = useState('');
  const load = useCallback(
    async (signal) => {
      try {
        const res = await fetch(endpoint, { cache: 'no-store', signal });
        if (!res.ok) throw new Error();
        const value = await res.json();
        if (!Array.isArray(value?.waiting)) throw new Error();
        if (!signal?.aborted) {
          setData(value);
          setError('');
        }
      } catch {
        if (!signal?.aborted) {
          setData(null);
          setError(t.error);
        }
      }
    },
    [endpoint, t],
  );
  useEffect(() => {
    const ctrl = new AbortController();
    queueMicrotask(() => {
      if (!ctrl.signal.aborted) void load(ctrl.signal);
    });
    return () => ctrl.abort();
  }, [load]);
  function reset() {
    setConfirmFinish(false);
    setPreview('');
    setCopied(false);
    setEdit(null);
    setRemove('');
  }
  async function change(action, fields = {}) {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...fields, action }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) await load();
        setError(result.error === 'full' ? t.full : t.error);
        return;
      }
      if (result.memory) setData((prev) => ({ ...prev, memory: result.memory }));
      else await load();
      if (action !== 'use') reset();
      setStarted(action === 'start');
    } catch {
      setError(t.error);
    } finally {
      setBusy(false);
    }
  }
  const date = (value) => new Date(value).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const address = inbox.address || inbox.label;
  const m = data?.memory;
  const due = data?.waiting.filter((r) => r.status === 'due').length;
  const kind = tab === 'documents' ? 'document' : 'workflow';
  const prompt = m?.review_id ? t.reviewPrompt(address, m.since, m.started_at) : preview;
  const list = m?.shortcuts.filter((s) => s.kind === kind) ?? [];
  function show(text) {
    setPreview(text);
    setCopied(false);
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  const text = tab === 'review' ? prompt : preview;
  const actions = (r) => (
    <div className={'mcpe-memory-actions'}>
      <Btn size="sm" variant="secondary" disabled={busy} onClick={() => show(t.followPrompt(address, r.id))}>
        {t.draft}
      </Btn>
      {data.canEdit && r.status === 'due' && (
        <Btn size="sm" variant="ghost" disabled={busy} onClick={() => change('later', { id: r.id })}>
          {t.later}
        </Btn>
      )}
      {data.canEdit && (
        <Btn size="sm" variant="ghost" disabled={busy} onClick={() => change('done', { id: r.id })}>
          {t.done}
        </Btn>
      )}
    </div>
  );
  const promptContent = text && (
        <PromptSlot started={started} active={air && tab === 'review'} label={t.paste} instruction={t.instruction}>
        <div className={'mcpe-memory-prompt'}>
          <label>
            {t.paste}
            <textarea className="input" rows={4} value={text} readOnly onFocus={(e) => e.target.select()} />
          </label>
          <div className={'mcpe-memory-actions'}>
            <Btn size="sm" onClick={() => copy(text)}>
              {copied ? t.copied : t.copy}
            </Btn>
            {tab === 'review' && (
              <>
                <Btn
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => (confirmFinish ? change('finish', { id: m.review_id }) : setConfirmFinish(true))}
                >
                  {confirmFinish ? t.checked : t.finish}
                </Btn>
                <Btn size="sm" variant="ghost" disabled={busy} onClick={() => change('discard', { id: m.review_id })}>
                  {t.discard}
                </Btn>
              </>
            )}
          </div>
        </div>
        </PromptSlot>
      );
  return (
    <>
      <div className={'mcpe-memory-tabs'}>
        {tabs.map((k) => (
          <button
            type="button"
            key={k}
            aria-pressed={k === tab}
            disabled={busy}
            onClick={() => {
              reset();
              setTab(k);
            }}
          >
            {t[k]}
            {k === 'waiting' && due > 0 ? ' · ' + due : ''}
          </button>
        ))}
      </div>
      <ReviewSlot active={air && tab === 'review'} loading={!data && !error}>
      {error && (
        <div role="alert">
          {error}{' '}
          <Btn variant="ghost" size="sm" onClick={() => load()}>
            {t.reload}
          </Btn>
        </div>
      )}
      {!data && !error && <p>{t.loading}</p>}
      {data && tab === 'review' && (
        <>
          <div className={'mcpe-memory-row'}>
            <div>
              <strong>{m.finished_at ? t.last + ' ' + date(m.finished_at) : t.first}</strong>
              <p>
                {m.review_id
                  ? date(m.since) + ' – ' + date(m.started_at)
                  : m.reviewed_through
                    ? t.through + ' ' + date(m.reviewed_through)
                    : t.window}
              </p>
            </div>
            {!m.review_id && (
              <Btn size="sm" disabled={busy} onClick={() => change('start')}>
                {t.start}
              </Btn>
            )}
          </div>
          {m.review_id && !air && <p>{t.instruction}</p>}
        </>
      )}
      {tab === 'review' && promptContent}
      </ReviewSlot>
      {data && tab === 'waiting' && (
        <>
          {!data.allowed ? (
            <p>{t.pro}</p>
          ) : (
            <>
              <p>{t.tracking}</p>
              {['due', 'pending', 'failed', 'replied'].map((status) => {
                const rows = data.waiting.filter((r) => r.status === status);
                if (!rows.length) return null;
                return (
                  <div key={status}>
                    <strong>
                      {t[status]} · {rows.length}
                    </strong>
                    {rows.map((r) => (
                      <div className={'mcpe-memory-row'} key={r.id}>
                        <div>
                          <bdi>{r.subject || t.noSubject}</bdi>
                          <p>{date(r.replied_at || r.due_at)}</p>
                        </div>
                        {['due', 'pending'].includes(status) && actions(r)}
                      </div>
                    ))}
                  </div>
                );
              })}
              {!data.waiting.length && <p>{t.empty}</p>}
            </>
          )}
          <Btn size="sm" variant="secondary" disabled={busy} onClick={() => load()}>
            {t.reload}
          </Btn>
        </>
      )}
      {data && ['documents', 'workflows'].includes(tab) && (
        <>
          <p>{kind === 'document' ? t.docHelp : t.flowHelp}</p>
          {list.map((s) => (
            <div key={s.id} className={'mcpe-memory-row'}>
              <div>
                <strong>{s.name}</strong>
                <p>
                  {s.query}
                  {s.days ? ' · ' + s.days + ' ' + t.days : ''}
                </p>
                {s.last_used_at && (
                  <small>
                    {t.used} {date(s.last_used_at)}
                  </small>
                )}
              </div>
              <div className={'mcpe-memory-actions'}>
                <Btn
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    show(
                      kind === 'document'
                        ? t.documentPrompt(address, s.query, s.days)
                        : t.workflowPrompt(address, s.query),
                    );
                    void change('use', { id: s.id });
                  }}
                >
                  {t.prepare}
                </Btn>
                <Btn
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    reset();
                    setEdit(s);
                  }}
                >
                  {t.edit}
                </Btn>
                <Btn
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => (remove === s.id ? change('remove', { id: s.id }) : setRemove(s.id))}
                >
                  {remove === s.id ? t.confirm : t.remove}
                </Btn>
                {remove === s.id && (
                  <Btn variant="ghost" size="sm" onClick={() => setRemove('')}>
                    {t.cancel}
                  </Btn>
                )}
              </div>
            </div>
          ))}
          {!edit ? (
            <Btn
              size="sm"
              disabled={busy}
              onClick={() => {
                reset();
                setEdit({ kind, name: '', query: '', days: 30 });
              }}
            >
              {kind === 'document' ? t.newDoc : t.newFlow}
            </Btn>
          ) : (
            <form
              className={'mcpe-memory-form'}
              onSubmit={(e) => {
                e.preventDefault();
                void change('save', edit);
              }}
            >
              <label>
                {t.name}
                <input
                  className="input"
                  required
                  maxLength={80}
                  value={edit.name}
                  onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                />
              </label>
              <label>
                {kind === 'document' ? t.terms : t.steps}
                <textarea
                  className="input"
                  rows={2}
                  required
                  maxLength={800}
                  value={edit.query}
                  onChange={(e) => setEdit({ ...edit, query: e.target.value })}
                />
              </label>
              {kind === 'document' && (
                <label>
                  {t.period}
                  <input
                    className="input"
                    type="number"
                    min="1"
                    max="365"
                    required
                    value={edit.days || ''}
                    onChange={(e) => setEdit({ ...edit, days: Number(e.target.value) })}
                  />
                </label>
              )}
              <div className={'mcpe-memory-actions'}>
                <Btn size="sm" type="submit" disabled={busy || !edit.name.trim() || !edit.query.trim()}>
                  {t.save}
                </Btn>
                <Btn type="button" variant="ghost" size="sm" disabled={busy} onClick={reset}>
                  {t.cancel}
                </Btn>
              </div>
            </form>
          )}
        </>
      )}
      {tab !== 'review' && promptContent}
      {data && tab === 'workflows' && (
        <div className={'mcpe-memory-schedule'}>
          <strong>{t.scheduled}</strong>
          {data.rules.map((r) => (
            <p key={r.id}>
              {r.name} ·{' '}
              {r.enabled && !r.paused_reason && !r.disabled_reason
                ? t.every + ' ' + r.interval_minutes + ' ' + t.minutes
                : t.paused}
            </p>
          ))}
          {data.brief && (
            <p>
              {t.brief} ·{' '}
              {data.brief.paused_at
                ? t.paused
                : String(data.brief.hour).padStart(2, '0') + ':00 ' + data.brief.timezone}
            </p>
          )}
          {!data.rules.length && !data.brief && <p>{t.empty}</p>}
          <Btn size="sm" variant="secondary" onClick={manage}>
            {t.manage}
          </Btn>
        </div>
      )}
    </>
  );
}

function ReviewSlot({ active, loading, children }) {
  if (!active) return children;
  return <div className="memory-review" aria-busy={loading}>{children}</div>;
}

function PromptSlot({ started, active, label, instruction, children }) {
  if (!active) return children;
  return <details open={started} className="memory-prompt"><summary>{label}</summary><p>{instruction}</p>{children}</details>;
}
