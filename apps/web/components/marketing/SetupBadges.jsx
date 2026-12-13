import { FREE_ACTION_ALLOWANCE } from '@/lib/stripe/plans';
import { MIcon } from '../MarketingPrimitives';

// Shared plan and privacy copy stays current across provider and client guides.
// Pages about unsupported providers only show their own compatibility notes.
export default function SetupBadges({ t, detail, extra, connectable = true }) {
  const labels = connectable
    ? [t('badges.free', { count: FREE_ACTION_ALLOWANCE }), detail, extra, t('badges.live')]
    : [detail, extra];
  if (!labels.some(Boolean)) return null;

  return (
    <div className="hero-meta">
      {labels.filter(Boolean).map((label) => (
        <span className="item" key={label}>
          <MIcon name="check" size={14} color="var(--mint-600)" /> {label}
        </span>
      ))}
    </div>
  );
}
