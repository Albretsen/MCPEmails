'use client';
import { managementCopy } from './management-copy.mjs';
import { useState, useTransition } from 'react';
import { useFormStatus } from 'react-dom';
import { useAppLocale } from '../../../components/i18n/AppLocaleProvider';
import { calendarCopy } from './copy.mjs';
import { delegateLocked } from './health.mjs';
import { connectionMessage, healthCopy } from './health-copy.mjs';
import { manage, loadCalendars, saveSelection, checkConnection, reconnectDav } from './actions';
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

function providerName(c) {
  return {graph:'Microsoft Outlook', google:'Google Calendar', caldav:'CalDAV'}[c.provider] ?? c.provider;
}

function matches(query, ...values) {
  return values.join(' ').toLowerCase().includes(query.trim().toLowerCase());
}

function Submit({action, children}) {
  const {pending} = useFormStatus();
  return <button type="submit" className={action === 'permissions' ? 'btn btn-primary' : 'btn btn-secondary'} name="action" value={action} disabled={pending}>{pending ? '…' : children}</button>;
}

function AccessForm({connection, calendars, t, close, keyLabel, writes}) {
  const router = useRouter();
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState('');
  const visible = calendar => matches(filter, calendar.name, calendar.owner);
  const [dirty, setDirty] = useState(false);
  const upgrade = writes && !connection.can_write && ['graph','google'].includes(connection.provider);
  function trackChanges(event) {
    const fields = event.currentTarget.querySelectorAll('select[name="grant"]');
    setDirty(Array.from(fields).some(field => !field.selectedOptions[0]?.defaultSelected));
  }
  async function save(form) {
    if (form.get('action') === 'upgrade') return manage(form);
    if (!await saveSelection(form).catch(() => false)) return setError(true);
    close(true);
    router.refresh();
  }
  if (!calendars.length) return <p>{t.noCalendars}</p>;
  return <form action={close ? save : manage} onChange={upgrade ? trackChanges : undefined}>
    <input type="hidden" name="id" value={connection.id}/>
    <input type="hidden" name="revision" value={connection.grant_revision}/>
    <h2>{t.choose}</h2>
    <strong><bdi>{connection.account}</bdi></strong>
    <span>{t.key} · <bdi>{keyLabel}</bdi></span>
    {upgrade && <div className="calendar-actions">
      <p>{dirty ? t.saveFirst : t.upgradeHelp}</p>
      {!dirty && <Submit action="upgrade">{t.upgrade}</Submit>}
    </div>}
    <p>{t.guidance} {t.providerLimit}</p>
    {connection.delegate && !calendars.some(c => c.id === 'delegated:' + connection.delegate) &&
      <p role="alert">{t.delegateDenied}</p>}
    {calendars.length > 5 && <Search label={t.findCalendar} query={filter} setQuery={setFilter} empty={!calendars.some(visible)} t={t}/>}
    {/* Hidden rows still submit, so filtering cannot revoke unrelated permissions. */}
    {[...calendars].sort((a,b) => Number(!!b.primary) - Number(!!a.primary)).map(calendar => {
      const writable = writes && connection.can_write && calendar.writable !== false;
      const grant = Object.hasOwn(connection.calendar_grants, calendar.id) ? connection.calendar_grants[calendar.id] : 'off';
      return <label key={calendar.id} hidden={!visible(calendar)} className="calendar-grant">
        <span><bdi>{calendar.name}</bdi>
          {calendar.primary && <small> · {t.primary}</small>}
          {calendar.delegated && <small> · {t.delegated}</small>}
          {calendar.teams && <small> · {t.fields.teams}</small>}
          {calendar.meet && <small> · {t.fields.google_meet}</small>}
          {calendar.owner && <small className="calendar-owner">{t.owner} · <bdi>{calendar.owner}</bdi></small>}
          {calendar.writable === false && <small> · {t.providerReadOnly}</small>}
        </span>
        <input type="hidden" name="calendar_id" value={calendar.id}/>
        <select name="grant" defaultValue={grant === 'write' && !writable ? 'off' : grant}>
          <option value="off">{t.off}</option>
          <option value="availability">{t.availability}</option>
          <option value="read">{t.read}</option>
          {writable && <option value="write">{t.write}</option>}
        </select>
      </label>;
    })}
    <div className="calendar-actions">
      <Submit action="permissions">{t.save}</Submit>
      {close ? <button type="button" onClick={() => close(false)}>{t.cancelEdit}</button>
        : <a href="/dashboard/calendars">{t.cancelEdit}</a>}
      {error && <span role="alert">{t.discoveryError}</span>}
    </div>
  </form>;
}

export default function Panel({pending = [], keys, connections, review, status, diagnostic, operator, configure, calendars, providers, writes}) {
  const locale = useAppLocale()?.locale ?? 'en';
  const copy = connectionCopy(locale);
  const t = { ...calendarCopy(locale), ...healthCopy(locale), ...copy, ...managementCopy(locale) };
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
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
          onClick={() => startRefresh(() => router.refresh())}>{refreshing ? '…' : t.reload}</button>}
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
    {selection && <AccessForm key={current.id + current.grant_revision} connection={current} calendars={calendars}
      keyLabel={label(current)} writes={writes} t={t}/>}
    {setup && <div hidden={!!connections.length && !connecting}>
      <Setup key={providers.join(',') + writes} keys={keys} providers={providers} t={t} hasAccounts={!!connections.length}/>
    </div>}
    {!!connections.length && <div className="calendar-heading">
      <h2 id="accounts">{t.accounts} ({connections.length})</h2>
      {connections.length >= 4 && <Search label={t.findAccount} query={query} setQuery={setQuery} empty={!connections.some(visible)} t={t}/>}
    </div>}
    {connections.map(c => <Account key={c.id} hidden={!visible(c)} c={c} label={label(c)} t={t}
      editable={operator && !!label(c)} writes={writes} current={!!selection && current.id === c.id}/>)}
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

function Account({hidden, c, label, t, editable, current, writes}) {
  const enabled = editable && !c.disabled;
  const [probe, setProbe] = useState(null);
  const health = probe && probe.revision === c.grant_revision && probe.result;
  const [testing, setTesting] = useState(false);
  const [selection, setSelection] = useState(null);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const grants = Object.values(c.calendar_grants);
  const count = grants.length;
  const calendars = enabled && selection && selection.revision === c.grant_revision && selection.calendars;
  async function check() {
    setTesting(true);
    setMessage('');
    const result = await checkConnection(c.id, c.grant_revision).catch(() => ({status:'discoveryError'}));
    setProbe({revision:c.grant_revision, result});
    setTesting(false);
  }
  async function open() {
    setMessage('');
    setLoading(true);
    const result = await loadCalendars(c.id, c.grant_revision).catch(() => null);
    setLoading(false);
    if (!Array.isArray(result)) return setMessage(result ? connectionMessage(t, result) : t.discoveryError);
    if (!result.length) return setMessage(t.noCalendars);
    setSelection({revision:c.grant_revision, calendars:result});
  }
  function close(saved) {
    setSelection(null);
    setMessage(saved ? t.saved : '');
  }
  return <article hidden={hidden} aria-label={c.account + (label ? " · " + label : "")}>
    <form action={manage}>
      <input type="hidden" name="id" value={c.id}/>
      <input type="hidden" name="revision" value={c.grant_revision}/>
      <div className="calendar-identity">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
          <rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M7 15h4"/>
        </svg>
        <div><strong><bdi>{c.account}</bdi></strong>
          <small>{providerName(c)} · {t.key} · <bdi>{label ?? t.keyUnavailable}</bdi></small>
        </div>
      </div>
      {c.providerDisabled && <span role="status">{t.paused}</span>}
      {count ? <div>
        <small className="calendar-status">{t.levels}</small>
        <ul className="calendar-levels" aria-label={t.levels}>
          {['availability','read','write'].map(level => {
            const total = grants.filter(grant => grant === level).length;
            return total ? <li key={level}>{t[level]} · {total}</li> : null;
          })}
        </ul>
      </div> : <span>{t.private}</span>}
      {enabled && <small className="calendar-status">{t.providerAccess} · {c.can_write && writes ? t.write : t.read}</small>}
      {c.shared && <span>{t.sharedAccess}{c.delegate && <> · <bdi>{c.delegate}</bdi></>}</span>}
      {enabled && <div className="calendar-actions">
        <button type="button" value="check" onClick={check} disabled={loading || testing}>{testing ? t.checking : t.check}</button>
        <span role="status" className="calendar-status">
          {health ? connectionMessage(t, health) : t.unverified}
          {health?.count != null && <> · {t.checked} {health.count}</>}
          {!!health?.unavailable && <> · {t.missing} {health.unavailable}</>}
          {health?.teams && <> · {t.fields.teams}</>}
          {health?.count > 0 && !health.teams && c.provider === 'graph' && <> · {t.noTeams}</>}
          {health?.meet && <> · {t.fields.google_meet}</>}
        </span>
      </div>}
      {enabled && !current && !calendars && <div className="calendar-actions calendar-edit">
        <button type="button" className="btn btn-secondary" value="configure" disabled={loading || testing} onClick={open}>
          {loading ? '…' : count ? t.permissions : t.choose}
        </button>
        {writes && ['graph', 'google'].includes(c.provider) && !c.can_write && <Submit action="upgrade">{t.upgrade}</Submit>}
      </div>}
      {message && <p role="status">{message}</p>}
    </form>
    {!calendars && <Recovery key={c.grant_revision} c={c} keyLabel={label} editable={editable} writes={writes} t={t}/>}
    {calendars && <AccessForm connection={c} keyLabel={label} writes={writes} calendars={calendars} t={t} close={close}/>}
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
    <summary>{editable ? c.disabled ? t.accountActions : t.repair : t.disconnect}</summary>
    {open && <>
      {editable && !c.disabled && <>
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
