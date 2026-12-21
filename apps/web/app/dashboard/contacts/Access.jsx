'use client';
import {BusyLabel,SaveMark} from '../AccessFeedback';
import {createContext,useContext,useId,useState} from 'react';
import {useFormStatus} from 'react-dom';
import {MIcon} from '../../../components/MarketingPrimitives';
import {Icon} from '../../../components/Primitives';
import {saveBookAccess} from './actions';
import {providers} from './policy.mjs';

export function Mark({provider}) {
  return <span className={'ct-mark ct-'+provider} aria-hidden="true">
    {provider === 'google' ? <MIcon name="google" size={19}/> : provider === 'graph' ?
      <svg width="19" height="19" viewBox="0 0 21 21"><path fill="#f25022" d="M0 0h10v10H0z"/><path fill="#7fba00" d="M11 0h10v10H11z"/><path fill="#00a4ef" d="M0 11h10v10H0z"/><path fill="#ffb900" d="M11 11h10v10H11z"/></svg>
      : <Icon name={provider==='vcf'?'download':'users'} size={19}/>}
  </span>;
}

export function BookName({book,subtitle}) {
  return <div className="ct-source"><Mark provider={book.provider}/>
    <div><strong><bdi>{book.label}</bdi></strong><small>{providers[book.provider]}{subtitle && <> · <bdi>{subtitle}</bdi></>}</small></div>
  </div>;
}

export function Submit({children,className='book-primary',...props}) {
  const {pending}=useFormStatus();
  return <button className={className} type="submit" {...props} disabled={pending || props.disabled} aria-busy={pending}><BusyLabel busy={pending}>{children}</BusyLabel></button>;
}

export function Modes({t,value,onChange,name,label,disabled}) {
  const group=useId();
  return <fieldset className="ct-modes" disabled={disabled} aria-label={label || t.mode}>
    {['read','edit'].map(mode=><label key={mode}>
      <input type="radio" name={name ?? group} value={mode} checked={value===mode} onChange={()=>onChange(mode)}/>
      {mode==='read' ? <Icon name="eye" size={15}/> :
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4"/></svg>}
      {mode==='read'?t.read:t.both}
    </label>)}
  </fieldset>;
}

export const AccessUpdates=createContext(null);

export default function Access({book,t,keyLabel,compact=false}) {
  const update=useContext(AccessUpdates);
  const current=book.writes?'edit':'read';
  const [pending,setPending]=useState('');
  const [error,setError]=useState(false);
  const canChange=book.canEnable || book.canDisable;
  const explanation=book.provider==='vcf'?t.snapshot:t.needKey;
  async function choose(mode) {
    if(pending || current===mode)return;
    setPending(mode);
    setError(false);
    try {
      const next=await saveBookAccess(book.id,book.revision,mode);
      if(!next || next.status==='error')throw new Error();
      update(next,book.id);
    } catch {
      setError(true);
    } finally {
      setPending('');
    }
  }
  return <div className="book-access" aria-busy={!!pending}>
    <div className="ct-between">
      <BookName book={book} subtitle={compact ? null : keyLabel}/>
      <SaveMark busy={!!pending} saved={book.saved && book.revision}/>
      {canChange ? <Modes t={t} label={book.label+' · '+t.mode} value={pending||current} disabled={!!pending} onChange={choose}/> :
        <span className="ct-muted" title={explanation}><Icon name="eye" size={15}/>{t.read}</span>}
    </div>
    {canChange && <small className="access-hint">{book.writes?t.disableHint:
      <>{t.enableHint} {t.directEdits} {t.review} {book.provider!=='carddav' && t.extraRead}</>}</small>}
    {!canChange && !compact && !book.disabled && <small>{explanation}</small>}
    {error && <p role="alert">{t.accessError}</p>}
  </div>;
}
