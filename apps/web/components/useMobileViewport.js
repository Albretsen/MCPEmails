'use client';

import { useEffect } from 'react';

// The software keyboard can shrink and pan the visible area without changing
// 100dvh. Keep fixed sheets within that area, leaving pinch zoom to the browser.
export function useMobileViewport(enabled = true) {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!enabled || !viewport) return;
    const style = document.documentElement.style;
    function clear() {
      style.removeProperty('--mobile-height');
      style.removeProperty('--mobile-top');
    }
    function sync() {
      if (window.innerWidth > 767 || viewport.scale !== 1) return clear();
      style.setProperty('--mobile-height', viewport.height + 'px');
      style.setProperty('--mobile-top', viewport.offsetTop + 'px');
    }
    function resize() {
      sync();
      if (window.innerWidth > 767 || viewport.scale !== 1) return;
      // Autofocus can precede the keyboard animation. Recheck only on resize
      // so manual scrolling to the actions never pulls the field back.
      const field = document.activeElement;
      if (field?.matches('input, textarea, select, [contenteditable="true"]')) {
        field.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }
    sync();
    viewport.addEventListener('resize', resize);
    viewport.addEventListener('scroll', sync);
    return () => {
      viewport.removeEventListener('resize', resize);
      viewport.removeEventListener('scroll', sync);
      clear();
    };
  }, [enabled]);
}
