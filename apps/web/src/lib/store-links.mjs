// The free companion app's store pages, shared by the site and dashboard.
export const APP_STORE_URL = 'https://apps.apple.com/app/id6849039821';
export const GOOGLE_PLAY_URL = 'https://play.google.com/store/apps/details?id=com.mcpemails.mobile';

/**
 * Check on the server. The companion works with hosted accounts only.
 * Neither store is available in mainland China: Google Play does not load, and Apple's lookup of our app returned
 * nothing for the Chinese store on 2026-12-26 (Hong Kong, Taiwan and Singapore
 * had it). `country` is two letters from countryFromHeaders, or null.
 */
export const storesReach = (country, env = process.env) => env.EU_SELF_HOSTED !== '1' && country !== 'CN';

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

/** A scanner may hide its OS. In that case always offer a manual choice. */
export function phonePlatform(agent = '', touchPoints = 0) {
  if (/iPhone|iPod|iPad/i.test(agent) || (/Macintosh/i.test(agent) && touchPoints > 1)) return 'ios';
  if (/Android/i.test(agent)) return 'android';
  return 'desktop';
}

// Both static images encode a fixed, public HTTPS /get-app URL. No session,
// destination or browser state is included in a QR code.
export function storeCode(appEnv = process.env.NEXT_PUBLIC_APP_ENV, appUrl = process.env.NEXT_PUBLIC_APP_URL) {
  const staging = appEnv === 'staging' || appUrl === 'https://staging.mcpemails.com';
  return staging ? '/phone/get-app-staging.svg' : '/phone/get-app.svg';
}
