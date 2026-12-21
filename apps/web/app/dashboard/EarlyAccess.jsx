'use client';
import {useId,useRef,useState} from 'react';
import {useAppLocale} from '../../components/i18n/AppLocaleProvider';
import {BusyLabel} from './AccessFeedback';
import {requestEarlyAccess} from './early-access';

const labels={
  en:['Apply for early access','Request early access to %s?','Cancel','Request access','Access requested','Couldn’t save your request. Please try again.'],
  nb:['Søk om tidlig tilgang','Vil du be om tidlig tilgang til %s?','Avbryt','Be om tilgang','Forespørsel sendt','Kunne ikke lagre forespørselen. Prøv igjen.'],
  es:['Solicitar acceso anticipado','¿Quieres solicitar acceso anticipado a %s?','Cancelar','Solicitar acceso','Acceso solicitado','No se pudo guardar la solicitud. Inténtalo de nuevo.'],
  fr:['Demander un accès anticipé','Demander un accès anticipé à %s ?','Annuler','Demander l’accès','Accès demandé','Impossible d’enregistrer la demande. Réessayez.'],
  de:['Frühzugriff anfragen','Frühzugriff auf %s anfragen?','Abbrechen','Zugriff anfragen','Zugriff angefragt','Anfrage konnte nicht gespeichert werden. Bitte erneut versuchen.'],
  it:['Richiedi accesso anticipato','Vuoi richiedere l’accesso anticipato a %s?','Annulla','Richiedi accesso','Accesso richiesto','Impossibile salvare la richiesta. Riprova.'],
  pt:['Solicitar acesso antecipado','Solicitar acesso antecipado a %s?','Cancelar','Solicitar acesso','Acesso solicitado','Não foi possível salvar a solicitação. Tente novamente.'],
  ja:['先行アクセスを申請','%s の先行アクセスを申請しますか？','キャンセル','申請する','申請済み','申請を保存できませんでした。もう一度お試しください。'],
  ko:['사전 이용 신청','%s 사전 이용을 신청하시겠어요?','취소','신청하기','신청 완료','신청을 저장하지 못했습니다. 다시 시도하세요.'],
  zh:['申请提前体验','要申请提前体验 %s 吗？','取消','申请访问','已申请','无法保存申请，请重试。'],
};

export default function EarlyAccess({product,status,children,onRequested}) {
  const [apply,question,cancel,confirm,sent,retry]=labels[useAppLocale()?.locale] ?? labels.en;
  const dialog=useRef(null);
  const id=useId();
  const [state,setState]=useState('idle');
  const busy=state==='saving';
  async function submit() {
    if (busy) return;
    setState('saving');
    const ok=await requestEarlyAccess(product).catch(()=>false);
    if (!ok) return setState('error');
    dialog.current?.close();
    setState('sent');
    onRequested?.();
  }
  return <div className="google-offer">
    {children}
    {status==='pending' || state==='sent' ? <span role="status">{sent}</span> :
      <button className="btn early-apply" type="button" aria-haspopup="dialog"
        onClick={()=>{setState('idle');dialog.current.showModal();}}>{apply}</button>}
    <dialog ref={dialog} className="early-dialog" aria-labelledby={id}
      onCancel={e=>{if(busy)e.preventDefault();}}
      onClick={e=>{if(!busy && e.target===e.currentTarget)dialog.current.close();}}>
      <div>
        <h2 id={id}>{question.replace('%s',product==='calendar'?'Google Calendar':'Google Contacts')}</h2>
        {state==='error' && <p role="alert">{retry}</p>}
        <footer>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>dialog.current.close()}>{cancel}</button>
          <button type="button" className="btn btn-primary" disabled={busy} aria-busy={busy} onClick={submit}>
            <BusyLabel busy={busy}>{confirm}</BusyLabel>
          </button>
        </footer>
      </div>
    </dialog>
  </div>;
}
