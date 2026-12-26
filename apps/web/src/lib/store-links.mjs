// The free companion app's store pages, linked from the site footer.
export const APP_STORE_URL = 'https://apps.apple.com/app/id6849039821';
export const GOOGLE_PLAY_URL = 'https://play.google.com/store/apps/details?id=com.mcpemails.mobile';

/**
 * Whether the stores can give a visitor in `country` the app. In mainland China
 * neither can: Google Play does not load, and Apple's lookup of our app returned
 * nothing for the Chinese store on 2026-12-26 (Hong Kong, Taiwan and Singapore
 * had it). `country` is two letters from countryFromHeaders, or null.
 */
export const storesReach = (country) => country !== 'CN';

/** Link labels per locale: [App Store, Google Play]. */
export const storeLabels = {
  en: ["Download on the App Store", "Get it on Google Play"],
  nb: ["Last ned fra App Store", "Tilgjengelig på Google Play"],
  es: ["Descárgala en el App Store", "Disponible en Google Play"],
  fr: ["Télécharger dans l'App Store", "Disponible sur Google Play"],
  zh: ["在 App Store 下载", "在 Google Play 下载"],
  de: ["Laden im App Store", "Jetzt bei Google Play"],
  pt: ["Baixar na App Store", "Disponível no Google Play"],
  ja: ["App Storeからダウンロード", "Google Playで入手"],
  it: ["Scarica su App Store", "Disponibile su Google Play"],
  ko: ["App Store에서 다운로드", "Google Play에서 다운로드"],
};
