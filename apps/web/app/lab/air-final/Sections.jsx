'use client';

import {
  FeaturedReview, WhatIs, Features, DashboardPreview, HowItWorks,
  Examples, Quote, Reviews, Pricing, Faq, Footer,
} from '../../../components/marketing/Sections';
import { useDisplayCurrency } from '../../../components/marketing/useDisplayCurrency';
import { CLIENT_LOGOS, MCP_CLIENT_BRANDS } from '../../../components/dashboard/clientLogos';
import s from './lab.module.css';
import { Legal } from './Legal';

// Exercise the same sections that back homepage search results and structured
// data. The lab has no translations, so language links go to each home page.
export default function Sections({ stripePrices, eurEnabled, businessSeat }) {
  const currency = useDisplayCurrency(eurEnabled);
  return <div className={s.home} data-screen-label="Marketing / Home">
    <FeaturedReview />
    <section className="trusted">
      <div className="container">
        <span className="trusted-label">Works with your favorite MCP clients</span>
        <div className={s.clients}>
          {MCP_CLIENT_BRANDS.map(({ name, logo, color }) => (
            <span key={logo} className="marquee-item">
              <span className="marquee-logo" style={{ background: color }}>
                <svg width="17" height="17" aria-hidden viewBox={CLIENT_LOGOS[logo].viewBox} fill="white">
                  <path d={CLIENT_LOGOS[logo].d} fillRule={CLIENT_LOGOS[logo].fillRule}/>
                </svg>
              </span>{name}
            </span>
          ))}
        </div>
      </div>
    </section>
    <WhatIs />
    <Features />
    <DashboardPreview />
    <HowItWorks />
    <Examples />
    <Quote />
    <Reviews />
    <Pricing onGetStarted={() => {}} stripePrices={stripePrices} currency={currency} businessSeat={businessSeat} />
    <Faq currency={currency} />
    <Footer locales={[]} />
    <Legal />
  </div>;
}
