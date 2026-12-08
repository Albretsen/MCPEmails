'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Btn } from '../Primitives';
import { REVIEW_DISMISSED_KEY, REVIEW_OPENED_KEY, REVIEW_URL, showReviewCard } from '@/lib/notices/review-card.mjs';
import { TILE_DISMISSED_KEY } from './InvitePanel';

/**
 * The Trustpilot ask on the Overview. Rules: src/lib/notices/review-card.mjs.
 *
 * `blockers` is one truthy value per other thing on screen. `referralTile` says
 * the referral tile could show here; whether it was dismissed lives in this
 * browser, so it is read after mount, once: dismissing the tile does not bring
 * this card up in its place during the same visit.
 */
export function ReviewCard({ due = false, blockers = [], referralTile = false, onDismiss }) {
  const t = useTranslations('dashboard');
  const [tileGone, setTileGone] = useState(null);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    let value = false;
    try { value = window.localStorage.getItem(TILE_DISMISSED_KEY) === '1'; } catch { /* storage blocked: the tile shows, so this does not */ }
    // Browser storage is only readable after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTileGone(value);
  }, []);

  if (closed || tileGone === null) return null;
  if (!showReviewCard({ due, blockers: [...blockers, referralTile && !tileGone] })) return null;

  const close = (key) => {
    setClosed(true);
    onDismiss?.([key]);
  };

  return (
    <div className="card" style={{ marginBottom: 14 }} data-review-card="">
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12, padding: '14px 20px' }}>
        <div style={{ flex: '1 1 280px', minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--fg-1)' }}>{t('reviewCard.title')}</div>
          <div style={{ fontSize: 12.5, color: 'var(--fg-3)', marginTop: 2 }}>{t('reviewCard.body')}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <a
            className="btn btn-secondary btn-sm"
            href={REVIEW_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => close(REVIEW_OPENED_KEY)}
            data-review-card-open=""
          >
            {t('reviewCard.cta')}
          </a>
          <Btn variant="ghost" size="sm" onClick={() => close(REVIEW_DISMISSED_KEY)}>{t('reviewCard.dismiss')}</Btn>
        </div>
      </div>
    </div>
  );
}
