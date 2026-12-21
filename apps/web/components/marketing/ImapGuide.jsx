import imapGuide from '@/lib/connect/imap-guide.json';
import { PATH as LOOKUP_PATH } from '@/lib/tools/email-settings-lookup.mjs';
import { Link } from '@/i18n/navigation';
import { PLANS } from '@/lib/stripe/plans';

export function ImapLinks({ locale }) {
  const copy = imapGuide[locale];
  return (
    <nav className="imap-guide-links" aria-label={copy.nav}>
      <a href="#how">{copy.setup}</a>
      <a href="#imap-settings">{copy.settings}</a>
      <a href="#imap-plans">{copy.pricing}</a>
    </nav>
  );
}

export function ImapGuide({ locale }) {
  const copy = imapGuide[locale];
  return (
    <div className="container">
      <section id="imap-settings" className="imap-guide-block">
        <h2>{copy.settingsTitle}</h2>
        <p>{copy.settingsBody}</p>
        <Link href={LOOKUP_PATH}>{copy.lookup}</Link>
        <dl>{copy.rows.map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}</dl>
        <h3>{copy.exampleTitle}</h3>
        <p>{copy.example}</p>
      </section>
      <PlanComparison copy={copy} />
    </div>
  );
}

export function GuidePlans({ locale }) {
  const copy = imapGuide[locale];
  return copy ? <div className="container"><PlanComparison copy={copy} /></div> : null;
}

function PlanComparison({ copy }) {
  const plans = [PLANS.free, PLANS.personal, PLANS.solo];
  return (
    <section id="imap-plans" className="imap-guide-block">
      <h2>{copy.plansTitle}</h2>
      <p>{copy.plansBody}</p>
      <dl>{plans.map((plan) => (
        <div key={plan.id}>
          <dt>{plan.name} · ${plan.monthlyPriceCents / 100}{copy.month}</dt>
          <dd><strong>{plan.limits.maxInboxes} {plan.id === 'free' ? copy.inbox : copy.inboxes}</strong>. {copy[plan.id]}</dd>
        </div>
      ))}</dl>
      <Link href="/pricing">{copy.compare}</Link>
    </section>
  );
}
