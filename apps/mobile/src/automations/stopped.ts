import { useSyncExternalStore } from 'react';

// How many automations stopped and need a person. The Automations tab shows it
// as its badge. Kept in memory and bound to one person and workspace.
let current: { workspaceKey: string; count: number } | undefined;
const listeners = new Set<() => void>();

export function setStoppedAutomations(workspaceKey: string, count: number) {
  if (current?.workspaceKey === workspaceKey && current.count === count) return;
  current = { workspaceKey, count };
  listeners.forEach(notify => notify());
}

export function stoppedAutomations(workspaceKey: string) {
  return current?.workspaceKey === workspaceKey ? current.count : 0;
}

export function subscribeToStopped(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

export function useStoppedAutomations(workspaceKey: string) {
  return useSyncExternalStore(subscribeToStopped, () => stoppedAutomations(workspaceKey));
}
