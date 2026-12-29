import type { Locale } from '@/i18n/routing';

// Use the notification people see with previews off (apps/mobile/src/i18n/notices.ts).
export const phoneAlert = {
  en: ['Example phone notification', 'A request is waiting for your decision.'],
  nb: ['Eksempel på mobilvarsel', 'En forespørsel venter på deg.'],
  es: ['Ejemplo de notificación en el móvil', 'Una solicitud espera tu decisión.'],
  fr: ['Exemple de notification sur mobile', 'Une demande attend votre décision.'],
  zh: ['手机通知示例', '有一个请求在等你决定。'],
  de: ['Beispiel einer Handybenachrichtigung', 'Eine Anfrage wartet auf deine Entscheidung.'],
  pt: ['Exemplo de notificação no celular', 'Há uma solicitação aguardando sua decisão.'],
  ja: ['スマホの通知例', '承認を待っている依頼があります。'],
  it: ['Esempio di notifica sul telefono', 'Una richiesta attende la tua decisione.'],
  ko: ['휴대전화 알림 예시', '결정을 기다리는 요청이 있습니다.'],
} satisfies Record<Locale, [string, string]>;
