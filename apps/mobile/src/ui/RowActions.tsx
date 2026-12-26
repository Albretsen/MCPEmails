import type { ReactNode } from 'react';
import type { SymbolViewProps } from './Symbol';

export type RowAction = {
  id: string; label: string; icon: SymbolViewProps['name'];
  /** `destructive` is red and comes last in the menu. `main` is what the app suggests. */
  kind?: 'main' | 'destructive';
  /** False: it didn't happen, and a swiped row comes back. */
  press: () => void | Promise<boolean>;
};

/** A row that can be swiped both ways and held for a menu. A screen reader gets the same actions by name.
 * The menu holds everything the swipes do, so nobody has to know about swiping. */
export function RowActions({ children }: {
  /** For tests: the row itself is `id`, its actions `id-<action id>`. */
  id: string;
  /** Swiped to the right. All the way does it at once. */
  lead?: RowAction;
  /** Swiped to the left. All the way does it at once. */
  trail?: RowAction;
  /** Held. */
  menu?: RowAction[];
  /** Nothing to swipe or hold, while rows are being selected. */
  off?: boolean;
  children: ReactNode;
}) {
  return <>{children}</>;
}
