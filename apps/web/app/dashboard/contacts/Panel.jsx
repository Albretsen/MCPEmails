'use client';
import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { useAppLocale } from '../../../components/i18n/AppLocaleProvider';
import { manageContacts } from './actions';
import { providers } from './policy.mjs';
import CardDavFields from './CardDavFields';
import { copy } from './copy.mjs';
import ChatPrompt from './ChatPrompt';

function Submit({children, id}) {
  const { pending } = useFormStatus();
  return <button className={id ? "disconnect" : "connect"} type="submit" name={id ? 'disconnect' : undefined} value={id} disabled={pending}>{pending ? '…' : children}</button>;
}

export default function Panel({review, keys, connections, status, providers: enabled}) {
  const locale = useAppLocale()?.locale;
  const t = copy(locale);
  const options = Object.keys(providers).filter(id => enabled.includes(id));
  const [selected, setProvider] = useState('');
  const [keyId,setKey] = useState('');
  const activeKey = keys.find(k => k.id === keyId) ?? keys[0];
  const provider = options.includes(selected) ? selected : options[0];
  const ready = connections.some(c => !c.disabled && keys.some(k => k.id === c.api_key_id));
  return <main className="contacts-settings">
    <nav className="contacts-actions">
      <a href="/dashboard/settings">← {t.settings}</a>
    </nav>
    <h1>{t.title}</h1>
    {['connected','disconnected','error','approved','rejected'].includes(status) && <p role={status === 'error' ? 'alert' : 'status'}>{t[status]}</p>}
    {review && <form action={manageContacts}>
      <h2>{t[review.action]}</h2>
      <strong><bdi>{review.label}</bdi> · {providers[review.provider]} · <bdi>{review.key}</bdi></strong>
      <dl>{['before','after'].map(field => review[field] && <div key={field}>
        <dt>{t[field]}</dt>
        <dd><bdi>{review[field].name}</bdi><br/><bdi dir="ltr">{review[field].email}</bdi></dd>
      </div>)}</dl>
      {review.action === 'delete' && <strong>{t.warning}</strong>}
      <p>{t.review}</p>
      <input type="hidden" name="review" value={review.id}/>
      <div className="contacts-actions">
        <button type="submit" name="decision" value="reject">{t.reject}</button>
        <button type="submit" name="decision" value="approve">{t.approve}</button>
      </div>
    </form>}
    <p>{t.info}</p>
    {ready && <ChatPrompt copy={t} prompt={t.contactsPrompt}/>}
    <details className="contacts-help">
      <summary>{t.summary}</summary>
      <p>{t.privacy}</p>
      <p>{t.storage}</p>
      <p>{t.search}</p>
      <p>{t.visibility}</p>
      <div className="contacts-actions">
        <a href="/dashboard/security">{t.history} →</a>
        <a href="/dashboard/usage">{t.usage} →</a>
      </div>
    </details>
    {connections.map(c => <form key={c.id} action={manageContacts}>
      <strong><bdi>{c.label}</bdi></strong>
      {c.writes && !c.disabled && <span>{keys.some(k => k.id === c.api_key_id && k.contactWrite) ? t.editable : t.writesPaused}</span>}
      {c.disabled && <span role="status">{t.paused}</span>}
      <div className="contacts-actions">
        <span>{providers[c.provider]} · {keys.find(k => k.id === c.api_key_id)?.label ?? t.inactive}</span>
        <Submit id={c.id}>{t.disconnect}</Submit>
      </div>
    </form>)}
    {!options.length ? <p role="status">{t.noSetup}</p> : !keys.length ?
      <p>{t.noKeys} <a href="/dashboard/keys">{t.refreshKey} →</a></p> : <form action={manageContacts}>
      <h2>{t.connect}</h2>
      <label>{t.key}<select name="key" value={activeKey?.id} onChange={e=>setKey(e.target.value)}>{keys.map(k => <option value={k.id} key={k.id}>{k.label}</option>)}</select></label>
      <label>{t.label}<input name="label" required maxLength={80}/></label>
      <label>{t.provider}<select name="provider" value={provider} onChange={e=>setProvider(e.target.value)}>
        {options.map(value => <option key={value} value={value}>{providers[value]}</option>)}
      </select></label>
      <p>{t[provider]}</p>
      {provider === 'vcf' ? <label>vCard (.vcf)<input key={activeKey?.id} type="file" name="vcf" accept=".vcf,text/vcard" required/></label> :
        <div className="contacts-credentials" key={provider + activeKey?.id}>
          {['google','graph'].includes(provider) && <>
            <label className="contacts-actions"><input type="checkbox" name="directory"/>{t.directory}</label>
            {provider === 'graph' && <label className="contacts-actions"><input type="checkbox" name="orgContacts"/>{t.orgContacts}</label>}
            {provider === 'google' ? <label className="contacts-actions"><input type="checkbox" name="other"/>{t.other}</label> :
              <label className="contacts-actions"><input type="checkbox" name="folders"/>{t.folders}</label>}
          </>}
          {activeKey?.contactWrite && <>
            <label className="contacts-actions"><input type="checkbox" name="write"/>{t.write}</label>
            <p>{t.review}</p>
          </>}
        </div>}
      {provider === 'carddav' && <CardDavFields key={activeKey?.id} t={t} locale={locale}/>}
      <Submit>{t.connect} · {providers[provider]}</Submit>
    </form>}
  </main>;
}
