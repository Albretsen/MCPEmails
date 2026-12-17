import * as Haptics from 'expo-haptics';
import { rounded, useAir } from '../ui/Air';

export const panel = { ...rounded, borderRadius: 22, overflow: 'hidden' } as const;

export function feedback() {
  void Haptics.selectionAsync().catch(() => {});
}

export function useAttention() {
  const air = useAir();
  return air.dark ? {
    ...air, sky: '#19365c', page: '#091528', paper: '#14233b', line: '#2c405b',
    muted: '#a5b8d2', amber: '#ffce85', green: '#65debb',
    amberWash: '#432f20', errorWash: '#492a3c',
  } : {
    ...air, sky: '#c1e6ff', page: '#f2f7fc', muted: '#566b86', amber: '#93490b', green: '#00735f',
    amberWash: '#fff1d9', errorWash: '#ffe9ec',
  };
}
