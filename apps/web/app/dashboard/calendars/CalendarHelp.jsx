'use client';

import { useRef } from 'react';
import { Icon } from '../../../components/Primitives';
import { guideCopy } from './access-guide.mjs';
import ChatPrompt from './ChatPrompt';
import { calendarNames } from './AccessGuide';

const labels = {
  en: ['Help', 'Calendar help', 'Close', 'Connecting an account', 'Privacy and approvals', 'Usage limits'],
  nb: ['Hjelp', 'Kalenderhjelp', 'Lukk', 'Koble til en konto', 'Personvern og godkjenninger', 'Bruksgrenser'],
  es: ['Ayuda', 'Ayuda del calendario', 'Cerrar', 'Conectar una cuenta', 'Privacidad y aprobaciones', 'Límites de uso'],
  fr: ['Aide', 'Aide sur les agendas', 'Fermer', 'Connecter un compte', 'Confidentialité et approbations', 'Limites d’utilisation'],
  de: ['Hilfe', 'Kalenderhilfe', 'Schließen', 'Konto verbinden', 'Datenschutz und Freigaben', 'Nutzungsgrenzen'],
  zh: ['帮助', '日历帮助', '关闭', '连接账号', '隐私和审批', '使用限制'],
};

export default function CalendarHelp({locale, t, providers, writes, ready}) {
  const ref = useRef(null);
  const [help, title, close, setup, privacy, limits] = labels[locale] ?? labels.en;
  const guide = guideCopy(locale);
  const names = providers.filter(id => Object.hasOwn(calendarNames,id)).map(id => calendarNames[id]);
  return <>
    <button className="btn btn-ghost" type="button" aria-haspopup="dialog" aria-controls="calendar-help"
      onClick={() => ref.current.showModal()}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9"/><path d="M9.2 9a2.8 2.6 0 1 1 4 2.4Q12 12 12 13.5M12 17h.01"/>
      </svg>{help}
    </button>
    <dialog ref={ref} id="calendar-help" aria-labelledby="calendar-help-title"
      onClick={e => { if (e.target === e.currentTarget) ref.current.close(); }}>
      <div className="calendar-help-body">
        <header>
          <h2 id="calendar-help-title">{title}</h2>
          <button className="btn btn-ghost" type="button" aria-label={close} onClick={() => ref.current.close()}><Icon name="x" size={18}/></button>
        </header>
        <div className="calendar-topics">
          <details>
            <summary>{t.explanation}</summary>
            <p>{guide.calendar}</p>
            <p>{t.guidance}</p>
          </details>
          {ready && <ChatPrompt copy={t} prompt={t.prompt}/>}
          {!!names.length && <details>
            <summary>{setup}</summary>
            <p>{t.flow}</p>
            <ul>
              {providers.includes('graph') && <li>{t.graphHelp}</li>}
              {providers.includes('google') && <li>{t.googleHelp}</li>}
              {providers.includes('custom') && <li>{t.nextHelp}</li>}
              {providers.some(id => id !== 'graph' && id !== 'google') && <li>{t.davHelp}</li>}
            </ul>
            <small>{guide.providers} · {names.join(' · ')}</small>
          </details>}
          <details>
            <summary>{privacy}</summary>
            <p>{guide.storage}</p>
            {writes && <p>{guide.retention}</p>}
            <p>{guide.visibility}</p>
          </details>
          {!!names.length && <details>
            <summary>{limits}</summary>
            <p>{guide.limits}</p>
            {writes && <><p>{guide.writes}</p><p>{guide.safety}</p></>}
          </details>}
        </div>
        <footer className="calendar-actions">
          <a href="/dashboard/security">{guide.history} →</a>
          <a href="/dashboard/usage">{guide.usage} →</a>
        </footer>
      </div>
    </dialog>
  </>;
}
