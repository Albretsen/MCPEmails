/**
 * The request-scoped half of the subject join. Server only (next/headers).
 */
import { cookies, headers } from 'next/headers';
import { isValidSubjectId } from './bucketing.ts';
import { SUBJECT_HEADER } from './constants.ts';
import { AIR_COOKIE, airSubject, norwayAir } from './air-preference.ts';
import { linkExperimentSubject } from './link.ts';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { isNewAccountSignup } from '@/lib/acquisition-context.mjs';

export interface LinkForRequestInput {
  workspaceId: string | null;
  userId?: string | null;
  /** auth.users.created_at for the signed-in user. */
  userCreatedAt?: string | number | null;
}

/**
 * Called after signup and on authenticated redirects, including connector consent.
 *
 * The isNewAccountSignup gate is what keeps this from being wrong: every
 * returning customer also loads the dashboard, carrying a subject id, and linking those would
 * credit old accounts to experiments that started years later. Only an account
 * created inside the new-signup window is joined.
 */
export async function linkExperimentSubjectForRequest({
  workspaceId,
  userId,
  userCreatedAt,
}: LinkForRequestInput): Promise<void> {
  try {
    if (!workspaceId) return;
    if (!isNewAccountSignup(userCreatedAt)) return;

    const requestHeaders = await headers();
    const subjectId = requestHeaders.get(SUBJECT_HEADER);
    // Keep the daily join for other tests. Air links only a valid, signed
    // subject and still requires a visible exposure before signup in Growth.
    const air = process.env.AIR_JOURNEY_RELEASE === 'enabled' && !norwayAir(requestHeaders)
      ? airSubject((await cookies()).get(AIR_COOKIE)?.value) : null;
    const ids = [subjectId, air].filter(isValidSubjectId);
    if (!ids.length) return;
    const db = createServiceRoleClient();
    await Promise.all(ids.map(id => linkExperimentSubject(db, { subjectId: id, workspaceId, userId })));
  } catch (error) {
    console.error('[experiments] subject link for request threw', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
