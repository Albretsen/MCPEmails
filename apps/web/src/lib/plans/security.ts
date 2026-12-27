import { PLANS, type PlanId } from '../stripe/plans.ts';

// "solo" and "pro" are sold as Pro and Business, respectively. Use the
// catalogue's order and ids, including for the existing pricing comparison.
export const securityPlans = Object.values(PLANS).map(({ id }) => id);

function availability(included: (id: PlanId) => boolean) {
  return Object.fromEntries(securityPlans.map(id => [id, included(id)])) as Record<PlanId, boolean>;
}

// Consent scopes (oauth/consent-presets.ts), per-inbox review (PATCH
// /api/inboxes/[id]) and the audit log (GET /api/security/audit-log) are
// role/permission checks on every tier. The legacy auditLogEnabled field
// does not gate that route. The hosted DPA applies with the Terms (§1).
const everyPlan = availability(() => true);

export const securityControls = {
  read: everyPlan,
  deletion: everyPlan,
  approval: everyPlan,
  audit: everyPlan,
  dpa: everyPlan,
  // Another person approving company sends requires a seat AND an admin
  // role. A personal mailbox's owner still decides its own sends.
  team: availability(id => {
    const { teamRolesEnabled, maxMembers } = PLANS[id].limits;
    return teamRolesEnabled && maxMembers > 1;
  }),
};
