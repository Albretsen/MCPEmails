'use client';
import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { useAppLocale } from '../../../components/i18n/AppLocaleProvider';
import { manageContacts } from './actions';
import { hosts, providers } from './policy.mjs';
import { copy } from './copy.mjs';

function Submit({children, id}) {
  const { pending } = useFormStatus();
  return <button type="submit" name={id ? 'disconnect' : undefined} value={id} disabled={pending}>{pending ? '…' : children}</button>;
}

export default function Panel({keys, connections, status}) {
  const t = copy(useAppLocale()?.locale);
  const [provider,setProvider] = useState('google');
  return <main className="calendar-settings">
    <a href="/dashboard/calendars">← {t.back}</a>
    <h1>{t.title}</h1>
    {['connected','disconnected','error'].includes(status) && <p role={status === 'error' ? 'alert' : 'status'}>{t[status]}</p>}
    <p>{t.info}</p>
    {connections.map(c => <form key={c.id} action={manageContacts}>
      <strong><bdi>{c.label}</bdi></strong>
      <div className="calendar-actions">
        <span>{providers[c.provider]} · {keys.find(k => k.id === c.api_key_id)?.label ?? t.inactive}</span>
        <Submit id={c.id}>{t.disconnect}</Submit>
      </div>
    </form>)}
    {!keys.length ? <p>{t.noKeys}</p> : <form action={manageContacts}>
      <h2>{t.connect}</h2>
      <label>{t.key}<select name="key">{keys.map(k => <option value={k.id} key={k.id}>{k.label}</option>)}</select></label>
      <label>{t.label}<input name="label" required maxLength={80}/></label>
      <label>{t.provider}<select name="provider" value={provider} onChange={e=>setProvider(e.target.value)}>
        {Object.entries(providers).map(([value,name]) => <option key={value} value={value}>{name}</option>)}
      </select></label>
      <p>{t[provider]}</p>
      {provider === 'carddav' && <>
        <label>{t.host}<select name="host">{hosts.map(host => <option key={host}>{host}</option>)}</select></label>
        <label>{t.user}<input type="email" name="user" autoComplete="username" required maxLength={254}/></label>
        <label>{t.password}<input name="password" type="password" autoComplete="new-password" required maxLength={512}/></label>
      </>}
      <Submit>{t.connect} · {providers[provider]}</Submit>
    </form>}
  </main>;
}
