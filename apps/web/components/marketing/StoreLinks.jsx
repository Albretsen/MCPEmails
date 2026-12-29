'use client';

import { createContext, useContext } from 'react';
import { APP_STORE_URL, GOOGLE_PLAY_URL, storeLabels } from '@/lib/store-links.mjs';

/**
 * Marketing and dashboard routes check country and deployment on the server.
 * The dashboard also suppresses suggestions in task views.
 */
const StoresContext = createContext(true);

export function StoresProvider({ value, children }) {
  return <StoresContext.Provider value={value}>{children}</StoresContext.Provider>;
}

export function useStoresReach() {
  return useContext(StoresContext);
}

/** The App Store and Google Play links, or nothing where neither store has the app. */
export function StoreLinks({ locale }) {
  if (!useStoresReach()) return null;
  return (
    <>
      <a href={APP_STORE_URL}>{storeLabels[locale][0]}</a>
      <a href={GOOGLE_PLAY_URL}>{storeLabels[locale][1]}</a>
    </>
  );
}
