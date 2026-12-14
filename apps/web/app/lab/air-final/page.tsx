import Preview from '../Preview';
import Air from '../air';
import { copy, examples } from './copy';

export const metadata = {
  title: 'Connect your email to ChatGPT and Claude',
  description: copy.body,
  robots: { index: false, follow: false },
};

export default function Page() {
  return <Preview design="air-final"><Air copy={copy} examples={examples} /></Preview>;
}
