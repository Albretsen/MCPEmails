import { MIcon } from '../MarketingPrimitives';
import { titleJoin } from '@/i18n/title-join.mjs';

export default function AirPersonaHero({ hero, signup, prompt, plans, team }) {
  return (
    <section className="pricing-page-hero">
      <div className="container">
        <div>
          <div className="eye-label">{hero.eyebrow}</div>
          <h1 className="pricing-page-h1">{hero.titleLine1}{titleJoin(hero.titleLine1, hero.titleLine2)}<em>{hero.titleLine2}</em></h1>
          <p className="pricing-page-lead">{hero.lead}</p>
          <div className="hero-cta">
            <a className="btn btn-primary btn-lg" href={signup}>{hero.ctaPrimary}<MIcon name="arrow" /></a>
            <a href="#day">{hero.ctaSecondary}<MIcon name="chevron-down" size={15} /></a>
          </div>
        </div>
        <div className="persona-example">
          <blockquote>{prompt}</blockquote>
          {plans && (
            <div className="persona-shortcuts">
              {team && <a href="#team">{team.eyebrow}</a>}
              <a href="#plans">{plans.cta}<MIcon name="chevron-down" size={14} /></a>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
