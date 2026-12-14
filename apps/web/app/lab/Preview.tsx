import { notFound } from 'next/navigation';
import { isStaging } from '@/lib/env/app-env';
import styles from './Preview.module.css';

const designs = ['air', 'post', 'signal', 'relay', 'air-final'] as const;
type Design = typeof designs[number];

function previewUrl(name: Design) {
  return '/lab/' + name + (name === 'air-final' ? '?layout=launch' : '');
}

export default function Preview({ design, children }: { design: Design; children: React.ReactNode }) {
  if (!isStaging()) notFound();
  const index = designs.indexOf(design);
  return <>
    {children}
    <nav className={styles.picker} aria-label="Staging designs">
      <a href={previewUrl(designs[(index + designs.length - 1) % designs.length])} aria-label="Previous design">‹</a>
      <details>
        <summary aria-label={'Switch design, current ' + design}>{index + 1} / {designs.length}<span>　{design.replace('-', ' ')}</span> ⌃</summary>
        <div>
          {designs.map((name, i) => <a key={name} href={previewUrl(name)}
            aria-current={name === design ? 'page' : undefined}>{i + 1}　{name.replace('-', ' ')}</a>)}
        </div>
      </details>
      <a href={previewUrl(designs[(index + 1) % designs.length])} aria-label="Next design">›</a>
    </nav>
  </>;
}
