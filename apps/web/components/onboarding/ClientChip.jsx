'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { chipClientLabel, chipClientOrder } from '@/lib/onboarding/clients.mjs';
import { ClientLogo } from './ClientLogo';
import { isKey } from '@/lib/keyboard.mjs';

/** A chip client's name for the reader; only "Other app" is translated. */
function useClientName() {
  const t = useTranslations('onboarding');
  const locale = useLocale();
  return (id) => (id === 'other' && t.has('chip.other') ? t('chip.other') : chipClientLabel(id, locale));
}

/**
 * The apps as buttons on the page, the first ones and then "More apps". The
 * setup step opens with it when it cannot guess the app (AddToAiStep).
 */
export function ClientList({ client, country = null, onChoose }) {
  const t = useTranslations('onboarding');
  const nameOf = useClientName();
  const { primary, more } = chipClientOrder({ locale: useLocale(), country });
  const [showMore, setShowMore] = useState(false);
  const options = (showMore ? [...primary, ...more] : primary).filter((id) => id !== client);
  return (
    <div className="onb-chips" role="group" aria-label={t('chip.label')}>
      {options.map((id) => (
        <button key={id} type="button" className="onb-chip-btn" data-client={id} onClick={() => onChoose(id)}>{nameOf(id)}</button>
      ))}
      {!showMore && <button type="button" className="onb-chip-btn" onClick={() => setShowMore(true)}>{t('chip.more')}</button>}
    </div>
  );
}

/**
 * The AI app in use: its logo, its name and a chevron (owner feedback F1).
 * Never a blocking screen: the chip sits at the foot of every step, the
 * popover (opening upwards) lists the common apps for this reader
 * (chipClientOrder) and "More apps" opens the rest. Choosing one calls
 * `onChange(id)`; the parent persists it (POST /api/onboarding {client_changed}).
 *
 * Props: client (chip id), country (where the workspace signed up, or null),
 * onChange(id).
 */
export function ClientChip({ client, country = null, onChange }) {
  const t = useTranslations('onboarding');
  const nameOf = useClientName();
  const { primary, more } = chipClientOrder({ locale: useLocale(), country });
  const [open, setOpen] = useState(false);
  const [showMore, setShowMore] = useState(more.includes(client));
  const rootRef = useRef(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (!isKey(event, 'Escape')) return;
      // Handled here, so the dialog around it stays open.
      event.preventDefault();
      setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function choose(id) {
    setOpen(false);
    if (id !== client) onChange?.(id);
  }

  const options = showMore ? [...primary, ...more] : primary;

  return (
    <div className="onb-chip" ref={rootRef}>
      <button
        type="button"
        className="onb-chip-change"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`${t('chip.using', { client: nameOf(client) })}. ${t('chip.change')}: ${t('chip.label')}`}
        onClick={() => setOpen((v) => !v)}
        data-testid="onb-chip"
      >
        <ClientLogo client={client} size={22} round />
        <span className="onb-chip-label">{nameOf(client)}</span>
        <svg className="onb-chip-chev" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M3 4.5l3 3 3-3" />
        </svg>
      </button>
      {open && (
        <div className="onb-chip-menu" role="menu" id={menuId} aria-label={t('chip.label')}>
          {options.map((id) => (
            <button
              key={id}
              type="button"
              role="menuitemradio"
              aria-checked={id === client}
              className={`onb-chip-option${id === client ? ' is-selected' : ''}`}
              data-client={id}
              onClick={() => choose(id)}
            >
              <ClientLogo client={id} size={20} />
              {nameOf(id)}
            </button>
          ))}
          {!showMore && (
            <button type="button" className="onb-chip-option onb-chip-more" onClick={() => setShowMore(true)}>
              {t('chip.more')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
