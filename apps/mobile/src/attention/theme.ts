import { haptic } from '../ui/haptics';
import { rounded, useAir } from '../ui/Air';

export const panel = { ...rounded, borderRadius: 22, overflow: 'hidden' } as const;

// The older names of two of them. See ui/haptics.ts for what each one means.
export const feedback = haptic.select;
export const success = haptic.success;

export function useAttention() {
  const air = useAir();
  return air.dark ? {
    ...air, sky: '#19365c', page: '#091528', paper: '#14233b', line: '#2c405b',
    muted: '#a5b8d2', amber: '#ffce85', green: '#65debb',
    amberWash: '#432f20',
  } : {
    ...air, sky: '#c1e6ff', page: '#f2f7fc', muted: '#566b86', amber: '#93490b', green: '#00735f',
    amberWash: '#fff1d9',
  };
}
