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
    message: 'Join the Air design test? Our cookie stores a random ID for 90 days to show you the same design and link it to your account if you sign up. If you decline, you keep Original and we remember only your refusal for 90 days.',
    accept: 'Accept', decline: 'Decline', privacy: 'Privacy', error: 'Couldn’t save your choice. Please try again.',
  },
  nb: {
    message: 'Vil du delta i designtesten Air? Vi lagrer en tilfeldig ID i en egen informasjonskapsel i 90 dager for å vise samme design og knytte det til en eventuell registrering. Sier du nei, beholder du Original, og vi husker bare avslaget i 90 dager.',
    accept: 'Godta', decline: 'Avslå', privacy: 'Personvern', error: 'Kunne ikke lagre valget. Prøv igjen.',
  },
  de: {
    message: 'Am Designtest Air teilnehmen? Unser Cookie speichert 90 Tage lang eine zufällige ID, damit Sie dasselbe Design sehen und wir es einer möglichen Registrierung zuordnen können. Bei Ablehnung bleibt Original und wir speichern 90 Tage lang nur Ihre Ablehnung.',
    accept: 'Zustimmen', decline: 'Ablehnen', privacy: 'Datenschutz', error: 'Ihre Auswahl konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.',
  },
  es: {
    message: '¿Quieres participar en la prueba de diseño Air? Nuestra cookie guarda un ID aleatorio durante 90 días para mostrarte el mismo diseño y asociarlo a tu registro si creas una cuenta. Si rechazas, mantienes Original y solo recordamos tu rechazo durante 90 días.',
    accept: 'Aceptar', decline: 'Rechazar', privacy: 'Privacidad', error: 'No se pudo guardar tu elección. Vuelve a intentarlo.',
  },
  fr: {
    message: 'Participer au test de design Air ? Notre cookie conserve un identifiant aléatoire pendant 90 jours pour afficher le même design et le relier à une éventuelle inscription. Si vous refusez, vous gardez Original et nous mémorisons uniquement votre refus pendant 90 jours.',
    accept: 'Accepter', decline: 'Refuser', privacy: 'Confidentialité', error: 'Impossible d’enregistrer votre choix. Veuillez réessayer.',
  },
  it: {
    message: 'Vuoi partecipare al test del design Air? Il nostro cookie salva un ID casuale per 90 giorni per mostrarti lo stesso design e associarlo alla tua eventuale registrazione. Se rifiuti, mantieni Original e ricordiamo solo il tuo rifiuto per 90 giorni.',
    accept: 'Accetta', decline: 'Rifiuta', privacy: 'Privacy', error: 'Impossibile salvare la scelta. Riprova.',
  },
  pt: {
    message: 'Quer participar do teste de design Air? Nosso cookie guarda um ID aleatório por 90 dias para mostrar o mesmo design e vinculá-lo ao seu cadastro, caso crie uma conta. Se recusar, você mantém o Original e só lembramos da recusa por 90 dias.',
    accept: 'Aceitar', decline: 'Recusar', privacy: 'Privacidade', error: 'Não foi possível salvar sua escolha. Tente novamente.',
  },
  ja: {
    message: 'Air のデザインテストに参加しますか？同じデザインを表示し、新規登録時にそのデザインと登録を関連付けるため、当社の Cookie にランダムな ID を90日間保存します。拒否した場合は Original のままで、拒否したことだけを90日間記憶します。',
    accept: '同意する', decline: '拒否する', privacy: 'プライバシー', error: '選択を保存できませんでした。もう一度お試しください。',
  },
  ko: {
    message: 'Air 디자인 테스트에 참여하시겠어요? 같은 디자인을 보여 드리고 가입 시 해당 디자인을 가입 정보와 연결하기 위해 당사 쿠키에 무작위 ID를 90일 동안 저장합니다. 거절하면 Original을 유지하고 거절 여부만 90일 동안 기억합니다.',
    accept: '동의', decline: '거절', privacy: '개인정보 처리방침', error: '선택을 저장하지 못했습니다. 다시 시도해 주세요.',
  },
  zh: {
    message: '是否参加 Air 设计测试？我们会在自有 Cookie 中保存一个随机 ID，为期 90 天，以便始终显示同一设计，并在你注册时将该设计与注册记录关联。如果拒绝，你将继续使用 Original，我们只会记住你的拒绝决定，为期 90 天。',
    accept: '同意', decline: '拒绝', privacy: '隐私政策', error: '无法保存你的选择，请重试。',
  },
};
