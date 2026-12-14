'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import sky from './sky.webp';
import type { Motion } from '../air-final/options';
import s from './air.module.css';

export function Sky({ motion, paused }: { motion: Motion; paused: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (motion === 'still' || !ref.current) return;
    let inView = true;
    function sync() { setHidden(!inView || document.hidden); }
    const observer = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; sync(); });
    observer.observe(ref.current);
    document.addEventListener('visibilitychange', sync);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, [motion]);

  return <div ref={ref} aria-hidden className={s.sky} data-motion={motion} data-paused={paused || hidden}>
    <Image src={sky} alt="" className={s.paint} preload unoptimized/>
    {motion !== 'still' && <div className={s.flight}>
      <svg className={s.trail} viewBox="0 0 260 110" fill="none" preserveAspectRatio="none">
        <path d="M-5 103C82 92 169 17 131 13C90 9 74 101 180 79Q225 69 260 47" stroke="white" strokeWidth="3" strokeLinecap="round"/>
      </svg>
      <div className={s.plane}>
        <i className={s.farWing}/><i className={s.keel}/><i className={s.nearWing}/>
      </div>
    </div>}
  </div>;
}
