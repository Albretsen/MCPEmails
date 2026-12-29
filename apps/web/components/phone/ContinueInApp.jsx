'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocale } from 'next-intl';
import { phonePlatform } from '@/lib/store-links.mjs';
import { useStoresReach } from '../marketing/StoreLinks';
import { Icon } from '../Primitives';
import { setupLink, watchReturn } from './continue-setup.mjs';
import styles from './continue-in-app.module.css';

const labels = {
  en: ['Continue in the MCPEmails app', 'Use the same account and workspace in the app. If it doesn’t open, you can continue here.'],
  nb: ['Fortsett i MCPEmails-appen', 'Bruk samme konto og arbeidsområde i appen. Hvis appen ikke åpnes, kan du fortsette her.'],
  es: ['Continuar en la app de MCPEmails', 'Usa la misma cuenta y el mismo espacio de trabajo en la app. Si no se abre, puedes continuar aquí.'],
  fr: ['Continuer dans l’app MCPEmails', 'Utilisez le même compte et le même espace de travail dans l’app. Si elle ne s’ouvre pas, continuez ici.'],
  de: ['In der MCPEmails-App fortfahren', 'Verwende in der App dasselbe Konto und denselben Arbeitsbereich. Falls die App nicht geöffnet wird, kannst du hier fortfahren.'],
  it: ['Continua nell’app MCPEmails', 'Usa lo stesso account e lo stesso spazio di lavoro nell’app. Se non si apre, puoi continuare qui.'],
  pt: ['Continuar no app MCPEmails', 'Use a mesma conta e o mesmo espaço de trabalho no app. Se ele não abrir, você pode continuar aqui.'],
  zh: ['在 MCPEmails 应用中继续', '请在应用中使用相同的账号和工作区。如果应用未打开，可以在这里继续。'],
  ja: ['MCPEmails アプリで続ける', 'アプリでは同じアカウントとワークスペースを使用してください。アプリが開かない場合はここで続けられます。'],
  ko: ['MCPEmails 앱에서 계속하기', '앱에서 같은 계정과 워크스페이스를 사용하세요. 앱이 열리지 않으면 여기서 계속할 수 있어요.'],
};

function Launch({ step, assistant, userId, workspaceId, onReturn }) {
  const [action, hint] = labels[useLocale()] ?? labels.en;
  const [link, setLink] = useState(null);
  const [attempted, setAttempted] = useState(false);
  const cleanup = useRef(null);

  useEffect(() => {
    let active = true;
    const platform = phonePlatform(navigator.userAgent, navigator.maxTouchPoints);
    // Prepare before the tap so Safari can open the app within the user gesture.
    setupLink(platform, { step, assistant, userId, workspaceId })
      .then(url => { if (active) setLink(url); })
      .catch(() => {}); // Keep web setup usable if the browser lacks Web Crypto.
    return () => { active = false; cleanup.current?.(); };
  }, [step, assistant, userId, workspaceId]);

  function openApp() {
    cleanup.current?.();
    setAttempted(true);
    cleanup.current = watchReturn(() => {
      setAttempted(false);
      onReturn?.();
    });
    // No timed store redirect. A missing app or cancelled launch leaves the
    // current form and its primary action available in this tab.
    try { window.location.assign(link); } catch { cleanup.current(); }
  }

  if (!link) return null;
  return <div className={styles.option} data-continue-in-app={step}>
    <button type="button" onClick={openApp}>
      {action} <Icon name="external" size={14} />
    </button>
    {attempted && <div role="status">{hint}</div>}
  </div>;
}

const subscribe = () => () => {};
const mobile = () => phonePlatform(navigator.userAgent, navigator.maxTouchPoints) !== 'desktop';

export function useSetupAvailable() {
  const available = useStoresReach();
  const phone = useSyncExternalStore(subscribe, mobile, () => false);
  return available && phone && process.env.NEXT_PUBLIC_APP_ENV === 'staging';
}

export function ContinueInApp(props) {
  if (!useSetupAvailable()) return null;
  const { step, assistant, userId, workspaceId } = props;
  return <Launch key={JSON.stringify([step, assistant, userId, workspaceId])} {...props} />;
}
