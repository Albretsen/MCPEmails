'use client';
import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { useAppLocale } from '../../../components/i18n/AppLocaleProvider';
import { calendarCopy } from './copy.mjs';
import { manage, loadCalendars, saveSelection } from './actions';
import { useRouter } from 'next/navigation';
import Setup from './Setup';

function Submit({action, children}) {
  const {pending} = useFormStatus();
  return <button type="submit" name="action" value={action} disabled={pending}>{pending ? '…' : children}</button>;
}

function Details({data, locale, fields}) {
  const zone = data.time_zone ?? 'UTC';
  function display(key, value) {
    if (key === 'start' || key === 'end') return new Intl.DateTimeFormat(locale, {
      timeZone: zone, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      second: '2-digit', timeZoneName: 'shortOffset',
    }).format(new Date(value));
    if (Array.isArray(value)) return value.join('\n') || fields.empty;
    if (typeof value === 'object') return JSON.stringify(value, null, 2);
    if (['frequency', 'response', 'conference'].includes(key) && Object.hasOwn(fields, value)) return fields[value];
    return value || fields.empty;
  }
  return <dl>{Object.keys(fields).filter(key => Object.hasOwn(data, key) && data[key] != null).map(key =>
    <div key={key}><dt>{fields[key]}</dt><dd><bdi>{display(key, data[key])}</bdi></dd></div>
  )}</dl>;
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
    <p>{t.guidance}</p>
    {[...calendars].sort((a,b) => Number(!!b.primary) - Number(!!a.primary)).map(calendar => {
      const writable = connection.can_write && calendar.writable !== false;
      const grant = Object.hasOwn(connection.calendar_grants, calendar.id) ? connection.calendar_grants[calendar.id] : 'off';
      return <label key={calendar.id} className="calendar-grant">
        <span><bdi>{calendar.name}</bdi>
          {calendar.primary && <small> · {t.primary}</small>}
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

export default function Panel({keys, connections, review, status, operator, configure, calendars}) {
  const locale = useAppLocale()?.locale ?? 'en';
  const t = calendarCopy(locale);
  const label = c => keys.find(k => k.id === c.api_key_id)?.label;
  const target = connections.find(c => c.id === review?.connection);
  const current = connections.find(c => c.id === configure);
  return <main className="calendar-settings">
    <a href="/dashboard/settings">← {t.back}</a>
    <h1>{t.title}</h1>
    {['saved','approved','rejected','connected','error','discoveryError',
      'googleDisabled','googleDenied','googleConsent','googleList','googleSave','googleAuth'].includes(status) && <section role="status">{t[status]}</section>}
    {target && <form action={manage}>
      <input type="hidden" name="id" value={target.id}/><input type="hidden" name="review" value={review.id}/>
      <h2>{t.review} · {t[review.plan.action]}</h2>
      <bdi>{target.account} / {review.plan.calendar} · {label(target)}</bdi>
      {target.provider === 'caldav' && review.plan.before?.recurrence && !review.plan.args.occurrence_id && <strong>{t.series}</strong>}
      {review.plan.before && <><strong>{t.current}</strong><Details data={review.plan.before} fields={t.fields} locale={locale}/></>}
      {(review.plan.action !== 'cancel' || review.plan.args.occurrence_id) &&
        <><strong>{t.changes}</strong><Details data={review.plan.args} fields={t.fields} locale={locale}/></>}
      <p>{t.warning}</p>
      <div className="calendar-actions"><Submit action="approve">{t.approve}</Submit><Submit action="reject">{t.reject}</Submit></div>
    </form>}
    <p>{t.intro}</p>
    {current && calendars && <AccessForm key={current.grant_revision} connection={current} calendars={calendars} t={t}/>}
    {!operator ? <p>{t.roleRequired}</p> : <Setup keys={keys} t={t}/>}
    {!!connections.length && <h2>{t.accounts} ({connections.length})</h2>}
    {connections.map(c => <Account key={c.id} c={c} label={label(c)} t={t}
      editable={operator && !!label(c)} current={current?.id === c.id}/>)}
  </main>;
}

function Account({c, label, t, editable, current}) {
  const [selection, setSelection] = useState(null);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const count = Object.keys(c.calendar_grants).length;
  const calendars = selection?.revision === c.grant_revision && selection.calendars;
  async function open() {
    setMessage('');
    setLoading(true);
    const result = await loadCalendars(c.id, c.grant_revision).catch(() => null);
    setLoading(false);
    if (!result?.length) return setMessage(result ? t.noCalendars : t.discoveryError);
    setSelection({revision:c.grant_revision, calendars:result});
  }
  function close(saved) {
    setSelection(null);
    setMessage(saved ? t.saved : '');
  }
  return <article>
    <form action={manage}>
      <input type="hidden" name="id" value={c.id}/>
      <strong><bdi>{c.account}</bdi></strong>
      <span>{label ?? t.keyUnavailable} · {c.can_write ? t.write : t.read}</span>
      <span>{count ? t.shared + ' · ' + count : t.private}</span>
      <div className="calendar-actions">
        {editable && !current && !calendars && <button type="button" value="configure" disabled={loading} onClick={open}>
          {loading ? '…' : count ? t.permissions : t.choose}
        </button>}
        {editable && !current && !calendars && ['graph', 'google'].includes(c.provider) && !c.can_write && <Submit action="upgrade">{t.upgrade}</Submit>}
        <Submit action="disconnect">{t.disconnect}</Submit>
      </div>
      {message && <p role="status">{message}</p>}
    </form>
    {calendars && <AccessForm connection={c} calendars={calendars} t={t} close={close}/>}
  </article>;
}
