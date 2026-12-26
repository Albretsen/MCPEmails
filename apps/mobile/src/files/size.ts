import { dateLocale, t } from '../i18n/index.ts';
import { ending } from './kind.ts';

const number = (value: number, digits: number) => value.toLocaleString(dateLocale, { maximumFractionDigits: digits });

/** "240 KB". Empty when nobody knows the size. In thousands, like the phone's own lists of files. */
export function fileSize(bytes: number | null | undefined) {
  if (!bytes || bytes < 0) return '';
  if (bytes < 1000) return t('{size} B', { size: number(bytes, 0) });
  // From here on the next unit reads better than "1000 KB".
  return bytes < 999_500 ? t('{size} KB', { size: number(bytes / 1000, 0) }) : t('{size} MB', { size: number(bytes / 1_000_000, 1) });
}

/** "PDF · 240 KB": the second line of a file. */
export function fileDetail({ name, bytes }: { name: string; bytes: number | null }) {
  const type = ending(name);
  // "Release 1.2" has no type.
  return [type.length <= 7 && /[a-z]/.test(type) && type.toUpperCase(), fileSize(bytes)].filter(Boolean).join(' · ');
}
