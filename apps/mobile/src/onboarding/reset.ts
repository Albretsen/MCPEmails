import { isOffline } from '../ui/offline.ts';

export const validAddress = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);

/**
 * Opens the page that asks for a new password, and says what came of it.
 *
 * Without a connection the browser would show an error of its own and nothing
 * of what was typed, so the app says it first. A second tap while the first is
 * still at it does nothing.
 */
export function resetRequest(offline = isOffline) {
  let asking = false;
  return async (open: () => Promise<boolean>): Promise<'opened' | 'offline' | 'failed' | null> => {
    if (asking) return null;
    asking = true;
    try {
      if (await offline()) return 'offline';
      return await open() ? 'opened' : 'failed';
    } finally {
      asking = false;
    }
  };
}
