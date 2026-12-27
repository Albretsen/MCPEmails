import { questionnaire } from './questionnaire.mjs';
import { REVIEW_LOCALES, reviewCopy } from './review.mjs';

// The EU badge on the homepage links directly to #region. Use the same
// wording about hosting, processing and transfers as the downloadable review.
export const TRUST_LOCALES = REVIEW_LOCALES;

export function trustPageCopy(locale) {
  const copy = reviewCopy(locale);
  const locations = questionnaire(locale).sections[1];
  return {
    meta: { title: copy.title, description: copy.lead },
    cards: [{
      id: 'region',
      title: locations.title,
      body: [0, 1, 3].map(index => locations.items[index].a).join(' '),
    }],
  };
}
