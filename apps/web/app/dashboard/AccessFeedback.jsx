'use client';
import {useEffect,useRef,useState} from 'react';
import {useFormStatus} from 'react-dom';
import {useAppLocale} from '../../components/i18n/AppLocaleProvider';
import {Icon} from '../../components/Primitives';
import { isKey } from '@/lib/keyboard.mjs';

const copy = {
  en:['Hold to disconnect','Saving','Saved','Refreshing'],
  nb:['Hold inne for å koble fra','Lagrer','Lagret','Oppdaterer'],
  es:['Mantén pulsado para desconectar','Guardando','Guardado','Actualizando'],
  fr:['Maintenir pour déconnecter','Enregistrement','Enregistré','Actualisation'],
  de:['Zum Trennen gedrückt halten','Wird gespeichert','Gespeichert','Wird aktualisiert'],
  it:['Tieni premuto per disconnettere','Salvataggio','Salvato','Aggiornamento'],
  pt:['Mantenha pressionado para desconectar','Salvando','Salvo','Atualizando'],
  ja:['長押しで接続解除','保存中','保存しました','更新中'],
  ko:['길게 눌러 연결 해제','저장 중','저장됨','새로고침 중'],
  zh:['长按断开连接','正在保存','已保存','正在刷新'],
};
function useLabels(){return copy[useAppLocale()?.locale] ?? copy.en;}

const googleAvailability = {
  en:'Coming early 2027', nb:'Kommer tidlig i 2027', es:'Disponible a principios de 2027',
  fr:'Disponible début 2027', de:'Ab Anfang 2027', it:'In arrivo a inizio 2027',
  pt:'Disponível no início de 2027', ja:'2027年初めに公開予定', ko:'2027년 초 출시 예정', zh:'预计 2027 年初推出',
};

export function GooglePreview({children}) {
  const note=googleAvailability[useAppLocale()?.locale] ?? googleAvailability.en;
  return <span>{children} <small>{note}</small></span>;
}

export function BusyLabel({busy,children}) {
  return <span className="access-label"><span style={{opacity:busy?0:1}}>{children}</span>
    {busy && <span className="access-spinner" aria-hidden="true"/>}</span>;
}

export function RefreshButton({busy,label,onClick,compact=false}) {
  const refreshing=useLabels()[3];
  return <button type="button" className={compact?'access-refresh':'btn btn-secondary access-refresh'}
    title={label} aria-label={busy?refreshing:label} aria-busy={busy} disabled={busy} onClick={onClick}>
    <span className="access-rotate" aria-hidden="true"><Icon name="refresh" size={16}/></span>
    {!compact && label}
  </button>;
}

export function SaveMark({busy,saved}) {
  const [,saving,done]=useLabels();
  return <span className="access-mark" role="status" aria-live="polite">
    {busy ? <span className="access-spinner" aria-hidden="true"/> :
      saved ? <span key={saved} className="access-tick" aria-hidden="true"><Icon name="check" size={14}/></span> : null}
    <span className="access-sr">{busy?saving:saved?done:''}</span>
  </span>;
}

const duration=1000;
export function HoldDisconnect({name,value,onConfirm,help}) {
  const [label]=useLabels();
  const {pending}=useFormStatus();
  const timer=useRef(null);
  const submit=useRef(null);
  const [holding,setHolding]=useState(false);
  // A completed press stays filled until the form settles or the row unmounts.
  const committed=useRef(false);
  const [complete,setComplete]=useState(false);
  useEffect(()=>{
    if(pending || !complete)return;
    const reset=setTimeout(()=>{
      committed.current=false;
      setComplete(false);
      setHolding(false);
    },1200);
    return ()=>clearTimeout(reset);
  },[pending,complete]);
  function cancel(){
    if(committed.current)return;
    clearTimeout(timer.current);
    timer.current=null;
    setHolding(false);
  }
  useEffect(()=>{
    const hide=()=>{if(document.hidden)cancel();};
    window.addEventListener('blur',cancel);
    document.addEventListener('visibilitychange',hide);
    return ()=>{
      window.removeEventListener('blur',cancel);
      document.removeEventListener('visibilitychange',hide);
      clearTimeout(timer.current);
    };
  },[]);
  function start(e){
    if(committed.current || pending || timer.current!==null || e.button!==0 || !e.isPrimary)return;
    setHolding(true);
    timer.current=setTimeout(()=>{
      timer.current=null;
      committed.current=true;
      setComplete(true);
      submit.current?.click();
    },duration);
  }
  return <>
    <button hidden style={{display:'none'}} type="submit" ref={submit} name={name} value={value} disabled={pending}/>
    <button type="button" className="access-hold" value="ask-disconnect" disabled={pending}
      title={help} aria-busy={pending} data-holding={holding} data-complete={complete} style={{'--hold-time':duration+'ms'}}
      onPointerDown={start} onPointerUp={cancel} onPointerLeave={cancel}
      onPointerCancel={cancel} onLostPointerCapture={cancel} onBlur={cancel}
      onPointerMove={e=>{
        if(timer.current===null)return;
        const r=e.currentTarget.getBoundingClientRect();
        if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)cancel();
      }}
      onContextMenu={e=>e.preventDefault()}
      onKeyDown={e=>{if(isKey(e,'Escape'))cancel();}}
      onClick={e=>{if(e.detail===0 && !pending && !committed.current){cancel();onConfirm();}}}>
      <BusyLabel busy={pending}>{label}</BusyLabel>
    </button>
  </>;
}
