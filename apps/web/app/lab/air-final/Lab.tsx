'use client';

import { useState } from 'react';
import Air from '../air';
import { copy } from './copy';
import { motions, sets, type Demo, type Motion } from './options';
import s from './lab.module.css';

export default function Lab({ initialMotion, initialDemo, launch }: {
  initialMotion: Motion; initialDemo: Demo; launch: boolean;
}) {
  const [motion, changeMotion] = useState(initialMotion);
  const [demo, changeDemo] = useState(initialDemo);
  const [paused, pause] = useState(false);

  function update(next: Motion, example: Demo) {
    if (motion !== next) pause(false);
    changeMotion(next);
    changeDemo(example);
    const url = new URL(location.href);
    url.searchParams.set('motion', next);
    url.searchParams.set('demo', example);
    window.history.replaceState(null, '', url);
  }

  return <>
    <Air copy={copy} examples={sets[demo].examples} demo={demo} launch={launch} motion={motion} paused={paused}/>
    <aside className={s.controls} aria-label="Air preview options">
      {motion !== 'still' && <button className={s.pause} onClick={() => pause(!paused)}>{paused ? 'Play' : 'Pause'}</button>}
      <details onKeyDown={e => { if (e.key === 'Escape') e.currentTarget.open = false; }}>
        <summary>Air lab <span>⌃</span></summary>
        <div className={s.panel}>
          <strong>Background</strong>
          <div className={s.grid}>{(Object.keys(motions) as Motion[]).map(id =>
            <button key={id} aria-pressed={motion === id} onClick={() => update(id, demo)}>{motions[id]}</button>)}</div>
          <p className={s.reduced}>Reduced motion is on. Backgrounds stay still.</p>
          <strong>Inbox examples</strong>
          <div className={s.row}>{(Object.keys(sets) as Demo[]).map(id =>
            <button key={id} aria-pressed={demo === id} onClick={() => update(motion, id)}>{sets[id].label}</button>)}</div>
          <a href={'?motion=' + motion + '&demo=' + demo + '&layout=' + (launch ? 'compact' : 'launch')}>
            {launch ? 'View compact Air' : 'Preview with homepage content'} →
          </a>
        </div>
      </details>
    </aside>
  </>;
}
