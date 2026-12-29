'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocale } from 'next-intl';
import { phonePlatform } from '@/lib/store-links.mjs';
import { useStoresReach } from '../marketing/StoreLinks';
import { Icon } from '../Primitives';
import { setupLink, watchReturn } from './continue-setup.mjs';
import styles from './continue-in-app.module.css';

const labels = {
  en: ['Already using the app?', 'If the staging app is installed on this phone, open it with the same account and workspace. Otherwise, continue here.', 'Open the staging app'],
  nb: ['Bruker du appen allerede?', 'Har du testversjonen på denne mobilen, kan du åpne den med samme konto og arbeidsområde. Ellers kan du fortsette her.', 'Åpne testversjonen'],
  es: ['¿Ya usas la app?', 'Si tienes la versión de prueba en este teléfono, ábrela con la misma cuenta y el mismo espacio de trabajo. Si no, continúa aquí.', 'Abrir la app de prueba'],
  fr: ['Vous utilisez déjà l’app ?', 'Si la version de test est installée sur ce téléphone, ouvrez-la avec le même compte et le même espace de travail. Sinon, continuez ici.', 'Ouvrir la version de test'],
  de: ['Nutzt du die App schon?', 'Falls die Testversion auf diesem Gerät installiert ist, öffne sie mit demselben Konto und Arbeitsbereich. Sonst kannst du hier fortfahren.', 'Testversion öffnen'],
  it: ['Usi già l’app?', 'Se hai installato la versione di prova su questo telefono, aprila con lo stesso account e lo stesso spazio di lavoro. Altrimenti continua qui.', 'Apri la versione di prova'],
  pt: ['Já usa o app?', 'Se a versão de teste estiver instalada neste celular, abra-a com a mesma conta e o mesmo espaço de trabalho. Caso contrário, continue aqui.', 'Abrir a versão de teste'],
  zh: ['已经在使用应用了？', '如果手机上已安装测试版，请用相同的账号和工作区打开。否则可以在这里继续。', '打开测试版'],
  ja: ['アプリをお使いですか？', 'この端末にテスト版をインストール済みの場合は、同じアカウントとワークスペースで開いてください。それ以外の場合はここで続けられます。', 'テスト版を開く'],
  ko: ['이미 앱을 사용하고 계신가요?', '이 휴대폰에 테스트 버전이 설치되어 있다면 같은 계정과 워크스페이스로 여세요. 설치하지 않았다면 여기서 계속하세요.', '테스트 버전 열기'],
};

function Launch({ step, assistant, userId, workspaceId, onReturn }) {
  const [title, hint, action] = labels[useLocale()] ?? labels.en;
  const [link, setLink] = useState(null);
  const [expanded, setExpanded] = useState(false);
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
    cleanup.current = watchReturn(() => {
      setExpanded(false);
      onReturn?.();
    });
    // No timed store redirect. A missing app or cancelled launch leaves the
    // current form and its primary action available in this tab.
    try { window.location.assign(link); } catch { cleanup.current(); }
  }

  if (!link) return null;
  return <div className={styles.option} data-continue-in-app={step}>
    <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {title} <Icon name="chevron" size={14} />
    </button>
    {expanded && <div className={styles.instructions}>
      <div>{hint}</div>
      <button type="button" onClick={openApp}>{action} <Icon name="external" size={14} /></button>
    </div>}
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
