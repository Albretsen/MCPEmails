'use client';
import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { useAppLocale } from '../../../components/i18n/AppLocaleProvider';
import { manageContacts } from './actions';
import { providers } from './policy.mjs';
import CardDavFields from './CardDavFields';
import { directoryCopy } from './directory-copy.mjs';
import { copy } from './copy.mjs';
import { connectionCopy } from '../calendars/connection-copy.mjs';
import ChatPrompt from '../calendars/ChatPrompt';
import AccessGuide from '../calendars/AccessGuide';

function Submit({children, id}) {
  const { pending } = useFormStatus();
  return <button type="submit" name={id ? 'disconnect' : undefined} value={id} disabled={pending}>{pending ? '…' : children}</button>;
}

export function AccessButton({book,locale}) {
  if (!book?.canEnable && !book?.canDisable) return null;
  const t = directoryCopy(locale);
  return <form action={manageContacts} className="book-access">
    <input type="hidden" name="book" value={book.id}/>
    <input type="hidden" name="revision" value={book.revision}/>
    <input type="hidden" name="access" value={book.canEnable ? 'edit' : 'read'}/>
    <p>{book.canEnable ? t.enableHint : t.disableHint}</p>
    <Submit>{book.canEnable ? t.enable : t.disable}</Submit>
  </form>;
}

export default function Panel({review, keys, connections, providers: enabled}) {
  const locale = useAppLocale()?.locale;
  const t = copy(locale);
  const labels = connectionCopy(locale);
  const options = Object.keys(providers).filter(id => enabled.includes(id));
  const [selected, setProvider] = useState('');
  const [keyId,setKey] = useState('');
  const activeKey = keys.find(k => k.id === keyId) ?? keys[0];
  const provider = options.includes(selected) ? selected : options[0];
  const ready = connections.some(c => !c.disabled && keys.some(k => k.id === c.api_key_id));
  return <div className="calendar-settings">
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
      <div className="calendar-actions">
        <button type="submit" name="decision" value="reject">{t.reject}</button>
        <button type="submit" name="decision" value="approve">{t.approve}</button>
      </div>
    </form>}
    {!review && <>
    {connections.map(c => <section key={c.id} className="book-account">
      <div className="calendar-actions">
        <strong><bdi>{c.label}</bdi></strong>
        <span>{c.editable ? directoryCopy(locale).edit : directoryCopy(locale).read}</span>
      </div>
      <span>{providers[c.provider]} · {keys.find(k => k.id === c.api_key_id)?.label ?? t.inactive}</span>
      {c.disabled && <span role="status">{labels.paused}</span>}
      <AccessButton book={c} locale={locale}/>
      <form action={manageContacts} onSubmit={e => { if (!window.confirm(directoryCopy(locale).disconnect + " " + c.label)) e.preventDefault(); }}>
        <Submit id={c.id}>{t.disconnect}</Submit>
      </form>
    </section>)}
    <p>{t.info}</p>
    {ready && <ChatPrompt copy={labels} prompt={labels.contactsPrompt}/>}
    <AccessGuide providers={enabled} locale={locale} contacts/>
    {!options.length ? <p role="status">{labels.noSetup}</p> : !keys.length ?
      <p>{t.noKeys} <a href="/dashboard/keys">{labels.refreshKey} →</a></p> : <form action={manageContacts}>
      <h2>{t.connect}</h2>
      <label>{t.key}<select name="key" value={activeKey?.id} onChange={e=>setKey(e.target.value)}>{keys.map(k => <option value={k.id} key={k.id}>{k.label}</option>)}</select></label>
      <label>{t.label}<input name="label" required maxLength={80}/></label>
      <label>{t.provider}<select name="provider" value={provider} onChange={e=>setProvider(e.target.value)}>
        {options.map(value => <option key={value} value={value}>{providers[value]}</option>)}
      </select></label>
      <p>{t[provider]}</p>
      {provider === 'vcf' ? <label>vCard (.vcf)<input key={activeKey?.id} type="file" name="vcf" accept=".vcf,text/vcard" required/></label> :
        <div className="calendar-credentials" key={provider + activeKey?.id}>
          {['google','graph'].includes(provider) && <>
            <label className="calendar-actions"><input type="checkbox" name="directory"/>{t.directory}</label>
            {provider === 'graph' && <label className="calendar-actions"><input type="checkbox" name="orgContacts"/>{t.orgContacts}</label>}
            {provider === 'google' ? <label className="calendar-actions"><input type="checkbox" name="other"/>{t.other}</label> :
              <label className="calendar-actions"><input type="checkbox" name="folders"/>{t.folders}</label>}
          </>}
          {activeKey?.contactWrite && <>
            <label className="calendar-actions"><input type="checkbox" name="write"/>{t.write}</label>
            <p>{t.review}</p>
          </>}
        </div>}
      {provider === 'carddav' && <CardDavFields key={activeKey?.id} t={t} locale={locale}/>}
      <Submit>{t.connect} · {providers[provider]}</Submit>
    </form>}
    </>}
  </div>;
}
