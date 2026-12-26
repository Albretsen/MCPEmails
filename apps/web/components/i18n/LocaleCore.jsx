'use client';

import { createContext, useContext, useEffect, useState, useMemo, useCallback, useRef, use } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { routing } from '@/i18n/routing';
import { LANG_PARAM, readingLangFromParam } from '@/i18n/reading-lang.mjs';
import { localeFromLanguageTags } from '@/i18n/language-tags.mjs';
import { withEnglishFallback } from '@/i18n/locale-policy.mjs';

/**
 * The machinery behind AppLocaleProvider (dashboard, all four namespaces) and
 * AuthLocaleProvider (sign-up, login, consent: auth + common only). See
 * AppLocaleProvider.jsx for how the language is chosen.
 *
 * WHY THE CATALOGS ARE LOADED ON DEMAND. Importing every language statically
 * put all six catalogs (~477 KB raw, ~146 KB gzipped) into the first-load JS of
 * /signup, /login, /authorize and the dashboard, while a visitor only ever
 * reads one. English is still imported statically by the two wrappers (it is
 * the server render and the hydration render, and the fallback); every other
 * language is one `import()` per namespace, fetched when it is needed.
 *
 * NO KEY PATHS, NO MISMATCH. A language is never shown before its catalog has
 * arrived: until then the screen stays on what it showed before (English, or
 * the previous language). The language the context reports (`locale`, what the
 * Settings picker marks) moves at once; the messages follow when loaded. A
 * reading language (`initialLocale`, `?lang=`) is rendered from the server
 * render on: the render waits for its catalog with React's `use()`, on the
 * server and during hydration alike, so both produce the same markup.
 *
 * THE FIRST PAINT. Without a reading language the server used to send English
 * and the browser swapped it afterwards, so someone with a Chinese browser saw
 * the English form first. A layout can now pass `guessLocale`, the language of
 * the request's Accept-Language header, and it is rendered the same way. It is
 * only a guess: it is never stored, and a stored choice still wins as soon as
 * the page is running.
 */

/** Every non-English catalog, one chunk per file. Literal paths, so the bundler splits exactly these. */
const LOADERS = {
  nb: {
    dashboard: () => import('../../messages/nb/dashboard.json'),
    dashboardChrome: () => import('../../messages/nb/dashboardChrome.json'),
    auth: () => import('../../messages/nb/auth.json'),
    common: () => import('../../messages/nb/common.json'),
    onboarding: () => import('../../messages/nb/onboarding.json'),
    convert: () => import('../../messages/nb/convert.json'),
  },
  es: {
    dashboard: () => import('../../messages/es/dashboard.json'),
    dashboardChrome: () => import('../../messages/es/dashboardChrome.json'),
    auth: () => import('../../messages/es/auth.json'),
    common: () => import('../../messages/es/common.json'),
    onboarding: () => import('../../messages/es/onboarding.json'),
    convert: () => import('../../messages/es/convert.json'),
  },
  fr: {
    dashboard: () => import('../../messages/fr/dashboard.json'),
    dashboardChrome: () => import('../../messages/fr/dashboardChrome.json'),
    auth: () => import('../../messages/fr/auth.json'),
    common: () => import('../../messages/fr/common.json'),
    onboarding: () => import('../../messages/fr/onboarding.json'),
    convert: () => import('../../messages/fr/convert.json'),
  },
  zh: {
    dashboard: () => import('../../messages/zh/dashboard.json'),
    dashboardChrome: () => import('../../messages/zh/dashboardChrome.json'),
    auth: () => import('../../messages/zh/auth.json'),
    common: () => import('../../messages/zh/common.json'),
    onboarding: () => import('../../messages/zh/onboarding.json'),
    convert: () => import('../../messages/zh/convert.json'),
  },
  de: {
    dashboard: () => import('../../messages/de/dashboard.json'),
    dashboardChrome: () => import('../../messages/de/dashboardChrome.json'),
    auth: () => import('../../messages/de/auth.json'),
    common: () => import('../../messages/de/common.json'),
    onboarding: () => import('../../messages/de/onboarding.json'),
    convert: () => import('../../messages/de/convert.json'),
  },
  pt: {
    dashboard: () => import('../../messages/pt/dashboard.json'),
    dashboardChrome: () => import('../../messages/pt/dashboardChrome.json'),
    auth: () => import('../../messages/pt/auth.json'),
    common: () => import('../../messages/pt/common.json'),
    onboarding: () => import('../../messages/pt/onboarding.json'),
    convert: () => import('../../messages/pt/convert.json'),
  },
  ja: {
    dashboard: () => import('../../messages/ja/dashboard.json'),
    dashboardChrome: () => import('../../messages/ja/dashboardChrome.json'),
    auth: () => import('../../messages/ja/auth.json'),
    common: () => import('../../messages/ja/common.json'),
    onboarding: () => import('../../messages/ja/onboarding.json'),
    convert: () => import('../../messages/ja/convert.json'),
  },
  it: {
    dashboard: () => import('../../messages/it/dashboard.json'),
    dashboardChrome: () => import('../../messages/it/dashboardChrome.json'),
    auth: () => import('../../messages/it/auth.json'),
    common: () => import('../../messages/it/common.json'),
    onboarding: () => import('../../messages/it/onboarding.json'),
    convert: () => import('../../messages/it/convert.json'),
  },
  ko: {
    dashboard: () => import('../../messages/ko/dashboard.json'),
    dashboardChrome: () => import('../../messages/ko/dashboardChrome.json'),
    auth: () => import('../../messages/ko/auth.json'),
    common: () => import('../../messages/ko/common.json'),
    onboarding: () => import('../../messages/ko/onboarding.json'),
    convert: () => import('../../messages/ko/convert.json'),
  },
};

/** `${locale}/${namespace}` -> the loaded catalog file. */
const LOADED = new Map();
/** `${locale}/${namespace}` -> the in-flight load. */
const LOADING = new Map();
/** `${locale}|${namespaces}` -> the effective messages, so their identity is stable. */
const EFFECTIVE = new Map();
/** `${locale}|${namespaces}` -> a promise of the effective messages (null on failure), for `use()`. */
const PROMISES = new Map();

function loadNamespace(locale, ns) {
  const key = `${locale}/${ns}`;
  if (LOADED.has(key)) return Promise.resolve(LOADED.get(key));
  if (!LOADING.has(key)) {
    const promise = LOADERS[locale][ns]().then(
      (mod) => {
        const json = mod && mod.default !== undefined ? mod.default : mod;
        LOADED.set(key, json);
        LOADING.delete(key);
        return json;
      },
      (err) => {
        LOADING.delete(key); // A later request may try again.
        throw err;
      },
    );
    LOADING.set(key, promise);
  }
  return LOADING.get(key);
}

/**
 * What `locale` renders for these namespaces, or null while a file is still
 * missing. A frozen locale (zh) is laid over English (src/i18n/locale-policy.mjs).
 */
function readyMessages(locale, namespaces, english) {
  if (locale === routing.defaultLocale) return english;
  const id = `${locale}|${namespaces.join(',')}`;
  if (EFFECTIVE.has(id)) return EFFECTIVE.get(id);
  if (!namespaces.every((ns) => LOADED.has(`${locale}/${ns}`))) return null;
  const raw = Object.fromEntries(namespaces.map((ns) => [ns, LOADED.get(`${locale}/${ns}`)]));
  const effective = withEnglishFallback(locale, raw, english);
  EFFECTIVE.set(id, effective);
  return effective;
}

/**
 * Marks a promise as finished in the two fields React's `use()` reads, so that
 * reading it does not cost a render that waits.
 */
function finished(promise, value) {
  promise.status = 'fulfilled';
  promise.value = value;
}

/** Resolves to the effective messages once loaded, or null if a file failed to load. Never rejects. */
function messagesPromise(locale, namespaces, english) {
  const id = `${locale}|${namespaces.join(',')}`;
  if (!PROMISES.has(id)) {
    const ready = readyMessages(locale, namespaces, english);
    const promise = ready ? Promise.resolve(ready) : Promise.all(namespaces.map((ns) => loadNamespace(locale, ns))).then(
      () => readyMessages(locale, namespaces, english),
      () => {
        PROMISES.delete(id);
        return null;
      },
    );
    if (ready) finished(promise, ready);
    // First in line, so it is marked before anyone waiting on it renders.
    else promise.then((messages) => finished(promise, messages));
    PROMISES.set(id, promise);
  }
  return PROMISES.get(id);
}

function isSupported(value) {
  return typeof value === 'string' && routing.locales.includes(value);
}

function detectBrowserLocale() {
  if (typeof navigator === 'undefined') return routing.defaultLocale;
  const langs =
    navigator.languages && navigator.languages.length
      ? navigator.languages
      : [navigator.language];
  return localeFromLanguageTags(langs) ?? routing.defaultLocale;
}

const STORAGE_KEY = 'mcpe-locale';

function readStored() {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (isSupported(v)) return v;
  } catch {
    /* localStorage unavailable */
  }
  return null;
}

/**
 * The app-realm language the provider settles on (stored choice, else browser
 * language), read directly rather than from context. For code that runs in a
 * child's mount effect, which fires before the provider's own effect has moved
 * `locale` off the default: the dashboard's ?upgrade= checkout is one. Server:
 * the default locale.
 */
export function preferredAppLocale() {
  if (typeof window === 'undefined') return routing.defaultLocale;
  return readStored() ?? detectBrowserLocale();
}

/**
 * Starts fetching the visitor's preferred language as soon as a wrapper module
 * runs in the browser, so it is usually there by the time the provider's
 * effect asks for it. Server: no-op.
 */
export function prefetchPreferredLocale(namespaces, english) {
  if (typeof window === 'undefined') return;
  const preferred = readStored() ?? detectBrowserLocale();
  if (preferred !== routing.defaultLocale) messagesPromise(preferred, namespaces, english);
}

const AppLocaleContext = createContext({
  locale: routing.defaultLocale,
  setLocale: () => {},
});

/** Read or change the app-realm language (persisted to localStorage). */
export function useAppLocale() {
  return useContext(AppLocaleContext);
}

export function LocaleRoot({ children, initialLocale = null, guessLocale = null, readLangParam = false, namespaces, english }) {
  // A layout's choice, fixed for its life, so this is never a conditional hook.
  return readLangParam
    ? <LangParamLocaleProvider guessLocale={guessLocale} namespaces={namespaces} english={english}>{children}</LangParamLocaleProvider>
    : <LocaleProvider initialLocale={initialLocale} guessLocale={guessLocale} namespaces={namespaces} english={english}>{children}</LocaleProvider>;
}

/**
 * Reads `?lang=` (src/i18n/reading-lang.mjs) during render, so the server
 * render of the page (both are dynamic) already has it. Only the /signup and
 * /login layouts use it, the two pages marketing links point at: a `lang` left
 * on any other app URL must not be able to override a choice made in Settings.
 */
function LangParamLocaleProvider({ children, guessLocale, namespaces, english }) {
  const params = useSearchParams();
  const fromUrl = readingLangFromParam(params?.get(LANG_PARAM) ?? null);
  return <LocaleProvider initialLocale={fromUrl} guessLocale={guessLocale} namespaces={namespaces} english={english}>{children}</LocaleProvider>;
}

function LocaleProvider({ children, initialLocale, guessLocale, namespaces, english }) {
  const fromPage = isSupported(initialLocale) ? initialLocale : null;
  const first = fromPage ?? (isSupported(guessLocale) ? guessLocale : routing.defaultLocale);
  // `locale` is the language asked for (what the picker marks); `shown` is the
  // one on screen, which only moves once its catalog is loaded. Both begin at
  // what the server rendered, so the first paint matches it: the page's
  // language when it named one, else the layout's guess, else the default
  // locale. The real preference (stored choice, else browser language) is
  // resolved after.
  const [locale, setLocaleState] = useState(first);
  const [shown, setShown] = useState(first);
  const latest = useRef(null);

  // English is in the bundle. Any other language is read with use(), which
  // waits only when the server named the language and its catalog is not in
  // memory yet (the first render, on the server or hydrating). It is read that
  // way in every render, not only while loading: React reports a component that
  // waited in one render and did not ask again in the next.
  let messages = shown === routing.defaultLocale ? english : use(messagesPromise(shown, namespaces, english));
  // A catalog that failed to load: English rather than key paths.
  const shownLocale = messages ? shown : routing.defaultLocale;
  if (!messages) messages = english;

  const request = useCallback((next) => {
    latest.current = next;
    setLocaleState(next);
    if (readyMessages(next, namespaces, english)) {
      setShown(next);
      return;
    }
    messagesPromise(next, namespaces, english).then((loaded) => {
      // A later selection wins over a slower, earlier one.
      if (loaded && latest.current === next) setShown(next);
    });
  }, [namespaces, english]);

  useEffect(() => {
    if (fromPage) {
      try {
        localStorage.setItem(STORAGE_KEY, fromPage);
      } catch {
        /* localStorage unavailable */
      }
      return;
    }
    // Resolves the real locale after the first paint, which had to match what
    // the server rendered.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    request(readStored() ?? detectBrowserLocale());
  }, [fromPage, request]);

  useEffect(() => {
    try {
      document.documentElement.lang = shownLocale;
    } catch {
      /* no-op */
    }
  }, [shownLocale]);

  const setLocale = useCallback((next) => {
    if (!isSupported(next)) return;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* no-op */
    }
    request(next);
  }, [request]);

  const ctx = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);

  return (
    <AppLocaleContext.Provider value={ctx}>
      <NextIntlClientProvider locale={shownLocale} messages={messages}>
        {children}
      </NextIntlClientProvider>
    </AppLocaleContext.Provider>
  );
}
