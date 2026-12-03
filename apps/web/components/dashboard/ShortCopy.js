'use client';

import { createContext, useContext } from 'react';

/**
 * True inside the inbox settings side panel: the shared inbox editors show
 * their short hints (inboxes.settings.short.*) or none, instead of the long
 * help the legacy modal shows. Defaults to false, so every other caller keeps
 * its copy.
 */
export const ShortCopyContext = createContext(false);

export function useShortCopy() {
  return useContext(ShortCopyContext);
}
