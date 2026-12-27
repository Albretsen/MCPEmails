// `next-intl/server` outside a request: the real message files, no request.
import { readFileSync } from 'node:fs';
import { createTranslator } from 'next-intl';

const files = new Map();
let requestLocale = 'en';

/** messages/<locale>/<namespace>.json, read once. */
export function messagesFor(locale, namespace) {
  const key = `${locale}/${namespace}`;
  if (!files.has(key)) {
    files.set(key, JSON.parse(readFileSync(new URL(`../../messages/${key}.json`, import.meta.url), 'utf8')));
  }
  return files.get(key);
}

export async function getTranslations(options) {
  const { locale = requestLocale, namespace } = typeof options === 'string' ? { namespace: options } : options;
  const [file] = namespace.split('.');
  return createTranslator({ locale, namespace, messages: { [file]: messagesFor(locale, file) } });
}

export function setRequestLocale(locale) {
  requestLocale = locale;
}

export async function getLocale() {
  return requestLocale;
}
