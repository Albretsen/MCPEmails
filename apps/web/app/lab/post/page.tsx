import Preview from '../Preview';
import Design from './index';

export const metadata = { title: 'Preview · post', robots: { index: false, follow: false } };

export default function Page() {
  return <Preview design="post"><Design /></Preview>;
}
