'use client';

import { usePageTheme } from '../usePageTheme';
import { useTweaks, TweakSection, TweakRadio, TweakToggle, TweaksPanel } from '../tweaks-panel';
import {
  Nav, Hero, Trusted, WhatIs, Features, FeaturedReview, DashboardPreview, HowItWorks, Examples, Quote, Reviews,
  Pricing, Faq, Footer
} from './Sections';
import { ReferralBanner } from './ReferralBanner';
import { useDisplayMoney } from './useDisplayCurrency';

const TWEAK_DEFAULTS = {
  heroVariant: 'pipe',
  dark: false,
};

/**
 * @param {{
 *   meeting?: import('react').ReactNode,
 *   stripePrices?: import('@/lib/stripe/getPrices').StripePricesMap,
 *   eurEnabled?: boolean,
 *   businessSeat?: import('@/lib/billing/business-seat-copy').BusinessSeatPageCopy | null,
 * }} props
 *
 * `businessSeat` is set only while Business is billed per person
 * (`business_seat_pricing` on); null renders the Business card as before.
 */
export default function HomeClient({ meeting, stripePrices, eurEnabled = false, businessSeat = null }) {
  const [t, setTweak] = useTweaks(TWEAK_DEFAULTS);
  // 'eur' only for an EU visitor while STRIPE_EUR_PRICES is on; see the hook.
  const { currency, money } = useDisplayMoney(eurEnabled, stripePrices);

  const [dark, chooseTheme] = usePageTheme();

  const onSignIn = () => {};
  const onGetStarted = () => {};

  return (
    <div data-screen-label="Marketing / Home">
      <Nav onSignIn={onSignIn} onGetStarted={onGetStarted} />
      <main>
        <Hero variant={t.heroVariant} onGetStarted={onGetStarted} />
        <FeaturedReview />
        <Trusted />
        {meeting}
        <WhatIs />
        <Features />
        <DashboardPreview />
        <HowItWorks />
        <Examples />
        <Quote />
        <Reviews />
        <Pricing onGetStarted={onGetStarted} stripePrices={stripePrices} currency={currency} money={money} businessSeat={businessSeat} />
        <Faq money={money} />
      </main>
      <Footer />
      <ReferralBanner />

      <TweaksPanel>
        <TweakSection label="Hero" />
        <TweakRadio
          label="Visual"
          value={t.heroVariant}
          options={[
            { value: 'pipe', label: 'Pipe diagram' },
            { value: 'endpoint', label: 'MCP endpoint' },
            { value: 'terminal', label: 'Live terminal' },
          ]}
          onChange={(v) => setTweak('heroVariant', v)}
        />
        <TweakSection label="Theme" />
        <TweakToggle
          label="Dark mode"
          value={dark}
          onChange={chooseTheme}
        />
      </TweaksPanel>
    </div>
  );
}
