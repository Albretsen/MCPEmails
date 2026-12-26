import { createContext, useContext } from 'react';
import type { Options } from './fixtureClient';

export type Access = {
  request<T>(path: string, options?: Options): Promise<T>;
  signOut(): void;
  /** The app lock is on. What lies above the lock goes when the app is left. */
  locks: boolean;
};
export const Account = createContext<Access | null>(null);

export function useAccount() {
  const session = useContext(Account);
  if (!session) throw new Error('An active session is required.');
  return session;
}
