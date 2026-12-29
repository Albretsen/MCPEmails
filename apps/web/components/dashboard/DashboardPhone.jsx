'use client';

import { createContext, useContext } from 'react';
import { useLocale } from 'next-intl';
import { PhoneCompanion } from '../phone/PhoneCompanion';

export const PhoneViewer = createContext(null);

export function DashboardPhone({ placement }) {
  const userId = useContext(PhoneViewer);
  const locale = useLocale();
  return userId ? <PhoneCompanion placement={placement} locale={locale} userId={userId} /> : null;
}
