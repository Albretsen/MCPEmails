'use client';
import {useState} from 'react';
import {useFormStatus} from 'react-dom';
import {useAppLocale} from '../../../components/i18n/AppLocaleProvider';
import {calendarCopy} from './copy.mjs';
import {manage} from './actions';

function Submit({action,children}) {
 const {pending}=useFormStatus();
 return <button type="submit" name="action" value={action} disabled={pending}>{pending?'…':children}</button>;
}
export default function Panel({keys,connections,review,status}) {
 const t=calendarCopy(useAppLocale()?.locale);
 const [key,setKey]=useState(keys[0]?.id);
 const [provider,setProvider]=useState('graph');
 const selected=keys.find(k=>k.id===key);
 const label=c=>keys.find(k=>k.id===c.api_key_id)?.label;
 const target=connections.find(c=>c.id===review?.connection);
 return <main className="calendar-settings">
  <a href="/dashboard/settings">← {t.back}</a>
  <h1>{t.title}</h1>
  {['approved','rejected','connected','error'].includes(status)&&<section role="status">{t[status]}</section>}
  {target&&<form action={manage}>
   <input type="hidden" name="id" value={target.id}/><input type="hidden" name="review" value={review.id}/>
   <h2>{t.review} · {t[review.plan.action]}</h2>
   <bdi>{target.account} / {review.plan.calendar} · {label(target)}</bdi>
   {review.plan.before&&<><strong>{t.current}</strong><pre>{JSON.stringify(review.plan.before,null,2)}</pre></>}
   <strong>{t.changes}</strong><pre>{JSON.stringify(review.plan.args,null,2)}</pre>
   <p>{t.warning}</p>
   <div><Submit action="approve">{t.approve}</Submit> <Submit action="reject">{t.reject}</Submit></div>
  </form>}
  <p>{t.intro}</p>
  {connections.map(c=><form key={c.id} action={manage}>
    <input type="hidden" name="id" value={c.id}/>
    <strong>{c.account}</strong><span>{label(c)} · {c.can_write?t.write:t.read}</span>
    <Submit action="disconnect">{t.disconnect}</Submit>
  </form>)}
  {keys.length?<form action={manage}>
   <h2>{t.connect}</h2>
   <label>{t.key}<select name="key" value={key} onChange={e=>setKey(e.target.value)}>{keys.map(k=><option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
   <select aria-label={t.read} key={key} name="access"><option value="read">{t.read}</option>{selected?.write&&<option value="write">{t.write}</option>}</select>
   <select aria-label={t.server} value={provider} onChange={e=>setProvider(e.target.value)}><option value="graph">Microsoft Graph</option><option value="caldav">CalDAV</option></select>
   {provider==='caldav'&&<>
    <label>{t.server}<select name="host"><option>cdav.migadu.com</option><option>caldav.fastmail.com</option><option>dav.mailbox.org</option></select></label>
    <label>{t.user}<input name="user" type="email" required autoComplete="off"/></label>
    <label>{t.password}<input name="password" type="password" required autoComplete="new-password"/></label>
   </>}
   <Submit action={provider}>{t.connect} · {provider==='graph'?'Microsoft':'CalDAV'}</Submit>
  </form>:<p>{t.empty}</p>}
 </main>
}
