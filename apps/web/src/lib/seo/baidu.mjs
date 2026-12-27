/**
 * The publish and update time of a page, in the form Baidu reads.
 *
 * Baidu does not read these from schema.org. Its rules for the time on a page
 * (https://ziyuan.baidu.com/college/articleinfo?id=2210, 2019-05-07, read
 * 2026-12-26) ask for a JSON-LD block of its own, with Baidu's own context:
 *
 *   pubDate   when the content was published (required on an article)
 *   upDate    when it last changed; the same as pubDate for a page that never has
 *   both as YYYY-MM-DDThh:mm:ss, without a zone
 *
 * and say that pages showing no time, or an unclear one, are shown less. The
 * visible half is UpdatedLine in components/marketing/PageDates.jsx. Both halves
 * take their dates from ./page-dates.mjs.
 *
 * The block sits next to the page's normal structured data, never inside it:
 * the fields mean nothing to schema.org.
 */
export const BAIDU_CONTEXT = 'https://ziyuan.baidu.com/contexts/cambrian.jsonld';

const CHINA_OFFSET_MS = 8 * 60 * 60 * 1000;

/**
 * A date or an ISO timestamp as the clock in China shows it. The format has no
 * zone, so the reader will take it as local time. China has one time zone and
 * no summer time, so the offset is fixed. A bare date is midnight UTC, the
 * moment the sitemap gives, which is eight in the morning in China.
 */
export function chinaTime(date) {
  return new Date(new Date(date).getTime() + CHINA_OFFSET_MS).toISOString().slice(0, 19);
}

/** @param {{ url: string, title: string, description: string, dates: { published: string, updated: string } }} page */
export function baiduDatesJsonLd({ url, title, description, dates }) {
  return {
    '@context': BAIDU_CONTEXT,
    '@id': url,
    title,
    description,
    pubDate: chinaTime(dates.published),
    upDate: chinaTime(dates.updated),
  };
}
