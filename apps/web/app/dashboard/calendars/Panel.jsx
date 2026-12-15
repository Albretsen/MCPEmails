'use client';
import { managementCopy } from './management-copy.mjs';
import { calendarBatch } from './calendar-batch.mjs';
import { useState, useTransition } from 'react';
import { useFormStatus } from 'react-dom';
import { useAppLocale } from '../../../components/i18n/AppLocaleProvider';
import { calendarCopy } from './copy.mjs';
import useSWR, { useSWRConfig } from 'swr';
import Brand, { brandFor, providerName } from './Brand';
import { delegateLocked, connectionHealth } from './health.mjs';
import { connectionMessage, healthCopy } from './health-copy.mjs';
import { manage, loadCalendarLists, saveSelection, reconnectDav } from './actions';
import { useRouter } from 'next/navigation';
import Setup from './Setup';
import ChatPrompt from './ChatPrompt';
import AccessGuide from './AccessGuide';
import { connectionCopy } from './connection-copy.mjs';
import Review from './Review';
import DavAccess from './DavAccess';

function Search({label, query, setQuery, empty, t}) {
  return <div className="calendar-actions">
    <input type="search" aria-label={label} placeholder={label} value={query} onChange={e => setQuery(e.target.value)}/>
    {query && <button type="button" className="btn btn-ghost" onClick={() => setQuery('')}>{t.clear}</button>}
    {empty && <span role="status">{t.noMatches}</span>}
  </div>;
}

function matches(query, ...values) {
  return values.join(' ').toLowerCase().includes(query.trim().toLowerCase());
}

function Submit({action, children}) {
  const {pending} = useFormStatus();
  return <button type="submit" className={action === 'permissions' ? 'btn btn-primary' : 'btn btn-secondary'} name="action" value={action} disabled={pending}>{pending ? '…' : children}</button>;
}

function AccessForm({connection, calendars, t, writes, refresh}) {
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState('');
  const [changes, setChanges] = useState({});
  const [saving, setSaving] = useState(false);
  const visible = calendar => matches(filter, calendar.name, calendar.owner);
  const dirty = Object.keys(changes).length > 0;
  const grants = connection.calendar_grants;
  const unavailable = connectionHealth(connection, calendars, connection.delegate).unavailable;
  function change(id, initial, value) {
    const next = {...changes, [id]:value};
    if (value === initial) delete next[id];
    setChanges(next);
    setError(false);
  }
  async function save(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    try {
      if (!await saveSelection(form)) return setError(true);
      await refresh();
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }
  if (!calendars.length) return <p className="calendar-notice">{t.noCalendars}</p>;
  return <form className="calendar-list" onSubmit={save}>
    <input type="hidden" name="id" value={connection.id}/>
    <input type="hidden" name="revision" value={connection.grant_revision}/>
    {connection.delegate && !calendars.some(c => c.id === 'delegated:' + connection.delegate) &&
      <p role="alert">{t.delegateDenied}</p>}
    {!!unavailable && <p role="alert">{t.partial} {t.missing} · {unavailable}</p>}
    {calendars.length > 5 && <Search label={t.findCalendar} query={filter} setQuery={setFilter} empty={!calendars.some(visible)} t={t}/>}
    {/* Hidden rows still submit, so filtering cannot revoke unrelated permissions. */}
    {[...calendars].sort((a,b) => Number(!!b.primary) - Number(!!a.primary)).map(calendar => {
      const writable = writes && connection.can_write && calendar.writable !== false;
      const grant = Object.hasOwn(grants, calendar.id) ? grants[calendar.id] : 'off';
      const initial = grant === 'write' && !writable ? 'off' : grant;
      const value = Object.hasOwn(changes,calendar.id) ? changes[calendar.id] : initial;
      const meta = [calendar.primary && t.primary, calendar.delegated && t.delegated,
        calendar.teams && t.fields.teams, calendar.meet && t.fields.google_meet,
        calendar.writable === false && t.providerReadOnly].filter(Boolean);
      return <label key={calendar.id} hidden={!visible(calendar)} className="calendar-grant">
        <span className="calendar-name">
          <span className="calendar-dot" data-level={value}/>
          <span><bdi>{calendar.name}</bdi>{!!meta.length && <small>{meta.join(' · ')}</small>}
            {calendar.owner && calendar.owner !== connection.account && <small>{t.owner} · <bdi>{calendar.owner}</bdi></small>}
          </span>
        </span>
        <input type="hidden" name="calendar_id" value={calendar.id}/>
        <select name="grant" value={value} disabled={saving} onChange={e => change(calendar.id,initial,e.target.value)}>
          <option value="off">{t.off}</option>
          <option value="availability">{t.availability}</option>
          <option value="read">{t.read}</option>
          {writable && <option value="write">{t.write}</option>}
        </select>
      </label>;
    })}
    {dirty && <div className="calendar-save">
      <p>{t.guidance} {t.providerLimit}</p>
      <div className="calendar-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? '…' : t.save}</button>
        <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => {setChanges({});setError(false);}}>{t.discard}</button>
        {error && <span role="alert">{t.saveError}</span>}
      </div>
    </div>}
  </form>;
}

export default function Panel({refresh, pending = [], keys, connections, review, status, diagnostic, operator, configure, calendars, providers, writes}) {
  const locale = useAppLocale()?.locale ?? 'en';
  const copy = connectionCopy(locale);
  const t = { ...calendarCopy(locale), ...healthCopy(locale), ...copy, ...managementCopy(locale) };
  const router = useRouter();
  const reload = refresh ?? (() => router.refresh());
  const {mutate} = useSWRConfig();
  function refreshAll() {
    startRefresh(async () => {
      await Promise.all([reload(), mutate(key => Array.isArray(key) && key[0] === 'calendar-list')]);
    });
  }
  const [refreshing, startRefresh] = useTransition();
  const [loadLists] = useState(() => calendarBatch(loadCalendarLists));
  const [query, setQuery] = useState('');
  const [connecting, setConnecting] = useState(!connections.length);
  const label = c => keys.find(k => k.id === c.api_key_id)?.label;
  const target = connections.find(c => c.id === review?.connection);
  const current = connections.find(c => c.id === configure && !c.disabled && operator && label(c));
  const ready = operator && connections.some(c => label(c) && !c.disabled && Object.keys(c.calendar_grants).length);
  const setup = operator && providers.length > 0;
  const selection = current && calendars;
  const visible = c => connections.length < 4 || matches(query, c.account, label(c), providerName(c));
  return <main className="page calendar-manager"><div className="calendar-main">
    <header className="page-header">
      <div className="grow">
        <h1 className="page-title">{t.title}</h1>
        <div className="page-sub">{t.intro}</div>
      </div>
      <div className="calendar-actions">
        {!!connections.length && <button className="btn btn-secondary" type="button" disabled={refreshing}
          onClick={refreshAll}>{refreshing ? '…' : t.reload}</button>}
        {!!connections.length && setup && <button type="button" className="btn btn-primary"
          aria-expanded={connecting} aria-controls="connect" onClick={() => setConnecting(!connecting)}>
          {connecting ? t.hide : '+ ' + t.batch}
        </button>}
      </div>
    </header>
    {['permissionDenied','expired','rateLimited','wrongAccount','reconnected','revoked','saved','approved','rejected','connected','error','discoveryError',
      'googleDisabled','googleDenied','googleConsent','googleList','googleSave','googleAuth'].includes(status) && <section role="status">{connectionMessage(t, diagnostic ?? status)}</section>}

    {target && writes && !target.disabled && <>
      <a href="/dashboard/calendars">← {t.title}</a>
      <Review target={target} review={review} t={t} locale={locale} keyLabel={label(target)}/>
    </>}
    {writes && !!pending.length && <section className="calendar-pending">
      <h2>{t.pending} ({pending.length})</h2>
      {pending.map(item => <a key={item.id} href={'/dashboard/calendars?review=' + encodeURIComponent(item.id)}>
        <span><strong>{t[item.action]} · <bdi>{item.calendar}</bdi></strong>
          <small><bdi>{item.account}</bdi> · <bdi>{item.keyLabel}</bdi></small></span>
        <time dateTime={item.expires}>{t.expires} {new Date(item.expires).toLocaleTimeString(locale, {hour:'2-digit', minute:'2-digit', timeZone:'UTC'})} UTC</time>
        <span>{t.review} →</span>
      </a>)}
    </section>}
    {!providers.length ? <p role="status">{t.noSetup}</p> : !writes && <p role="status">{t.writesPaused}</p>}
    {!operator && <p>{t.roleRequired}</p>}
    {setup && <div hidden={!!connections.length && !connecting}>
      <Setup refresh={reload} key={providers.join(',') + writes} keys={keys} providers={providers} t={t} hasAccounts={!!connections.length}/>
    </div>}
    {!!connections.length && <div className="calendar-heading">
      <h2 id="accounts">{t.accounts} ({connections.length})</h2>
      {connections.length >= 4 && <Search label={t.findAccount} query={query} setQuery={setQuery} empty={!connections.some(visible)} t={t}/>}
    </div>}
    {!!connections.length && !review && <details className="calendar-explanation"><summary>{t.explanation}</summary><p>{t.guidance} {t.providerLimit}</p></details>}
    {[...connections].sort((a,b) => Number(b.id === configure) - Number(a.id === configure)).map(c => <Account loadLists={loadLists} key={c.id} hidden={!visible(c)} c={c} label={label(c)} t={t}
      editable={operator && !!label(c)} writes={writes} initial={selection && current.id === c.id ? calendars : undefined} refresh={reload} review={review}/>)}
    {ready && !review && !selection && <ChatPrompt copy={copy} prompt={copy.prompt}/>}
    <AccessGuide providers={providers} locale={locale} writes={writes}>
      <p>{t.flow}</p>
      <ul>
        {providers.includes('graph') && <li>{t.graphHelp}</li>}
        {providers.includes('google') && <li>{t.googleHelp}</li>}
        {providers.includes('custom') && <li>{t.nextHelp}</li>}
        {providers.some(id => id !== 'graph' && id !== 'google') && <li>{t.davHelp}</li>}
      </ul>
    </AccessGuide>

  </div></main>;
}

function Account({loadLists, hidden, c, label, t, editable, initial, writes, refresh, review}) {
  const enabled = editable && !c.disabled;
  const [savedRevision, setSavedRevision] = useState(null);
  const {data, error, mutate, isValidating} = useSWR(
    enabled && !initial && !review ? ['calendar-list', c.id, c.grant_revision] : null,
    () => loadLists(c.id, c.grant_revision),
    {revalidateOnFocus:false, shouldRetryOnError:false, dedupingInterval:2000},
  );
  const result = initial ?? data;
  const calendars = !error && Array.isArray(result) ? result : null;
  const failed = error || result === null || (result && !calendars);
  const signIn = ['google','graph'].includes(c.provider) &&
    ['googleAuth','expired','googleConsent','permissionDenied','googleDenied'].includes(result?.status);
  async function afterSave() {
    setSavedRevision(c.grant_revision);
    await refresh();
  }
  return <article hidden={hidden} aria-label={c.account + (label ? " · " + label : "")}>
    <div className="calendar-identity">
      <Brand kind={brandFor(c)}/>
      <div><strong><bdi>{c.account.split(' · ')[0]}</bdi></strong>
        <small>{providerName(c)}{c.provider === 'caldav' && <> · <bdi>{c.account.split(' · ').at(-1)}</bdi></>} · {t.key} · <bdi>{label ?? t.keyUnavailable}</bdi></small>
        {c.shared && <small>{t.sharedAccess}{c.delegate && <> · <bdi>{c.delegate}</bdi></>}</small>}
      </div>
      {savedRevision && savedRevision !== c.grant_revision && <small role="status">{t.success}</small>}
    </div>
    {c.disabled && <p className="calendar-notice" role="status">{c.providerDisabled ? t.paused : t.writesPaused}</p>}
    {enabled && !review && (calendars
      ? <AccessForm key={'access-' + c.grant_revision} connection={c} writes={writes} calendars={calendars} t={t} refresh={afterSave}/>
      : failed ? <div className="calendar-notice calendar-actions">
          <p role="alert">{connectionMessage(t, error || !result ? 'discoveryError' : result)}</p>
          {signIn ? <form className="calendar-sign-in" action={manage}>
            <input type="hidden" name="id" value={c.id}/>
            <input type="hidden" name="revision" value={c.grant_revision}/>
            <Submit action="reconnect">{t.reauthorize}</Submit>
          </form> : <button type="button" disabled={isValidating} onClick={() => mutate()}>{isValidating ? t.loading : t.retry}</button>}
        </div>
        : <p role="status" className="calendar-notice">{t.loading}</p>)}
    <Recovery key={c.grant_revision} c={c} keyLabel={label} editable={editable} writes={writes} t={t}/>
  </article>;
}

function Recovery({ c, keyLabel, editable, writes, t }) {
  const router = useRouter();
  const [status, setStatus] = useState('');
  const [confirm, setConfirm] = useState('');
  const [open, setOpen] = useState(false);
  const binding = <>
    <input type="hidden" name="id" value={c.id}/>
    <input type="hidden" name="revision" value={c.grant_revision}/>
  </>;
  async function replacePassword(form) {
    const result = await reconnectDav(form).catch(() => 'discoveryError');
    setStatus(result);
    if (result === 'reconnected') router.push('/dashboard/calendars?configure=' + c.id + '&status=reconnected');
  }
  return <details className="calendar-repair" onToggle={e => {
    setOpen(e.currentTarget.open);
    setConfirm('');
    setStatus('');
  }}>
    <summary>{editable ? t.settings : t.disconnect}</summary>
    {open && <>
      {editable && !c.disabled && <>
        {writes && !c.can_write && ['google','graph'].includes(c.provider) && <form action={manage}>
          {binding}<p>{t.upgradeHelp}</p><Submit action="upgrade">{t.upgrade}</Submit>
        </form>}
        {writes && c.provider === 'caldav' && <DavAccess c={c} keyLabel={keyLabel} t={t}/>}
        <p>{t.recover}</p>
        {c.provider === 'caldav' ? <form action={replacePassword}>
          {binding}
          <label>{c.account.endsWith(' · cdav.migadu.com') ? t.mailboxPassword : t.password}
            <input name="password" type="password" autoComplete="new-password" required maxLength={1024}/>
          </label>
          <Submit action="reconnect">{t.renew}</Submit>
          {status && <span role="status">{connectionMessage(t, status)}</span>}
        </form> : <form action={manage}>
          {binding}
          <Submit action="reconnect">{t.reauthorize}</Submit>
        </form>}
        {c.provider === 'graph' && <details>
          <summary>{t.sharedAccess}</summary>
          <form action={manage}>
            {binding}
            <p>{t.sharingHelp}</p>
            <label>{t.delegate}<input type="email" name="delegate" defaultValue={c.delegate ?? ''} readOnly={delegateLocked(c)} autoComplete="off"/></label>
            <p>{delegateLocked(c) ? t.locked : t.delegateHelp}</p>
            <Submit action="shared">{t.shareConsent}</Submit>
          </form>
        </details>}
      </>}
      <form action={manage}>
        {binding}
        {confirm ? <>
          <p>{confirm === 'disconnect' ? t.disconnectHelp : t.privacy}</p>
          <div className="calendar-actions">
            <Submit action={confirm}>{confirm === 'disconnect' ? t.confirmDisconnect : t.confirmRevoke}</Submit>
            <button type="button" onClick={() => setConfirm('')}>{t.cancelEdit}</button>
          </div>
        </> : <div className="calendar-actions">
          {editable && Object.keys(c.calendar_grants).length > 0 &&
            <button type="button" value="ask-revoke" onClick={() => setConfirm('revoke')}>{t.revoke}</button>}
          <button type="button" value="ask-disconnect" onClick={() => setConfirm('disconnect')}>{t.disconnect}</button>
        </div>}
      </form>
    </>}
  </details>;
}
