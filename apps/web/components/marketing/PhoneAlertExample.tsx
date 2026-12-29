'use client';

import type { Locale } from '@/i18n/routing';
import { PhoneCompanion } from '../phone/PhoneCompanion';
import { useStoresReach } from './StoreLinks';
import { phoneAlert } from './phone-alert-copy';
import s from './phone-alert.module.css';

export function PhoneAlertExample({ locale }: { locale: Locale }) {
  if (!useStoresReach()) return null;
  const [label, message] = phoneAlert[locale];
  return (
    <div className={s.example}>
      <figure className={s.notification}>
        <figcaption><strong>MCPEmails</strong> {label}</figcaption>
        {message}
      </figure>
      <PhoneCompanion placement="home" locale={locale} />
    </div>
  );
}
