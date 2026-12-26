'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { closeCjkGaps } from '@/i18n/title-join.mjs';

/**
 * `useTranslations` for screens that fill a mail provider's name into their
 * sentences. The Chinese and Japanese messages write a space around
 * `{provider}` for names such as Gmail; next to a Chinese name (网易邮箱) that
 * space is a hole, and only the finished sentence knows which one it got.
 */
export function useNameTranslations(namespace) {
  const t = useTranslations(namespace);
  return useMemo(
    () => Object.assign((...args) => closeCjkGaps(t(...args)), { rich: t.rich, markup: t.markup, raw: t.raw, has: t.has }),
    [t],
  );
}
