import { LANG_PARAM, readingLangFromParam } from './reading-lang.mjs';
import enAuth from '../../messages/en/auth.json';

type AuthScreen = 'signup' | 'login' | 'authorize';

type ScreenTexts = { title: string; metaTitle?: string; metaDescription: string };

type AuthCatalog = Record<AuthScreen, ScreenTexts>;

/** The heading of /authorize names the app that asks, so its tab has a text of its own. */
function tabTitle(texts: ScreenTexts, screen: AuthScreen): string | undefined {
  return screen === 'authorize' ? texts.metaTitle : texts.title;
}

/**
 * `<title>` and description for /signup, /login and /authorize in the language
 * the visitor was reading.
 *
 * The pages sit outside app/[locale], so their metadata used to be a fixed
 * English string: a visitor who pressed "Konto erstellen" on /de/pricing got a
 * German form under a tab that said "Create your account". The marketing links
 * carry the language as `?lang=` (src/i18n/reading-lang.mjs), the same
 * parameter the form reads, so the server render can pick the title from the
 * same `auth` catalog the form renders from. Without the parameter the title is
 * in `requestLang`, the browser's own language, like the form's first paint. A
 * stored choice is only known in the browser: useDocumentTitle handles it.
 */
export async function authPageMetadata(
  searchParams: Record<string, string | string[] | undefined> | undefined,
  screen: AuthScreen,
  requestLang: string | null = null,
): Promise<{ title: string; description: string }> {
  const raw = searchParams?.[LANG_PARAM];
  const lang = readingLangFromParam(typeof raw === 'string' ? raw : null) ?? readingLangFromParam(requestLang);
  let catalog: AuthCatalog = enAuth as unknown as AuthCatalog;
  if (lang && lang !== 'en') {
    try {
      const mod = await import(`../../messages/${lang}/auth.json`);
      catalog = (mod.default ?? mod) as AuthCatalog;
    } catch {
      // A catalog that fails to load leaves the English title, never an error page.
    }
  }
  const english = (enAuth as unknown as AuthCatalog)[screen];
  const entry = catalog[screen] ?? english;
  return {
    title: tabTitle(entry, screen) ?? (tabTitle(english, screen) as string),
    description: entry.metaDescription ?? english.metaDescription,
  };
}
