'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { localizedHref } from '@/i18n/language-switcher.mjs';
import { languageTag } from '@/i18n/locale-policy.mjs';

/** Holds the locale whose bar was closed. */
const CLOSED_KEY = 'mcpe-language-bar';

/** How long a page may take to declare its languages after a client navigation. */
const LOOK_MS = 5000;

const wasClosed = (locale) => {
  try { return window.localStorage.getItem(CLOSED_KEY) === locale; } catch { return false; }
};

/**
 * One line on an English page: "this page exists in your language". The layout
 * renders it only for a visitor whose browser asks for that language
 * (src/i18n/suggested-language.mjs) and passes the copy in that language.
 *
 * Whether THIS page has the translation is read from its own hreflang links,
 * which every page builds from the list its routes are generated from, so the
 * bar can not point at a 404. A link that belongs to the previous page, seen
 * for a moment after a client navigation, does not match the path.
 *
 * Fixed to the bottom of the window and shown after mount, like ReferralBanner:
 * it moves nothing on the page.
 */
export default function LanguageBar({ locale, text, action, close }) {
  const pathname = usePathname();
  const [offer, setOffer] = useState(null);

  useEffect(() => {
    if (wasClosed(locale)) return undefined;
    const target = localizedHref(locale, pathname);
    const look = () => {
      const links = document.querySelectorAll(`link[rel="alternate"][hreflang="${languageTag(locale)}"]`);
      const found = [...links].some((link) => new URL(link.href, window.location.href).pathname === target);
      if (found) setOffer(target);
      return found;
    };
    if (look()) return undefined;
    const observer = new window.MutationObserver(() => { if (look()) observer.disconnect(); });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    const timer = setTimeout(() => observer.disconnect(), LOOK_MS);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [locale, pathname]);

  if (offer === null || offer !== localizedHref(locale, pathname)) return null;

  const dismiss = () => {
    try { window.localStorage.setItem(CLOSED_KEY, locale); } catch { /* Closed for this page view. */ }
    setOffer(null);
  };

  return (
    <aside className="language-bar" lang={languageTag(locale)} aria-label={text}>
      <p>{text}</p>
      <a href={offer}>{action}</a>
      <button type="button" onClick={dismiss} aria-label={close}>
        <span aria-hidden="true">×</span>
      </button>
    </aside>
  );
}
