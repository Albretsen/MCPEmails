import Preview from '../Preview';
import Design from './index';

export const metadata = { title: 'Preview · relay', robots: { index: false, follow: false } };

export default function Page() {
  return <Preview design="relay"><Design /></Preview>;
}
