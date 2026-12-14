'use client';
import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { useAppLocale } from '../../../components/i18n/AppLocaleProvider';
import { calendarCopy } from './copy.mjs';
import { delegateLocked } from './health.mjs';
import { connectionMessage, healthCopy } from './health-copy.mjs';
import { manage, loadCalendars, saveSelection, checkConnection, reconnectDav } from './actions';
import { useRouter } from 'next/navigation';
import Setup from './Setup';
import Review from './Review';

function Submit({action, children}) {
  const {pending} = useFormStatus();
  return <button type="submit" name="action" value={action} disabled={pending}>{pending ? '…' : children}</button>;
}

function AccessForm({connection, calendars, t, close}) {
  const router = useRouter();
  const [error, setError] = useState(false);
  const [dirty, setDirty] = useState(false);
  const upgrade = !connection.can_write && ['graph','google'].includes(connection.provider);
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
    {upgrade && <div className="calendar-actions">
      <p>{dirty ? t.saveFirst : t.upgradeHelp}</p>
      {!dirty && <Submit action="upgrade">{t.upgrade}</Submit>}
    </div>}
    <p>{t.guidance} {t.providerLimit}</p>
    {connection.delegate && !calendars.some(c => c.id === 'delegated:' + connection.delegate) &&
      <p role="alert">{t.delegateDenied}</p>}
    {[...calendars].sort((a,b) => Number(!!b.primary) - Number(!!a.primary)).map(calendar => {
      const writable = connection.can_write && calendar.writable !== false;
      const grant = Object.hasOwn(connection.calendar_grants, calendar.id) ? connection.calendar_grants[calendar.id] : 'off';
      return <label key={calendar.id} className="calendar-grant">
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

export default function Panel({keys, connections, review, status, diagnostic, operator, configure, calendars}) {
  const locale = useAppLocale()?.locale ?? 'en';
  const t = { ...calendarCopy(locale), ...healthCopy(locale) };
  const label = c => keys.find(k => k.id === c.api_key_id)?.label;
  const target = connections.find(c => c.id === review?.connection);
  const current = connections.find(c => c.id === configure);
  return <main className="calendar-settings">
    <nav className="calendar-actions"><a href="/dashboard/settings">← {t.back}</a><a href="/dashboard/contacts">{t.contacts} →</a></nav>
    <h1>{t.title}</h1>
    {['permissionDenied','expired','rateLimited','wrongAccount','reconnected','revoked','saved','approved','rejected','connected','error','discoveryError',
      'googleDisabled','googleDenied','googleConsent','googleList','googleSave','googleAuth'].includes(status) && <section role="status">{connectionMessage(t, diagnostic ?? status)}</section>}
    {target && <Review target={target} review={review} t={t} locale={locale} keyLabel={label(target)}/>}
    <p>{t.intro}</p>
    <details className="calendar-help">
      <summary>{t.help}</summary>
      <p>{t.flow}</p>
      <ul>{[t.graphHelp,t.googleHelp,t.nextHelp,t.davHelp].map(text => <li key={text}>{text}</li>)}</ul>
      <p>{t.privacyHelp}</p>
    </details>
    {current && calendars && <AccessForm key={current.grant_revision} connection={current} calendars={calendars} t={t}/>}
    {!operator ? <p>{t.roleRequired}</p> : <Setup keys={keys} t={t}/>}
    {!!connections.length && <h2>{t.accounts} ({connections.length})</h2>}
    {connections.map(c => <Account key={c.id + c.grant_revision} c={c} label={label(c)} t={t}
      editable={operator && !!label(c)} current={current?.id === c.id}/>)}
  </main>;
}

function Account({c, label, t, editable, current}) {
  const [health, setHealth] = useState(null);
  const [testing, setTesting] = useState(false);
  const [selection, setSelection] = useState(null);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const count = Object.keys(c.calendar_grants).length;
  const calendars = selection?.revision === c.grant_revision && selection.calendars;
  async function check() {
    setTesting(true);
    setMessage('');
    const result = await checkConnection(c.id, c.grant_revision).catch(() => ({status:'discoveryError'}));
    setHealth(result);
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
  return <article>
    <form action={manage}>
      <input type="hidden" name="id" value={c.id}/>
      <input type="hidden" name="revision" value={c.grant_revision}/>
      <strong><bdi>{c.account}</bdi></strong>
      <span>{label ?? t.keyUnavailable} · {c.can_write ? t.write : t.read}</span>
      <span>{count ? t.active + ' · ' + count : t.private}</span>
      {c.shared && <span>{t.sharedAccess}{c.delegate && <> · <bdi>{c.delegate}</bdi></>}</span>}
      {editable && <div className="calendar-actions">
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
      <div className="calendar-actions">
        {editable && !current && !calendars && <button type="button" value="configure" disabled={loading || testing} onClick={open}>
          {loading ? '…' : count ? t.permissions : t.choose}
        </button>}
        {editable && !current && !calendars && ['graph', 'google'].includes(c.provider) && !c.can_write && <Submit action="upgrade">{t.upgrade}</Submit>}

      </div>
      {message && <p role="status">{message}</p>}
    </form>
    {!calendars && <Recovery c={c} editable={editable} t={t}/>}
    {calendars && <AccessForm connection={c} calendars={calendars} t={t} close={close}/>}
  </article>;
}


function Recovery({ c, editable, t }) {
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
    <summary>{editable ? t.repair : t.disconnect}</summary>
    {open && <>
      {editable && <>
        <p>{t.recover}</p>
        {c.provider === 'caldav' ? <form action={replacePassword}>
          {binding}
          <label>{c.account.endsWith(' · cdav.migadu.com') ? t.mailboxPassword : t.password}
            <input name="password" type="password" autoComplete="new-password" required maxLength={1024}/>
          </label>
          {!c.can_write && <label className="calendar-check"><input type="checkbox" name="access" value="write"/>{t.write}</label>}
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
