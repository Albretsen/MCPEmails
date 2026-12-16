import { getLocale } from 'next-intl/server';
import { panelOperator } from '@/lib/mobile/panel';
import { panelCopy } from './copy';
import Editor from './Editor';

export const metadata = { title: 'MCPEmails · Growth', robots: { index: false, follow: false } };

export default async function TestAccountPage() {
  await panelOperator(true);
  return <Editor copy={panelCopy(await getLocale())} />;
}
