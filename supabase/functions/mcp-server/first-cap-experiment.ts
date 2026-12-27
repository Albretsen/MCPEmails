import { type CheckoutLinkIo, experimentSubjectId, hashUnit, pickVariant } from "./checkout-link.ts";

export const FIRST_CAP_EXPERIMENT_KEY = "first_cap_experience";
export type FirstCapArm = "control" | "resume";

export interface FirstCapIo extends Pick<CheckoutLinkIo, "experiment" | "assign"> {
  /** True only for exactly one recorded Free 150-action refusal across all periods. */
  isFirstRefusal(workspaceId: string): Promise<boolean>;
  prior(key: string, subjectId: string): Promise<string | null>;
}

function knownArm(value: string | null): FirstCapArm | null {
  return value === "control" || value === "resume" ? value : null;
}

/**
 * Called for eligible interactive refusals only. A new assignment needs both
 * confirmation that THIS call wrote the first refusal of the period and a
 * lifetime check. A failed write, a parallel call or a monthly reset must
 * never turn an existing repeater into a new experiment subject.
 *
 * Null keeps the existing response without claiming a control exposure.
 */
export async function firstCapArm(
  workspaceId: string,
  firstRefusalOfPeriod: boolean,
  io: FirstCapIo,
): Promise<FirstCapArm | null> {
  const subject = experimentSubjectId(workspaceId);
  if (!subject) return null;
  const key = FIRST_CAP_EXPERIMENT_KEY;
  try {
    const experiment = await io.experiment(key);
    if (!experiment || experiment.key !== key) return null;
    if (experiment.status === "concluded") return knownArm(experiment.winner_variant_id);
    if (experiment.status !== "running") return null;

    if (!firstRefusalOfPeriod || !await io.isFirstRefusal(workspaceId)) {
      return knownArm(await io.prior(key, subject));
    }

    const variants = experiment.variants;
    if (variants?.length !== 2 || variants[0].id !== "control" || variants[1].id !== "resume") return null;
    const proposed = pickVariant(variants, hashUnit(subject, key));
    // Only the persisted assignment counts, even if it differs from the hash.
    return knownArm(await io.assign(key, subject, proposed));
  } catch {
    console.warn("[mcp-server] first_cap_experience unavailable");
    return null;
  }
}
