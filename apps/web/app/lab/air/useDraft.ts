import { useEffect, useRef } from 'react';

// A light push in local SVG coordinates. Only run frames while settling.
export function useDraft(stopped: boolean) {
  const plane = useRef<SVGGElement>(null);
  const trail = useRef<SVGGElement>(null);
  const offset = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const aircraft = plane.current;
    const wake = trail.current;
    const sky = aircraft?.ownerSVGElement;
    if (!aircraft || !wake || !sky || stopped) return;
    const position = offset.current;
    let targetX = 0, targetY = 0, frame = 0, last = 0;

    function settle(now: number) {
      const dt = Math.min(50, now - last);
      last = now;
      const k = 1 - Math.exp(-dt / (targetX || targetY ? 125 : 340));
      position.x += (targetX - position.x) * k;
      position.y += (targetY - position.y) * k;
      const moving = Math.abs(targetX - position.x) + Math.abs(targetY - position.y) > .025;
      if (!moving) { position.x = targetX; position.y = targetY; }
      const { x, y } = position;
      aircraft!.setAttribute('transform', `translate(${x} ${y})`);
      // Keep the left edge anchored and let the wake bend with the plane.
      wake!.setAttribute('transform', `matrix(${1 + x / 250} ${y / 250} 0 1 0 0)`);
      frame = moving ? requestAnimationFrame(settle) : 0;
    }

    function aim(x = 0, y = 0) {
      targetX = x;
      targetY = y;
      if (!frame && (position.x !== x || position.y !== y)) {
        last = performance.now();
        frame = requestAnimationFrame(settle);
      }
    }

    let pointerFrame = 0;
    let clientX = 0, clientY = 0;
    function move(event: PointerEvent) {
      if (event.pointerType !== 'mouse') return;
      clientX = event.clientX;
      clientY = event.clientY;
      if (!pointerFrame) pointerFrame = requestAnimationFrame(measure);
    }
    function measure() {
      pointerFrame = 0;
      const box = sky!.getBoundingClientRect();
      const dx = box.left + box.width * 325 / 540 - clientX;
      const dy = box.top + box.height * 360 / 460 - clientY;
      const radius = Math.min(235, box.width * .52);
      const distance = Math.hypot(dx, dy);
      if (distance >= radius) return aim();
      const force = (1 - (distance / radius) ** 2) ** 2 / Math.hypot(distance, 24);
      aim(14 * dx * force, 10 * dy * force);
    }

    const reset = () => {
      cancelAnimationFrame(pointerFrame);
      pointerFrame = 0;
      aim();
    };
    reset();
    window.addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', reset);
    window.addEventListener('blur', reset);
    window.addEventListener('scroll', reset, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(pointerFrame);
      window.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', reset);
      window.removeEventListener('blur', reset);
      window.removeEventListener('scroll', reset);
    };
  }, [stopped]);
  return { plane, trail };
}
