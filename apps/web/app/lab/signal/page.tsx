import Preview from '../Preview';
import Design from './index';

export const metadata = { title: 'Preview · signal', robots: { index: false, follow: false } };

export default function Page() {
  return <Preview design="signal"><Design /></Preview>;
}
