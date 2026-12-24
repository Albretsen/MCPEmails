import { createContext, useContext } from 'react';
import { memory, type Memory } from './memory.ts';

/** What one signed-in account has typed and not saved, and sends without an answer. */
export const typed = memory();

const Current = createContext<Memory | undefined>(undefined);
export const UnsavedProvider = Current.Provider;
/** Undefined in a preview: there, nothing outlives a screen. */
export const useUnsaved = () => useContext(Current);
