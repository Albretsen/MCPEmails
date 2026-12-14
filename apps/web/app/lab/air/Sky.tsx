'use client';

import Image from 'next/image';
import { useEffect, useId, useRef, useState } from 'react';
import { useDraft } from './useDraft';
import sky from './sky.webp';
import type { Motion } from '../air-final/options';
import s from './air.module.css';

// Source coordinates in the 1774 × 887 painting. The last point of each
// Bézier wake is also the aircraft pivot, so the two stay joined mid-turn.
// The older part of the wake trails the nose by part of a gust.
const gusts = [
  [0, 0, 0, 0, 0],
  [34, -35, -6, -13, 8],
  [25, -28, 2, -22, -9],
  [7, -8, 4, -14, -13],
  [-8, 8, 2, 1, -5],
  [-18, -4, -2, 10, 8],
  [-10, -13, 1, -3, 13],
  [-6, 1, 3, -8, 4],
  [0, 0, 0, 0, 0],
];

const timing = {
  dur: '18s', repeatCount: 'indefinite', calcMode: 'spline',
  // Lead with a quick lift, then leave most of the cycle for the glide.
  keyTimes: '0;.075;.18;.34;.46;.60;.73;.86;1',
  keySplines: gusts.slice(1).map((_, i) => i ? '0.38 0 0.62 1' : '0.18 0.38 0.36 1').join(';'),
};

const wake = gusts.map(([x,y,,lag,loop]) =>
  `M-16 ${449 + loop} C${64 + loop} ${439 + lag} ${173 + loop} ${370 + lag} ${135 + loop} ${364 + lag}
   C${89 + loop} ${356 + lag} ${42 + loop} ${463 + lag} ${163 + loop} ${436 + lag}
   C${193 + loop} ${429 + lag} ${223 + x} ${422 + y} ${250 + x} ${411 + y}`
);

function Glider({ stopped }: { stopped: boolean }) {
  const id = useId();
  const { plane, trail } = useDraft(stopped);
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (stopped) svg.current?.pauseAnimations();
    else svg.current?.unpauseAnimations();
  }, [stopped]);

  return <svg ref={svg} viewBox="0 0 540 460" preserveAspectRatio="none" className={s.flight}>
    <defs>
      <image id={id} href={sky.src} width="1774" height="887"/>
      <clipPath id={id+'-folds'}>
        <path d="M203 344 L450 296 L328 419 L295 400 L243 424 L250 370 Z"/>
      </clipPath>
      <linearGradient id={id+'-fade'} x2="0" y2="1">
        <stop stopColor="white" stopOpacity="0"/>
        <stop offset=".26" stopColor="white"/>
        <stop offset=".95" stopColor="white"/>
        <stop offset="1" stopColor="white" stopOpacity="0"/>
      </linearGradient>
      <linearGradient id={id+'-edge'}>
        <stop offset=".91" stopColor="white"/>
        <stop offset="1" stopColor="white" stopOpacity="0"/>
      </linearGradient>
      <mask id={id+'-edgeMask'}><rect width="520" height="460" fill={`url(#${id}-edge)`}/></mask>
      <mask id={id+'-air'}>
        <rect mask={`url(#${id}-edgeMask)`} y="220" width="520" height="238" fill={`url(#${id}-fade)`}/>
      </mask>
    </defs>
    {/* Fill only the old plane's footprint from the clear sky beside it.
        Everything else, including both cloud silhouettes, stays in place. */}
    <g mask={`url(#${id}-air)`}><use href={'#'+id} x="-550"/></g>
    <g ref={plane}>
      <g>
        <animateTransform attributeName="transform" type="translate" {...timing}
          values={gusts.map(([x,y]) => x+' '+y).join(';')}/>
        <g>
          <animateTransform attributeName="transform" type="rotate" {...timing}
            values={gusts.map(([,,angle]) => angle+' 250 411').join(';')}/>
          <use href={'#'+id} clipPath={`url(#${id}-folds)`}/>
        </g>
      </g>
    </g>
    <g ref={trail}>
      <path d={wake[0]} stroke="white" strokeWidth="3.5" strokeLinecap="round" fill="none" opacity=".95">
        <animate attributeName="d" {...timing} values={wake.join(';')}/>
      </path>
    </g>
  </svg>;
}

export function Sky({ motion, paused }: { motion: Motion; paused: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState(false);
  const [reduce, setReduce] = useState(true);
  useEffect(() => {
    if (motion === 'still' || !ref.current) return;
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    let inView = true;
    function sync() {
      setHidden(!inView || document.hidden);
      setReduce(media.matches);
    }
    const observer = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; sync(); });
    observer.observe(ref.current);
    media.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      observer.disconnect();
      media.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [motion]);

  const stopped = paused || hidden;
  return <div ref={ref} aria-hidden className={s.sky} data-motion={motion} data-paused={stopped}>
    <Image src={sky} alt="" className={s.paint} preload unoptimized/>
    {!reduce && (motion === 'clouds' || motion === 'breeze') &&
      <div className={s.clouds} style={{ backgroundImage: 'url('+sky.src+')' }}/>}
    {!reduce && (motion === 'glide' || motion === 'breeze') && <Glider stopped={stopped}/>}
  </div>;
}
