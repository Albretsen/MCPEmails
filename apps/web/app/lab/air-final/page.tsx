import { notFound } from 'next/navigation';
import { isStaging } from '@/lib/env/app-env';
import Preview from '../Preview';
import Lab from './Lab';
import { readOptions, type Query } from './options';
import { copy } from './copy';

type Props = { searchParams: Promise<Query> };

export async function generateMetadata() {
  if (!isStaging()) notFound();
  return { title: 'Connect your email to ChatGPT and Claude', description: copy.body, robots: { index: false, follow: false } };
}

export default async function Page({ searchParams }: Props) {
  if (!isStaging()) notFound();
  const { motion, demo } = readOptions(await searchParams);
  return <Preview design="air-final">
    <Lab initialMotion={motion} initialDemo={demo} launch={false}/>
  </Preview>;
}
