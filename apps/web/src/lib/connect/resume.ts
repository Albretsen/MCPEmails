/**
 * The mailbox somebody started to connect and did not finish.
 *
 * WHY. Most people who open the dashboard's connect dialog without a mailbox
 * come straight from setup, where they typed the address, and often a password,
 * minutes earlier. The dialog knew nothing of that and started from zero.
 *
 * WHAT IS KEPT. The address, which provider it turned out to be, and which kind
 * of refusal the last attempt ended in. Never the password, never the provider's
 * own words. It stays in this browser and is sent nowhere.
 *
 * WHOSE IT IS. The record names the account that wrote it, and its workspace, and
 * is only given back there. On a shared computer the next person must not see it,
 * so a record of somebody else's is removed on sight, as is a stale or malformed
 * one. In another workspace of the same account it is only left alone: a client's
 * mailbox must not end up with the next client, and is still there on the way back.
 *
 * Every storage access is guarded: a browser with site data blocked has nothing
 * to continue, which is what the dialog did for everyone before.
 */
import { INBOX_KINDS, isCompleteAddress, isUnsupportedKind, type InboxKind } from '../onboarding/inbox-detect.ts';

export const CONNECT_RESUME_KEY = 'mcpe-connect-resume';

/** Envelope version. Bump it and old records are discarded, not misread. */
export const CONNECT_RESUME_VERSION = 1;

/** Long enough to find the app password at the weekend, too short to be a surprise later. */
export const CONNECT_RESUME_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** What the dialog has a sentence for. Any other failure is kept without one. */
export const CONNECT_RESUME_REASONS = ['password', 'unreachable'] as const;
export type ConnectResumeReason = (typeof CONNECT_RESUME_REASONS)[number];

export interface ConnectResume {
  address: string;
  kind: InboxKind | null;
  reason: ConnectResumeReason | null;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null | undefined;

/** Whose record it is: the signed-in account's address, and the workspace it is in. */
export interface ConnectResumeOwner {
  account: string | null | undefined;
  workspace: string | null | undefined;
}

const accountKey = (account: unknown): string => String(account ?? '').trim().toLowerCase();
const addressKey = (address: unknown): string => String(address ?? '').trim().toLowerCase();

function known<T extends string>(list: readonly T[], value: unknown): T | null {
  return typeof value === 'string' && (list as readonly string[]).includes(value) ? (value as T) : null;
}

export function clearConnectResume(storage: Store): void {
  try {
    storage?.removeItem(CONNECT_RESUME_KEY);
  } catch { /* nothing to clear */ }
}

/**
 * Keep where they got to in this workspace. `reason` left out means "nothing
 * new": a refusal stays with its address until the next attempt, and goes with
 * another one. False when nothing was stored, which is fine.
 */
export function rememberConnectResume(
  storage: Store,
  owner: ConnectResumeOwner,
  step: { address: string; kind?: InboxKind | null; reason?: ConnectResumeReason | null },
  now: number = Date.now(),
): boolean {
  const account = accountKey(owner.account);
  const address = addressKey(step.address);
  if (!storage || !account || !owner.workspace || !isCompleteAddress(address) || isUnsupportedKind(step.kind)) return false;
  const before = step.reason === undefined ? readConnectResume(storage, owner, now) : null;
  const reason = step.reason === undefined ? (before?.address === address ? before.reason : null) : step.reason;
  try {
    storage.setItem(CONNECT_RESUME_KEY, JSON.stringify({
      v: CONNECT_RESUME_VERSION,
      at: now,
      account,
      workspace: owner.workspace,
      address,
      kind: known(INBOX_KINDS, step.kind),
      reason: known(CONNECT_RESUME_REASONS, reason),
    }));
    return true;
  } catch {
    return false;
  }
}

/** The record of this account in this workspace, or null. One that is stale, or not theirs, is removed. */
export function readConnectResume(
  storage: Store,
  owner: ConnectResumeOwner,
  now: number = Date.now(),
): ConnectResume | null {
  let raw: string | null = null;
  try {
    raw = storage?.getItem(CONNECT_RESUME_KEY) ?? null;
  } catch {
    return null;
  }
  if (typeof raw !== 'string' || raw === '') return null;
  let record: Record<string, unknown> | null = null;
  try {
    record = JSON.parse(raw);
  } catch {
    record = null;
  }
  const age = typeof record?.at === 'number' ? now - record.at : NaN;
  const live = record !== null && typeof record === 'object'
    && record.v === CONNECT_RESUME_VERSION
    && age >= 0 && age < CONNECT_RESUME_TTL_MS
    && accountKey(owner.account) !== '' && record.account === accountKey(owner.account)
    && isCompleteAddress(record.address as string);
  if (!live || record === null) {
    clearConnectResume(storage);
    return null;
  }
  if (!owner.workspace || record.workspace !== owner.workspace) return null;
  return {
    address: addressKey(record.address),
    kind: known(INBOX_KINDS, record.kind),
    reason: known(CONNECT_RESUME_REASONS, record.reason),
  };
}

const COULD_NOT_REACH = new Set([
  'connection_refused', 'connection_timeout', 'host_not_found', 'imap_protocol_error', 'smtp_protocol_error',
]);

/** A refused sign-in that another password would not help. */
const NOT_THE_PASSWORD = new Set(['imap_disabled', 'login_username_required', 'provider_refused_signin']);

/** Which of the kept reasons a failed connect was, or null when it was none of them. */
export function resumeReasonFor(failure: { code?: string | null; reason?: unknown }): ConnectResumeReason | null {
  if (failure.code === 'auth_failed') return NOT_THE_PASSWORD.has(String(failure.reason)) ? null : 'password';
  return COULD_NOT_REACH.has(String(failure.code)) ? 'unreachable' : null;
}
