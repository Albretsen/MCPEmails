'use client';

import { useLayoutEffect } from 'react';

/** The suffix the root layout's title template adds (app/layout.js). */
const SUFFIX = ' · MCPEmails';

/** The screen that named the tab last. Only that one keeps the title, so two never take turns. */
let owner = null;

/**
 * Keeps the browser tab's title in the language the screen shows.
 *
 * /signup, /login, /authorize and the 404 page render outside app/[locale], so
 * their server-side title only knows the language of the link (`?lang=`), of the
 * address or of the browser (see src/i18n/auth-page-metadata.ts), and the
 * dashboard's is always English. A visitor whose language comes from the stored
 * choice instead would keep another language's tab title above a translated page.
 *
 * Writing the title once is not enough. Next streams its own <title>, and React
 * takes that element over a moment AFTER the screen is up, which puts the
 * server's text back. So the title is written again whenever something else
 * changes it, for as long as the screen is there. When the screen goes, the tab
 * gets the page's own title back: after a move to another page, that page's.
 */
export function useDocumentTitle(title) {
  useLayoutEffect(() => {
    if (!title) return undefined;
    const me = {};
    owner = me;
    let given = document.title;
    document.title = `${title}${SUFFIX}`;
    // Read back, because the browser tidies white space. Comparing with anything
    // else could write the same title forever.
    const shown = document.title;

    const observer = new window.MutationObserver(() => {
      if (owner !== me || document.title === shown) return;
      given = document.title;
      document.title = shown;
    });
    observer.observe(document.head, { childList: true, characterData: true, subtree: true });

    return () => {
      observer.disconnect();
      if (owner !== me) return;
      owner = null;
      if (document.title === shown) document.title = given;
    };
  }, [title]);
}
