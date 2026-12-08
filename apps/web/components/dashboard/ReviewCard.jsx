'use client';

import { useTranslations } from 'next-intl';
import { Btn } from '../Primitives';
import { REVIEW_DISMISSED_KEY, REVIEW_OPENED_KEY, REVIEW_URL } from '@/lib/notices/review-card.mjs';

/** Trustpilot's star symbol, as Trustpilot draws it. Do not recolour or reshape it. */
function TrustpilotStar({ size = 28 }) {
  return (
    <svg width={size} height={(size * 31.317) / 33.523} viewBox="0 0 33.523 31.317" aria-hidden="true" focusable="false" data-trustpilot-star="" style={{ flexShrink: 0 }}>
      <path fill="#04DA8D" d="M33.523 11.969H20.722L16.768 0 12.8 11.97 0 11.957l10.367 7.404-3.966 11.956 10.367-7.392 10.355 7.392-3.954-11.956 10.354-7.392z" />
      <path fill="#126849" d="m24.058 22.069-.89-2.707-6.4 4.564 7.29-1.857z" />
    </svg>
  );
}

/**
 * The Trustpilot ask on the Overview. Rules: src/lib/notices/review-card.mjs.
 * The page decides whether this card has the slot; this draws it until the
 * person has answered with either button.
 */
export function ReviewCard({ dismissed = [], onDismiss }) {
  const t = useTranslations('dashboard');
  if (dismissed.includes(REVIEW_DISMISSED_KEY) || dismissed.includes(REVIEW_OPENED_KEY)) return null;

  return (
    <div className="card" style={{ marginBottom: 14 }} data-review-card="">
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12, padding: '14px 20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flex: '1 1 280px', minWidth: 0 }}>
          <TrustpilotStar />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--fg-1)' }}>{t('reviewCard.title')}</div>
            <div style={{ fontSize: 12.5, color: 'var(--fg-3)', marginTop: 2 }}>{t('reviewCard.body')}</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <a
            className="btn btn-secondary btn-sm"
            href={REVIEW_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onDismiss?.([REVIEW_OPENED_KEY])}
            data-review-card-open=""
          >
            {t('reviewCard.cta')}
          </a>
          <Btn variant="ghost" size="sm" onClick={() => onDismiss?.([REVIEW_DISMISSED_KEY])}>{t('reviewCard.dismiss')}</Btn>
        </div>
      </div>
    </div>
  );
}
