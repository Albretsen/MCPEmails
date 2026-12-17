import type { Locale } from '@/i18n/routing';

type Copy = {
  message: string;
  accept: string;
  decline: string;
  privacy: string;
  error: string;
};

export const airConsentCopy: Record<Locale, Copy> = {
  en: {
    message: 'The Air test automatically assigns a design. A first-party cookie stores a random ID for 30 days to keep the design consistent and measure signups. Declining keeps Original and stores only your refusal.',
    accept: 'Accept', decline: 'Decline', privacy: 'Privacy', error: 'Couldn’t save your choice. Please try again.',
  },
  nb: {
    message: 'Air-testen tildeler automatisk et design. En førsteparts informasjonskapsel lagrer en tilfeldig ID i 30 dager for å beholde designet og måle registreringer. Hvis du avslår, får du Original, og vi lagrer bare avslaget.',
    accept: 'Godta', decline: 'Avslå', privacy: 'Personvern', error: 'Kunne ikke lagre valget. Prøv igjen.',
  },
  de: {
    message: 'Der Air-Test weist automatisch ein Design zu. Ein eigenes Cookie speichert 30 Tage lang eine zufällige ID, um das Design beizubehalten und Registrierungen zu messen. Bei Ablehnung bleibt Original und wir speichern nur die Ablehnung.',
    accept: 'Zustimmen', decline: 'Ablehnen', privacy: 'Datenschutz', error: 'Ihre Auswahl konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.',
  },
  es: {
    message: 'La prueba Air asigna un diseño automáticamente. Una cookie propia guarda un ID aleatorio durante 30 días para mantener el diseño y medir los registros. Si rechazas, verás Original y solo guardaremos tu rechazo.',
    accept: 'Aceptar', decline: 'Rechazar', privacy: 'Privacidad', error: 'No se pudo guardar tu elección. Vuelve a intentarlo.',
  },
  fr: {
    message: 'Le test Air attribue automatiquement un design. Un cookie interne conserve un identifiant aléatoire pendant 30 jours pour garder le même design et mesurer les inscriptions. En cas de refus, vous gardez Original et nous enregistrons uniquement votre refus.',
    accept: 'Accepter', decline: 'Refuser', privacy: 'Confidentialité', error: 'Impossible d’enregistrer votre choix. Veuillez réessayer.',
  },
  it: {
    message: 'Il test Air assegna automaticamente un design. Un cookie di prima parte conserva un ID casuale per 30 giorni per mantenere il design e misurare le registrazioni. Se rifiuti, vedrai Original e salveremo solo il rifiuto.',
    accept: 'Accetta', decline: 'Rifiuta', privacy: 'Privacy', error: 'Impossibile salvare la scelta. Riprova.',
  },
  pt: {
    message: 'O teste Air atribui um design automaticamente. Um cookie próprio armazena um ID aleatório por 30 dias para manter o design e medir os cadastros. Se recusar, você verá Original e só guardaremos sua recusa.',
    accept: 'Aceitar', decline: 'Recusar', privacy: 'Privacidade', error: 'Não foi possível salvar sua escolha. Tente novamente.',
  },
  ja: {
    message: 'Air テストではデザインが自動で割り当てられます。表示を統一し登録数を測定するため、自社 Cookie にランダムな ID を30日間保存します。拒否すると Original が表示され、拒否したことだけを保存します。',
    accept: '同意する', decline: '拒否する', privacy: 'プライバシー', error: '選択を保存できませんでした。もう一度お試しください。',
  },
  ko: {
    message: 'Air 테스트는 디자인을 자동으로 배정합니다. 디자인을 유지하고 가입 수를 측정하기 위해 자사 쿠키에 무작위 ID를 30일간 저장합니다. 거절하면 Original이 표시되고 거절 의사만 저장됩니다.',
    accept: '동의', decline: '거절', privacy: '개인정보 처리방침', error: '선택을 저장하지 못했습니다. 다시 시도해 주세요.',
  },
  zh: {
    message: 'Air 测试自动分配设计。第一方 Cookie 会保存随机 ID 30 天，以保持设计一致并统计注册量。拒绝后将显示 Original，我们只会记录你的拒绝。',
    accept: '同意', decline: '拒绝', privacy: '隐私政策', error: '无法保存你的选择，请重试。',
  },
};
