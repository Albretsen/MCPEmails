import { notFound } from 'next/navigation';
import { isStaging } from '@/lib/env/app-env';
import { generateMetadata as homeMetadata } from '../../[locale]/page';
import Preview from '../Preview';
import Lab from './Lab';
import Launch from './Launch';
import { readOptions, type Query } from './options';
import { copy } from './copy';

type Props = { searchParams: Promise<Query> };

export async function generateMetadata({ searchParams }: Props) {
  const { launch } = readOptions(await searchParams);
  const meta = launch
    ? await homeMetadata({ params: Promise.resolve({ locale: 'en' }) })
    : { title: 'Connect your email to ChatGPT and Claude', description: copy.body };
  return { ...meta, robots: { index: false, follow: false } };
}

export default async function Page({ searchParams }: Props) {
  if (!isStaging()) notFound();
  const { motion, demo, launch } = readOptions(await searchParams);
  return <Preview design="air-final">
    <Lab initialMotion={motion} initialDemo={demo} launch={launch}/>
    {launch && <Launch/>}
  </Preview>;
}
