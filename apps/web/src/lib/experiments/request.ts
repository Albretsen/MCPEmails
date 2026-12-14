/**
 * Request-scoped wrappers. Server only: these read next/headers, which opts
 * the calling route into dynamic rendering. Nothing a unit test loads may
 * import this file.
 */
import { cookies, headers } from 'next/headers';
import { isValidSubjectId } from './bucketing.ts';
import { parseOverrideCookie } from './cookies.ts';
import { OVERRIDE_COOKIE, SUBJECT_HEADER, type VariantDecision } from './constants.ts';
import { getExperimentDecision, type ExperimentLookupOptions } from './index.ts';

/**
 * The visitor's anonymous id for this request.
 *
 * Set by the proxy as a request header (cookieless since 2026-12-14, see
 * cookieless-subject.ts). Null when there is no subject.
 */
export async function getExperimentSubjectId(): Promise<string | null> {
  const fromHeader = (await headers()).get(SUBJECT_HEADER);
  return isValidSubjectId(fromHeader) ? fromHeader : null;
}

/** Variants the admin has pinned for themselves, from the override cookie. */
export async function getOwnerOverrides(): Promise<Record<string, string>> {
  return parseOverrideCookie((await cookies()).get(OVERRIDE_COOKIE)?.value);
}

/** getExperimentDecision with the subject and overrides read off the request. */
export async function getExperimentDecisionForRequest(
  key: string,
  options: Omit<ExperimentLookupOptions, 'overrides'> & { overrides?: Record<string, string> } = {},
): Promise<VariantDecision> {
  const [subjectId, overrides] = await Promise.all([getExperimentSubjectId(), getOwnerOverrides()]);
  return getExperimentDecision(key, subjectId, {
    ...options,
    overrides: options.overrides ?? overrides,
  });
}

/** The same, when the caller only needs the variant id. */
export async function getExperimentVariantForRequest(
  key: string,
  options: ExperimentLookupOptions = {},
): Promise<string> {
  const decision = await getExperimentDecisionForRequest(key, options);
  return decision.variantId;
}
