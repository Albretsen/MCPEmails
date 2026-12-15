'use client';
import {useState} from 'react';
import {useFormStatus} from 'react-dom';
import {MIcon} from '../../../components/MarketingPrimitives';
import {Icon} from '../../../components/Primitives';
import {manageContacts} from './actions';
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
  return <button className={className} type="submit" {...props} disabled={pending} aria-busy={pending}>{children}{pending && ' …'}</button>;
}

export function Modes({t,value,onChange,name='access',label}) {
  return <fieldset className="ct-modes" aria-label={label || t.mode}>
    {['read','edit'].map(mode=><label key={mode}>
      <input type="radio" name={name} value={mode} checked={value===mode} onChange={()=>onChange(mode)}/>
      {mode==='read' ? <Icon name="eye" size={15}/> :
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4"/></svg>}
      {mode==='read'?t.read:t.both}
    </label>)}
  </fieldset>;
}

export default function Access({book,t,keyLabel,compact=false}) {
  const current=book.writes?'edit':'read';
  const [choice,choose]=useState(current);
  const canChange=book.canEnable || book.canDisable;
  const explanation=book.provider==='vcf'?t.snapshot:t.needKey;
  return <form className="book-access" action={manageContacts}>
    <div className="ct-between">
      <BookName book={book} subtitle={compact ? null : keyLabel}/>
      {canChange ? <Modes t={t} label={book.label+' · '+t.mode} value={choice} onChange={choose}/> :
        <span className="ct-muted" title={explanation}><Icon name="eye" size={15}/>{t.read}</span>}
    </div>
    {!canChange && !compact && !book.disabled && <small>{explanation}</small>}
    {choice!==current && <div className="ct-decision">
      <input type="hidden" name="book" value={book.id}/>
      <input type="hidden" name="revision" value={book.revision}/>
      <p>{choice==='edit'?t.enableHint:t.disableHint}</p>
      <div className="book-actions">
        <button type="button" onClick={()=>choose(current)}>{t.cancel}</button>
        <Submit>{choice==='edit'?t.enable:t.disable}</Submit>
      </div>
    </div>}
  </form>;
}
