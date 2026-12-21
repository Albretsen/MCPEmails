import { requireLocale } from '@/i18n/require-locale';
import Organizer, { organizerMetadata } from '../../../../components/marketing/Organizer';

export async function generateMetadata({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  return organizerMetadata(locale, 'carddav');
}

export default async function Page({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  return <Organizer locale={locale} pageKey="carddav" />;
}
