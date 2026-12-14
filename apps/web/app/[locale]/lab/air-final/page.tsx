import { notFound } from 'next/navigation';
import { isStaging } from '@/lib/env/app-env';
import { requireLocale } from '@/i18n/require-locale';
import { generateMetadata as homeMetadata } from '../../page';
import Preview from '../../../lab/Preview';
import Lab from '../../../lab/air-final/Lab';
import Launch from '../../../lab/air-final/Launch';
import { readOptions, type Query } from '../../../lab/air-final/options';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<Query> };

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  requireLocale(locale);
  if (!isStaging() || locale !== 'en') notFound();
  return { ...await homeMetadata({ params }), robots: { index: false, follow: false } };
}

// Use the English marketing messages for the shared FAQ and search metadata.
export default async function Page({ params, searchParams }: Props) {
  const { locale } = await params;
  requireLocale(locale);
  if (!isStaging() || locale !== 'en') notFound();
  const { motion, demo, launch } = readOptions(await searchParams);
  if (!launch) notFound();
  return <Preview design="air-final">
    <Lab initialMotion={motion} initialDemo={demo} launch/>
    <Launch previewFlat/>
  </Preview>;
}
