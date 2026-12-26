'use client';

import { createContext, useContext } from 'react';
import { APP_STORE_URL, GOOGLE_PLAY_URL, storeLabels } from '@/lib/store-links.mjs';

/**
 * Whether the visitor's country has our app in its stores, decided on the
 * server by app/[locale]/layout.tsx (storesReach in src/lib/store-links.mjs).
 * True outside that layout.
 */
const StoresContext = createContext(true);

export function StoresProvider({ value, children }) {
  return <StoresContext.Provider value={value}>{children}</StoresContext.Provider>;
}

/** The App Store and Google Play links, or nothing where neither store has the app. */
export function StoreLinks({ locale }) {
  if (!useContext(StoresContext)) return null;
  return (
    <>
      <a href={APP_STORE_URL}>{storeLabels[locale][0]}</a>
      <a href={GOOGLE_PLAY_URL}>{storeLabels[locale][1]}</a>
    </>
  );
}
