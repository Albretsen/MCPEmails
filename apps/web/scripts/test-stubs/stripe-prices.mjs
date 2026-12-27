// What a page asks Stripe and the launch switches, without either: no live
// price (the page falls back to the plan catalogue), no euro prices, no founder
// price, Business billed as one plan.
export async function fetchStripePrices() {
  return {};
}

export async function eurDisplayEnabled() {
  return false;
}

export async function withBusinessSeatPrices(prices) {
  return prices;
}

export async function founderDisplayFor() {
  return null;
}

export function attachFounder(prices) {
  return prices;
}

export async function effectiveStripeEnv() {
  return {};
}
