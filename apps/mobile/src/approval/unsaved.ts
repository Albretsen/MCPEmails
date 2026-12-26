import { createContext, useContext } from 'react';
import type { Memory } from './memory.ts';

/** What the signed-in account has typed and not saved in the open workspace. The phone keeps it, encrypted (src/storage). */
const Current = createContext<Memory | undefined>(undefined);
export const UnsavedProvider = Current.Provider;
/** Undefined in a preview: there, nothing outlives a screen. */
export const useUnsaved = () => useContext(Current);
