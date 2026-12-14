'use client';
import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { useAppLocale } from '../../../components/i18n/AppLocaleProvider';
import { calendarCopy } from './copy.mjs';
import { manage } from './actions';
import { davHosts, zohoHosts } from './providers.mjs';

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

function AccessForm({connection, calendars, t}) {
  if (!calendars.length) return <p>{t.noCalendars}</p>;
  return <form action={manage}>
    <input type="hidden" name="id" value={connection.id}/>
    <input type="hidden" name="revision" value={connection.grant_revision}/>
    <h2>{t.choose}</h2>
    <strong><bdi>{connection.account}</bdi></strong>
    <p>{t.guidance}</p>
    {calendars.map(calendar => {
      const writable = connection.can_write && calendar.writable !== false;
      const grant = Object.hasOwn(connection.calendar_grants, calendar.id) ? connection.calendar_grants[calendar.id] : 'off';
      return <label key={calendar.id} className="calendar-grant">
        <bdi>{calendar.name}</bdi>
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
      <a href="/dashboard/calendars">{t.cancelEdit}</a>
    </div>
  </form>;
}

export default function Panel({keys, connections, review, status, operator, configure, calendars}) {
  const locale = useAppLocale()?.locale ?? 'en';
  const t = calendarCopy(locale);
  const [key, setKey] = useState(keys[0]?.id);
  const [provider, setProvider] = useState('graph');
  const providers = {
    graph: 'Microsoft Outlook', google: 'Google Calendar', icloud: 'Apple iCloud',
    caldav: 'Migadu, Fastmail, mailbox.org', nextcloud: 'Nextcloud', zoho: 'Zoho Calendar', custom: t.custom,
  };
  const custom = provider === 'nextcloud' || provider === 'custom';
  const oauth = provider === 'graph' || provider === 'google';
  const selected = keys.find(k => k.id === key);
  const label = c => keys.find(k => k.id === c.api_key_id)?.label;
  const target = connections.find(c => c.id === review?.connection);
  const current = connections.find(c => c.id === configure);
  return <main className="calendar-settings">
    <a href="/dashboard/settings">← {t.back}</a>
    <h1>{t.title}</h1>
    {['saved','approved','rejected','connected','error','discoveryError'].includes(status) && <section role="status">{t[status]}</section>}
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
    {connections.map(c => {
      const count = Object.keys(c.calendar_grants).length;
      const editable = operator && label(c);
      return <form key={c.id} action={manage}>
        <input type="hidden" name="id" value={c.id}/>
        <strong><bdi>{c.account}</bdi></strong>
        <span>{label(c) ?? t.keyUnavailable} · {c.can_write ? t.write : t.read}</span>
        <span>{count ? t.shared + ' · ' + count : t.private}</span>
        <div className="calendar-actions">
          {editable && current?.id !== c.id && <a href={'/dashboard/calendars?configure=' + c.id}>{count ? t.permissions : t.choose}</a>}
          {editable && ['graph', 'google'].includes(c.provider) && !c.can_write && <Submit action="upgrade">{t.upgrade}</Submit>}
          <Submit action="disconnect">{t.disconnect}</Submit>
        </div>
      </form>;
    })}
    {!operator ? <p>{t.roleRequired}</p> : keys.length ? <form action={manage}>
      <h2>{t.connect}</h2>
      <label>{t.key}<select name="key" value={key} onChange={e => setKey(e.target.value)}>
        {keys.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
      </select></label>
      <label>{t.providerAccess}<select key={key} name="access">
        <option value="read">{t.read}</option>
        {selected?.write && <option value="write">{t.write}</option>}
      </select></label>
      <p>{t.setup}</p>
      <label>{t.provider}<select value={provider} onChange={e => setProvider(e.target.value)}>
        {Object.entries(providers).map(([name, label]) => <option key={name} value={name}>{label}</option>)}
      </select></label>
      {!oauth && <div className="calendar-credentials" key={provider}>
        <input type="hidden" name="dav_provider" value={provider}/>
        {['caldav', 'zoho'].includes(provider) && <label>{t.server}<select name="host">
          {(provider === 'zoho' ? zohoHosts : davHosts).map(host => <option key={host}>{host}</option>)}
        </select></label>}
        {custom && <>
          <label>{provider === 'nextcloud' ? t.nextcloud : t.serverUrl}
            <input name="server_url" type="url" required placeholder="https://calendar.example.com" autoComplete="off"/>
          </label>
          <p>{t.serverHint}</p>
        </>}
        {provider === 'icloud' && <a href="https://support.apple.com/102654" target="_blank" rel="noreferrer">{t.appleHelp} ↗</a>}
        {provider === 'zoho' && <a href="https://www.zoho.com/calendar/help/setup-caldav-sync.html" target="_blank" rel="noreferrer">{t.zohoHelp} ↗</a>}
        <label>{custom ? t.username : t.user}<input name="user" type={custom ? 'text' : 'email'} required autoComplete="off"/></label>
        {custom && <label>{t.calendarEmail}<input name="email" type="email" autoComplete="off"/></label>}
        <label>{t.password}<input name="password" type="password" required autoComplete="new-password"/></label>
      </div>}
      <Submit action={oauth ? provider : 'caldav'}>{t.connect} · {oauth ? providers[provider] : 'CalDAV'}</Submit>
    </form> : <p>{t.empty}</p>}
  </main>;
}
