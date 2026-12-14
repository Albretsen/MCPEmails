import { notFound } from 'next/navigation';
import { isStaging } from '@/lib/env/app-env';
import styles from './Preview.module.css';

const designs = ['air', 'post', 'signal', 'relay'] as const;
type Design = typeof designs[number];

export default function Preview({ design, children }: { design: Design; children: React.ReactNode }) {
  if (!isStaging()) notFound();
  const index = designs.indexOf(design);
  return <>
    {children}
    <nav className={styles.picker} aria-label="Staging designs">
      <a href={'/lab/' + designs[(index + designs.length - 1) % designs.length]} aria-label="Previous design">‹</a>
      <details>
        <summary>{index + 1} / {designs.length}　{design} ⌃</summary>
        <div>
          {designs.map((name, i) => <a key={name} href={'/lab/' + name}
            aria-current={name === design ? 'page' : undefined}>{i + 1}　{name}</a>)}
        </div>
      </details>
      <a href={'/lab/' + designs[(index + 1) % designs.length]} aria-label="Next design">›</a>
    </nav>
  </>;
}
