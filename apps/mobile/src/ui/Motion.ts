import { createContext, useContext } from 'react';

// The app subscribes to the system once. Leave motion off until the first
// reading is available, and update mounted screens on accessibility changes.
export const ReducedMotion = createContext(true);
export function useReducedMotion() {
  return useContext(ReducedMotion);
}
