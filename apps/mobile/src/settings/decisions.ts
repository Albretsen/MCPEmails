import { createContext, useContext } from 'react';
import type { Decision } from './batch';
import type { AttentionItem } from './contract';

/** Approves or rejects requests from anywhere: the request itself, a swipe, the hold menu or a selection.
 * They leave the list at once, the card at the bottom offers Undo, and the server is told when that has passed.
 * False: the person cancelled the Face ID check, or it can't be decided here. The row goes back. */
export type Decide = (items: AttentionItem[], action: Decision) => Promise<boolean>;

export const Decisions = createContext<Decide | null>(null);

export function useDecide(): Decide {
  const decide = useContext(Decisions);
  if (!decide) throw new Error('Decisions is required.');
  return decide;
}
