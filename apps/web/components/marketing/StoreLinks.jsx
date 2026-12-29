'use client';

import { createContext, useContext, useId, useState, useSyncExternalStore } from 'react';
import { APP_STORE_URL, GOOGLE_PLAY_URL, phonePlatform, storeCode, storeLabels } from '@/lib/store-links.mjs';
import { phoneCopy } from '../phone/phone-copy.mjs';
import styles from '../phone/PhoneCompanion.module.css';

// Marketing and dashboard routes check country and deployment on the server.
// The dashboard also suppresses suggestions in task views.
const StoresContext = createContext(true);

export function StoresProvider({ value, children }) {
  return <StoresContext.Provider value={value}>{children}</StoresContext.Provider>;
}

export function useStoresReach() {
  return useContext(StoresContext);
}

const subscribe = () => () => {};
const platform = () => phonePlatform(navigator.userAgent, navigator.maxTouchPoints);

/** An already-open disclosure can provide the single action that reveals the QR. */
export function StoreOptions({ locale = 'en', expanded = false, footer = false }) {
  const available = useStoresReach();
  const device = useSyncExternalStore(subscribe, platform, () => null);
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!available) return null;
  const labels = storeLabels[locale] ?? storeLabels.en;
  const copy = phoneCopy[locale] ?? phoneCopy.en;
  const apple = <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer">{labels[0]}</a>;
  const play = <a href={GOOGLE_PLAY_URL} target="_blank" rel="noopener noreferrer">{labels[1]}</a>;
  // The server does not know the reader's device. Keep the manual links
  // usable even if the page never hydrates, without preloading either QR.
  if (!device) return <details><summary>{copy.getApp}</summary>{apple}{play}</details>;
  if (device === 'ios' || device === 'android') {
    const link = device === 'ios' ? apple : play;
    return footer ? link : <div className={styles.stores}>{link}</div>;
  }
  const visible = expanded || open;
  return <div className={footer ? styles.footerStore : styles.storeOptions}>
    {!expanded && <button type="button" className={styles.getApp} aria-expanded={open}
      aria-controls={id} onClick={() => setOpen(!open)}>{copy.getApp}</button>}
    <div id={id} hidden={!visible}>
      {visible && <div className={styles.code}>
        <img src={storeCode()} width="148" height="148" alt="" />
        <span>{copy.scan}</span>
      </div>}
      <div className={styles.stores}>{apple}{play}</div>
    </div>
  </div>;
}

export function StoreLinks({ locale }) {
  return <StoreOptions locale={locale} footer />;
}
