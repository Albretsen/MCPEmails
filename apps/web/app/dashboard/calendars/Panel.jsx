'use client';
import {useState} from 'react';
import {useFormStatus} from 'react-dom';
import {useAppLocale} from '../../../components/i18n/AppLocaleProvider';
import {calendarCopy,fieldCopy} from './copy.mjs';
import {manage} from './actions';

function Submit({action,children}) {
 const {pending}=useFormStatus();
 return <button type="submit" name="action" value={action} disabled={pending}>{pending?'…':children}</button>;
}
function Details({data,locale,fields}) {
 const zone=data.time_zone??'UTC';
 function display(key,value) {
   if(key==='start'||key==='end') return new Intl.DateTimeFormat(locale,{
     timeZone:zone,day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',timeZoneName:'shortOffset'
   }).format(new Date(value));
   if(Array.isArray(value)) return value.join('\n') || fields.empty;
   if(typeof value==='object') return JSON.stringify(value,null,2);
   if(['frequency','response'].includes(key)&&Object.hasOwn(fields,value)) return fields[value];
   return value || fields.empty;
 }
 return <dl>{Object.keys(fields).filter(key=>Object.hasOwn(data,key)&&data[key]!=null).map(key=>
   <div key={key}><dt>{fields[key]}</dt><dd><bdi>{display(key,data[key])}</bdi></dd></div>
 )}</dl>;
}
export default function Panel({keys,connections,review,status}) {
 const locale=useAppLocale()?.locale??'en';
 const t=calendarCopy(locale);
 const fields=fieldCopy(locale);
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
   {review.plan.before&&<><strong>{t.current}</strong><Details data={review.plan.before} fields={fields} locale={locale}/></>}
    {review.plan.action!=='cancel'&&<><strong>{t.changes}</strong><Details data={review.plan.args} fields={fields} locale={locale}/></>}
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
   <label>{fields.access}<select key={key} name="access"><option value="read">{t.read}</option>{selected?.write&&<option value="write">{t.write}</option>}</select></label>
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
