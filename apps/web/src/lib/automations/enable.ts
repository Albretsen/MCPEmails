// Turning an automation on or off: the one set of rules for the web route
// (app/api/automations/[id]) and the phone (lib/mobile/automations.ts).
import {
  readInboxProvider, validateActionForProvider, validateFilterForProvider, type StoredAction, type StoredFilter,
} from './rules.ts';

/**
 * Turning a rule on schedules its first run and clears whatever auto-disabled
 * it, so a fixed rule does not stay one failure away from switching itself off.
 * Turning it off only stops the next run from being scheduled.
 */
export function enabledPatch(enabled: boolean, now = new Date()) {
  return enabled
    ? { enabled, next_run_at: now.toISOString(), consecutive_failures: 0, disabled_reason: null }
    : { enabled, next_run_at: null };
}

/**
 * Refuses a filter or action the inbox's provider cannot run.
 *
 *   the ACTION   a label works on every provider, but not every NAME does: on
 *                IMAP a label is a keyword, which is an atom.
 *   the FILTER   a criterion the provider has no predicate for makes the rule
 *                act on a wider set than it describes, unattended, forever.
 *                The edge function has refused this since 47c76e95
 *                (2026-09-20); the dashboard did not until 2026-09-21.
 */
export async function providerRefusal(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any,
  workspaceId: string,
  inboxId: string,
  action: StoredAction | null,
  filter: StoredFilter | null,
): Promise<{ error: string; status: number } | null> {
  const labels = !!action && typeof action === 'object' && action.type === 'label';
  const filters = !!filter && typeof filter === 'object';
  if (!labels && !filters) return null;
  const provider = await readInboxProvider(db, workspaceId, inboxId);
  if (labels) {
    const checked = validateActionForProvider(action, provider);
    if (!checked.ok) return { error: checked.error, status: 400 };
  }
  if (filters) {
    const checked = validateFilterForProvider(filter, provider);
    if (!checked.ok) return { error: checked.error, status: 400 };
  }
  return null;
}
