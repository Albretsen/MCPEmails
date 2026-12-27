/** The three footer strings, in the newsletter's own language. */

export interface FooterWords {
  unsubscribe: string;
  view: string;
  /** `{name}` is the business. */
  reason: string;
}

const WORDS: Record<string, FooterWords> = {
  en: { unsubscribe: "Unsubscribe", view: "View in browser", reason: "You get this email because you signed up for news from {name}." },
  nb: { unsubscribe: "Meld deg av", view: "Vis i nettleseren", reason: "Du får denne e-posten fordi du har meldt deg på nyheter fra {name}." },
  da: { unsubscribe: "Afmeld", view: "Vis i browseren", reason: "Du får denne e-mail, fordi du har tilmeldt dig nyheder fra {name}." },
  sv: { unsubscribe: "Avsluta prenumerationen", view: "Visa i webbläsaren", reason: "Du får det här mejlet eftersom du har anmält dig till nyheter från {name}." },
  fi: { unsubscribe: "Peruuta tilaus", view: "Näytä selaimessa", reason: "Saat tämän viestin, koska olet tilannut uutiset lähettäjältä {name}." },
  nl: { unsubscribe: "Afmelden", view: "Bekijk in browser", reason: "Je ontvangt deze e-mail omdat je je hebt aangemeld voor nieuws van {name}." },
  de: { unsubscribe: "Abmelden", view: "Im Browser ansehen", reason: "Sie erhalten diese E-Mail, weil Sie sich für Neuigkeiten von {name} angemeldet haben." },
  fr: { unsubscribe: "Se désabonner", view: "Voir dans le navigateur", reason: "Vous recevez cet e-mail parce que vous vous êtes inscrit aux actualités de {name}." },
  es: { unsubscribe: "Darse de baja", view: "Ver en el navegador", reason: "Recibes este correo porque te suscribiste a las noticias de {name}." },
  pt: { unsubscribe: "Cancelar subscrição", view: "Ver no navegador", reason: "Recebe este e-mail porque se inscreveu para receber novidades de {name}." },
  it: { unsubscribe: "Annulla iscrizione", view: "Visualizza nel browser", reason: "Ricevi questa email perché ti sei iscritto alle notizie di {name}." },
  pl: { unsubscribe: "Wypisz się", view: "Zobacz w przeglądarce", reason: "Otrzymujesz tę wiadomość, ponieważ zapisałeś się na wiadomości od {name}." },
  ja: { unsubscribe: "配信停止", view: "ブラウザで表示", reason: "このメールは、{name}からのお知らせにご登録いただいた方にお送りしています。" },
  ko: { unsubscribe: "수신 거부", view: "브라우저에서 보기", reason: "{name}의 소식 받기를 신청하셨기에 이 이메일을 보내 드립니다." },
  zh: { unsubscribe: "退订", view: "在浏览器中查看", reason: "您收到此邮件，是因为您订阅了{name}的消息。" },
  "zh-Hant": { unsubscribe: "取消訂閱", view: "在瀏覽器中檢視", reason: "您收到此電子郵件，是因為您訂閱了{name}的最新消息。" },
  ar: { unsubscribe: "إلغاء الاشتراك", view: "عرض في المتصفح", reason: "تصلك هذه الرسالة لأنك اشتركت في أخبار {name}." },
  he: { unsubscribe: "הסרה מרשימת התפוצה", view: "צפייה בדפדפן", reason: "קיבלת את ההודעה הזו כי נרשמת לקבלת חדשות מאת {name}." },
};

export function footerWords(language: string): FooterWords {
  const parts = language.toLowerCase().split(/[-_]/);
  let base = parts[0];
  if (base === "no" || base === "nn") base = "nb";
  if (base === "zh" && parts.slice(1).some((p) => ["hant", "tw", "hk", "mo"].includes(p))) base = "zh-Hant";
  return WORDS[base] ?? WORDS.en;
}

export function isRightToLeft(language: string): boolean {
  return ["ar", "he", "fa", "ur"].includes(language.toLowerCase().split(/[-_]/)[0]);
}
