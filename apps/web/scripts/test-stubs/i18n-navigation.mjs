// `@/i18n/navigation` without Next's router: a plain anchor with the address
// the locale-aware Link would give it (English has no prefix).
import { createElement } from 'react';
import { useLocale } from 'next-intl';

export function Link({ href, locale, children, prefetch: _prefetch, scroll: _scroll, replace: _replace, ...rest }) {
  const current = useLocale();
  const target = locale ?? current;
  const localized = typeof href === 'string' && href.startsWith('/') && target !== 'en';
  return createElement('a', { ...rest, href: localized ? `/${target}${href === '/' ? '' : href}` : href }, children);
}

export const usePathname = () => '/';
export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} });
export const getPathname = ({ href }) => href;
export function redirect() {
  throw new Error('redirect() is not available under node --test');
}
