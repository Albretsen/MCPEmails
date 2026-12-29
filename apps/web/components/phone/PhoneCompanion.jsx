'use client';

import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { APP_STORE_URL, GOOGLE_PLAY_URL, storeLabels } from '@/lib/store-links.mjs';
import { useStoresReach } from '../marketing/StoreLinks';
import { Icon } from '../Primitives';
import { phoneCopy } from './phone-copy.mjs';
import styles from './PhoneCompanion.module.css';

// Static QR codes encode only the matching store URLs (byte mode, error correction M).
const stores = [
  { id: 'ios', url: APP_STORE_URL, code: '/phone/app-store.svg' },
  { id: 'android', url: GOOGLE_PLAY_URL, code: '/phone/google-play.svg' },
];
const subscribe = () => () => {};
function platform() {
  const { userAgent, maxTouchPoints } = navigator;
  if (/iPhone|iPod|iPad/i.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(userAgent)) return 'android';
  return 'desktop';
}

function StoreOptions({ locale, copy }) {
  const device = useSyncExternalStore(subscribe, platform, () => null);
  const [codes, showCodes] = useState(false);
  const labels = storeLabels[locale] ?? storeLabels.en;
  return <div className={styles.stores}>
    {stores.map(({ id, url, code }, index) => {
      if (device && device !== 'desktop' && id !== device) return null;
      return <a key={id} href={url} target="_blank" rel="noopener noreferrer">
        {labels[index]}
        {codes && <img width="144" height="144" src={code} alt="" />}
      </a>;
    })}
    {device === 'desktop' &&
      <button type="button" className={styles.codes} aria-expanded={codes} onClick={() => showCodes(!codes)}>{copy.codes}</button>}
  </div>;
}

// Dismissal covers both tips. Simply seeing one leaves the other eligible.
// The permanent help and settings controls never read this preference.
function Suggestion({ placement, locale, userId }) {
  const seen = `mcpemails.phone-tip.${placement}.${userId}`;
  const dismissed = `mcpemails.phone-tip.dismissed.${userId}`;
  const element = useRef(null);
  const claimed = useRef(false);
  const [visible, show] = useState(() => {
    try {
      return !window.localStorage.getItem(dismissed) && !window.localStorage.getItem(seen);
    } catch { return false; }
  });

  useEffect(() => {
    if (!visible) return;
    let inView = !window.IntersectionObserver;
    function claim() {
      if (claimed.current || !inView || document.hidden) return;
      try {
        // Another tab may have shown a tip while this one was below the fold.
        if (window.localStorage.getItem(dismissed) || window.localStorage.getItem(seen)) return show(false);
        window.localStorage.setItem(seen, 'seen');
        claimed.current = true;
      } catch { show(false); }
    }
    function changed(event) {
      if (event.key === dismissed || event.key === seen) show(false);
    }
    const observer = window.IntersectionObserver && new window.IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting && entry.intersectionRatio >= 0.5;
      claim();
    }, { threshold: 0.5 });
    observer?.observe(element.current);
    document.addEventListener('visibilitychange', claim);
    window.addEventListener('storage', changed);
    claim();
    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', claim);
      window.removeEventListener('storage', changed);
    };
  }, [dismissed, seen, visible]);

  function dismiss() {
    try { window.localStorage.setItem(dismissed, 'yes'); } catch { /* Storage may have been disabled. */ }
    show(false);
  }
  return visible && <Companion {...{ placement, locale, dismiss, element }} />;
}

function Companion({ placement, locale, dismiss, element }) {
  const copy = phoneCopy[locale] ?? phoneCopy.en;
  const [expanded, expand] = useState(placement === 'help');
  const id = useId();
  const tip = !!dismiss;
  const text = placement === 'automation' ? copy.runs :
    placement === 'home' ? copy.approvals : copy.setup;
  return <div ref={element} data-phone-companion={placement} className={tip ? styles.tip : styles.inline}>
    {placement !== 'help' && <div className={styles.row}>
      <button type="button" className={styles.trigger} aria-expanded={expanded} aria-controls={id}
        onClick={() => expand(!expanded)}>
        {tip && <Icon name={placement === 'review' ? 'bell' : 'activity'} size={16} />}
        {copy[placement]}<Icon name="chevron" size={14} />
      </button>
      {tip && <button type="button" className={styles.dismiss} aria-label={copy.dismiss}
        onClick={dismiss}><Icon name="x" /></button>}
    </div>}
    <div id={id} hidden={!expanded}>
      {expanded && <div className={styles.body}>
        {placement !== 'help' && <span>{text}</span>}
        <StoreOptions locale={locale} copy={copy} />
      </div>}
    </div>
  </div>;
}

export function PhoneCompanion({ placement, locale = 'en', userId = null }) {
  const available = useStoresReach();
  const client = useSyncExternalStore(subscribe, () => true, () => false);
  if (!available) return null;
  if (placement === 'review' || placement === 'automation') {
    if (!client || !userId) return null;
    return <Suggestion key={placement + userId} {...{ placement, locale, userId }} />;
  }
  return <Companion key={placement} {...{ placement, locale }} />;
}
