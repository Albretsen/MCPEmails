// Shared by collection, validation and the public pricing comparison.
export const previewLimit = 100;
export const destinationLimit = 8;
export const plans = {
  free: { limit: 0, historyDays: 30 },
  personal: { limit: 50, historyDays: 90 },
  pro: { limit: 200, historyDays: 365 },
  business: { limit: 500, historyDays: 730 },
};
