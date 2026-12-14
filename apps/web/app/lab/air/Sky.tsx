'use client';

import Image from 'next/image';
import { useEffect, useId, useRef, useState } from 'react';
import { useDraft } from './useDraft';
import sky from './sky.webp';
import type { Motion } from '../air-final/options';
import s from './air.module.css';

// The wake ripples around a fixed tail point. The wind carries both together.
// Extend the left edge beyond the maximum horizontal travel.
const wake = [[0,0],[-13,8],[-22,-9],[-14,-13],[1,-5],[10,8],[-3,13],[-8,4],[0,0]]
  .map(([lag,loop]) =>
    `M-64 449 C${64 + loop} ${439 + lag} ${173 + loop} ${370 + lag} ${135 + loop} ${364 + lag}
     C${89 + loop} ${356 + lag} ${42 + loop} ${463 + lag} ${163 + loop} ${436 + lag}
     C${193 + loop} ${429 + lag} 223 422 250 411`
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
    <g className={s.wind}>
      <g className={s.lift}>
        <g ref={plane}>
          <g className={s.bank}>
            <use href={'#'+id} clipPath={`url(#${id}-folds)`}/>
          </g>
        </g>
        <g ref={trail}>
          <path d={wake[0]} stroke="white" strokeWidth="3.5" strokeLinecap="round" fill="none" opacity=".95">
            <animate attributeName="d" dur="14s" repeatCount="indefinite" values={wake.join(';')}/>
          </path>
        </g>
      </g>
    </g>
  </svg>;
}

export function Sky({ motion, paused }: { motion: Motion; paused: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState(false);
  // Render motion on the server. CSS hides it before first paint for reduced
  // motion, then the media listener removes those layers entirely.
  const [reduce, setReduce] = useState(false);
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
