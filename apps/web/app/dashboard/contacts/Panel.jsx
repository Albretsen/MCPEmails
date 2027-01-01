'use client';
import EarlyAccess from '../EarlyAccess';
import {setupCopy} from '../setup-copy.mjs';
import {keySnapshot} from './key-selection.mjs';
import {HoldDisconnect,GooglePreview} from '../AccessFeedback';
import {useState,useId} from 'react';
import {useAppLocale} from '../../../components/i18n/AppLocaleProvider';
import {Icon} from '../../../components/Primitives';
import {manageContacts} from './actions';
import {providers} from './policy.mjs';
import CardDavFields from './CardDavFields';
import {directoryCopy} from './directory-copy.mjs';
import {copy} from './copy.mjs';
import {connectionCopy} from '../calendars/connection-copy.mjs';
import {guideCopy} from '../calendars/access-guide.mjs';
import Access,{BookName,Mark,Modes,Submit} from './Access.jsx';

function Account({book,t,keyLabel,open,paused}) {
  const [confirm,setConfirm]=useState(false);
  const hint=useId();
  return <section aria-label={book.label} className="book-account ct-card">
    <Access book={book} t={t} keyLabel={keyLabel}/>
    {book.disabled && <p role="status">{paused}</p>}
    {confirm ? <form action={manageContacts} className="ct-decision">
      <input type="hidden" name="revision" value={book.revision}/><strong>{t.confirmDisconnect}</strong>
      <div className="book-actions">
        <button type="button" onClick={()=>setConfirm(false)}>{t.cancel}</button>
        <Submit className="ct-destructive" name="disconnect" value={book.id}>{t.disconnect}</Submit>
      </div>
    </form> : <div className="ct-between ct-account-foot">
      {!book.disabled && <button type="button" className="ct-link" onClick={()=>open(book.id)}>{t.list}<Icon name="chevron" size={14}/></button>}
      {book.canReauthorize && <form action={manageContacts}>
        <input type="hidden" name="book" value={book.id}/>
        <input type="hidden" name="revision" value={book.revision}/>
        <Submit name="access" value="reauthorize" aria-label={t.reauthorize+' · '+book.label} aria-describedby={hint}>{t.reauthorize}</Submit>
        <small id={hint} className="access-hint">{t.reauthorizeHint}</small>
      </form>}
      <form action={manageContacts}>
        <input type="hidden" name="revision" value={book.revision}/>
        <HoldDisconnect name="disconnect" value={book.id} help={t.confirmDisconnect} onConfirm={()=>setConfirm(true)}/>
      </form>
    </div>}
  </section>;
}

function Permissions({t,provider,canWrite,readOnlyGoogle}) {
  const [mode,setMode]=useState('read');
  const [extras,setExtras]=useState({});
  const editing=canWrite && mode==='edit';
  return <>
    {!canWrite && !readOnlyGoogle && <p className="ct-muted"><strong>{t.read}</strong> · {t.needKey}</p>}
    {canWrite && <div className="ct-stack">
      <div className="ct-between"><strong>{t.mode}</strong><Modes t={t} name="mode" value={mode} onChange={setMode}/></div>
      {editing && <input type="hidden" name="write" value="on"/>}
    </div>}
    {provider==='graph' && <fieldset className="ct-stack">
      <legend>{t.options}</legend>
      {['directory','orgContacts','folders'].map(name=>
        <label className="ct-check" key={name}><input type="checkbox" name={name} checked={!!extras[name]}
          onChange={e=>setExtras({...extras,[name]:e.target.checked})}/>{t[name]}</label>)}
    </fieldset>}
    <p>{t.info}</p>
    {editing && <p>{t.directEdits}</p>}
    {editing && <p>{t.review} {t.warning}</p>}
    {Object.values(extras).some(Boolean) && <p>{t.extraRead}</p>}
  </>;
}

function Setup({t,keys,options,labels,locale,googleContactWrites,googleComingSoon,onRequested}) {
  const words=setupCopy(locale);
  const [selected,setProvider]=useState('');
  const [keyId,setKey]=useState(keys.length===1 ? keys[0].id : '');
  const choices=keys.length>1 ? [...keys,{
    id:keySnapshot(keys),label:t.allKeys,contactWrite:keys.every(k=>k.contactWrite),all:true,
  }] : keys;
  const active=choices.find(k=>k.id===keyId) ?? {id:'',contactWrite:false};
  const provider=options.includes(selected)?selected:options[0];
  const readOnlyGoogle=provider==='google' && !googleContactWrites;
  const preview=googleComingSoon && <EarlyAccess product="contacts" status={googleComingSoon} onRequested={onRequested}>
    <label className="google-preview">
      <input type="radio" disabled checked={false} readOnly/>
      <Mark provider="google"/><GooglePreview>{providers.google}</GooglePreview>
    </label>
  </EarlyAccess>;
  if (!options.length && preview) return <div className="ct-providers">{preview}</div>;
  if (!options.length) return <p role="status">{labels.noSetup}</p>;
  if (!keys.length) return <p>{t.noKeys} <a href="/dashboard/keys">{labels.refreshKey} →</a></p>;
  return <form action={manageContacts} className="ct-card ct-setup">
    <fieldset>
      <legend>{t.provider}</legend>
      <div className="ct-providers">
        {preview}
        {options.map(id=><label key={id}>
          <input type="radio" name="provider" checked={provider===id} value={id} onChange={()=>setProvider(id)}/>
          <Mark provider={id}/>{providers[id]}
        </label>)}
      </div>
    </fieldset>
    <p>{readOnlyGoogle && <><strong>{t.read}</strong> · </>}{t[provider]}</p>
    <div className="ct-pair">
      {keys.length===1 && active.id ? <small className="access-key"><input type="hidden" name="key" value={active.id}/><bdi>{active.label}</bdi></small> :
      <label><span>{t.key} <span className="setup-required">*</span></span><select name="key" required value={active.id} onChange={e=>setKey(e.target.value)}>
        <option value="" disabled>{labels.chooseKey}</option>
        {choices.map(k=><option value={k.id} key={k.id}>{k.label}</option>)}</select></label>}
      <label>{words.name}<input name="label" placeholder={providers[provider]} maxLength={80}/></label>
    </div>
    {keys.length>1 && active.id && !active.all && <small className="access-key"><bdi>{active.label}</bdi></small>}
    {active.all && <p>{words.scope}</p>}
    {active.id && <>{provider==='vcf' ? <label><span>vCard (.vcf) <span className="setup-required">*</span></span><input key={active.id} type="file" name="vcf" accept=".vcf,text/vcard" required/></label> :
      <Permissions key={provider+active.id} t={t} provider={provider} readOnlyGoogle={readOnlyGoogle} canWrite={!readOnlyGoogle && active.contactWrite}/>}
    {provider==='carddav' && <CardDavFields key={active.id} t={t} locale={locale}/>}
    {provider!=='vcf' && <p>{guideCopy(locale).continued}</p>}
    </>}
    <div className="book-actions">
      {!active.id && <span className="setup-hint" role="status">{words.needKey}</span>}
      <Submit disabled={!active.id}>{t.connect} · {providers[provider]}</Submit></div>
  </form>;
}

function Guide({labels,locale,options,ready}) {
  const t=guideCopy(locale);
  const [feedback,setFeedback]=useState('');
  async function copyPrompt(){
    try {await navigator.clipboard.writeText(labels.contactsPrompt);setFeedback(labels.copied);}
    catch {setFeedback(labels.copyFailed);}
  }
  return <div className="ct-guide">
    {ready && <section><h2>{labels.test}</h2><p>{labels.refresh}</p><blockquote>{labels.contactsPrompt}</blockquote>
      <div className="book-actions"><button onClick={copyPrompt}><Icon name="copy"/>{labels.copy}</button><span role="status">{feedback}</span></div>
    </section>}
    <section><h2>{t.providers}</h2><p>{options.map(id=>providers[id]).join(' · ')}</p><p>{t.contacts}</p><p>{t.search}</p></section>
    <section><h2>{t.history}</h2><p>{t.storage}</p><p>{t.visibility}</p>
      <div className="book-actions"><a href="/dashboard/security">{t.history} →</a><a href="/dashboard/usage">{t.usage} →</a></div>
    </section>
  </div>;
}

export default function Panel({contactWrites,googleContactWrites,review,keys,connections,providers:enabled,googleComingSoon,onRequested,view='books',open}) {
  const locale=useAppLocale()?.locale;
  const t={...copy(locale),...directoryCopy(locale)};
  if(contactWrites===false)t.needKey=t.readOnlyAccess;
  const labels=connectionCopy(locale);
  const options=Object.keys(providers).filter(id=>enabled.includes(id));
  const ready=connections.some(c=>!c.disabled && keys.some(k=>k.id===c.api_key_id));
  if (review) return <form className="ct-card ct-review" action={manageContacts}>
    <h2>{copy(locale)[review.action]}</h2>
    <BookName book={review} subtitle={review.key}/>
    <dl>{['before','after'].map(field=>review[field] && <div key={field}>
      <dt>{t[field]}</dt><dd><bdi>{review[field].name}</bdi><br/><bdi dir="ltr">{review[field].email}</bdi></dd>
    </div>)}</dl>
    {review.action==='delete' && <strong>{t.warning}</strong>}
    <p>{t.review}</p>
    <input type="hidden" name="review" value={review.id}/>
    <div className="book-actions">
      <button type="submit" name="decision" value="reject">{t.reject}</button>
      <Submit name="decision" value="approve">{t.approve}</Submit>
    </div>
  </form>;
  if(view==='guide')return <Guide {...{labels,locale,options,ready}}/>;
  if(view==='setup')return <Setup {...{t,keys,options,labels,locale,googleContactWrites,googleComingSoon,onRequested}}/>;
  return <div className="ct-books">{connections.map(c=>
    <Account key={c.revision || c.id} t={t} book={c} keyLabel={keys.find(k=>k.id===c.api_key_id)?.label ?? t.inactive} open={open} paused={labels.paused}/>
  )}</div>;
}
