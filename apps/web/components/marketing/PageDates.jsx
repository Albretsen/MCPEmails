import { baiduDatesJsonLd } from '../../src/lib/seo/baidu.mjs';

/**
 * The two halves of a page's date on the languages that show one (Chinese):
 * the line a reader sees and the block Baidu reads. Both take `dates` from
 * pageDates() in src/lib/seo/page-dates.mjs, which is null in every other
 * language, and render nothing without it.
 *
 * No hooks and no server imports: the docs overview and the provider table are
 * client components, the rest are not.
 */

/** 2026-12-27 as 2026年12月27日, without inner spaces. */
export function chineseDate(date) {
  const [year, month, day] = date.slice(0, 10).split('-').map(Number);
  return `${year}年${month}月${day}日`;
}

/** The words alone, for a line that already has other things in it. */
export function UpdatedOn({ dates }) {
  return <>更新于 <time dateTime={dates.updated}>{chineseDate(dates.updated)}</time></>;
}

/** @param {{ dates: { published: string, updated: string } | null }} props */
export function UpdatedLine({ dates }) {
  if (!dates) return null;
  return (
    <p className="page-updated" style={{ margin: '14px 0 0', fontSize: 13.5, lineHeight: 1.6, color: 'var(--fg-3)' }}>
      <UpdatedOn dates={dates} />
    </p>
  );
}

/** @param {{ url: string, title: string, description: string, dates: { published: string, updated: string } | null }} props */
export function BaiduDates({ url, title, description, dates }) {
  if (!dates) return null;
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(baiduDatesJsonLd({ url, title, description, dates })) }}
    />
  );
}
