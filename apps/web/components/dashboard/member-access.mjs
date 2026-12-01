/**
 * Who can reach which mailbox, and how (MCPE-5).
 *
 * Built from what the dashboard already has, so it shows exactly what the
 * server enforces today:
 *   - a company mailbox is open to every member of the workspace;
 *   - a personal (private) mailbox is open only to the person who connected
 *     it, never to owner or admins;
 *   - a viewer can read (and draft), everyone else can also send.
 * API keys and AI connections can narrow this further, never widen it.
 *
 * `inboxes` are the mailboxes the signed-in person can open (with
 * `ownerUserId` and `visibility`); `hiddenInboxes` are the directory rows an
 * owner or admin gets for other people's personal mailboxes (snake_case, from
 * workspace_inbox_directory). Hidden rows only ever contribute counts.
 * Only mailboxes someone can use are listed (isUsable): a pending or parked
 * mailbox is on the Inboxes page, not in anyone's reach.
 */

/** 'read' or 'send' for a workspace role. */
export function accessForRole(role) {
  return role === 'viewer' ? 'read' : 'send';
}

export function isCompany(inbox) {
  return inbox?.visibility !== 'private';
}

/**
 * Can anyone use this mailbox right now? Not one still being connected
 * ('pending': no working login yet) and not one parked over the plan's inbox
 * cap. A mailbox whose login is failing ('error') is still listed: it is
 * connected and the Inboxes page asks for a reconnect.
 */
export function isUsable(inbox) {
  return Boolean(inbox) && inbox.parked !== true && inbox.status !== 'pending';
}

/** Company mailboxes a member can use, sorted by address. */
export function companyMailboxes(inboxes) {
  return (inboxes ?? [])
    .filter((i) => isCompany(i) && isUsable(i))
    .map((i) => ({ id: i.id, email: i.address ?? i.email_address ?? '', name: i.displayName ?? i.display_name ?? null }))
    .sort((a, b) => a.email.localeCompare(b.email));
}

/** userId -> number of personal mailboxes they connected (visible + hidden). */
export function personalCounts(inboxes, hiddenInboxes) {
  const counts = new Map();
  const add = (owner) => {
    if (!owner) return;
    counts.set(owner, (counts.get(owner) ?? 0) + 1);
  };
  for (const i of inboxes ?? []) if (!isCompany(i)) add(i.ownerUserId ?? i.owner_user_id);
  // Hidden rows are, by definition, someone else's personal mailbox.
  for (const h of hiddenInboxes ?? []) add(h?.ownerUserId ?? h?.owner_user_id);
  return counts;
}

/**
 * Everything one person can reach: each company mailbox at their access,
 * plus how many personal mailboxes of their own they have.
 */
export function reachForMember(member, inboxes, hiddenInboxes) {
  const access = accessForRole(member?.role);
  const company = companyMailboxes(inboxes).map((m) => ({ ...m, access }));
  const personalCount = personalCounts(inboxes, hiddenInboxes).get(member?.userId) ?? 0;
  return { access, company, personalCount };
}

/** For one company mailbox: who can send from it and who can only read it. */
export function whoCanReach(members) {
  const send = [];
  const read = [];
  for (const m of members ?? []) (accessForRole(m.role) === 'send' ? send : read).push(m);
  const byName = (a, b) => (a.displayName || a.email || '').localeCompare(b.displayName || b.email || '');
  return { send: send.sort(byName), read: read.sort(byName) };
}

/** The signed-in person's own view: their personal mailboxes and what is shared with them. */
export function myReach(currentUserId, role, inboxes) {
  const access = accessForRole(role);
  const own = (inboxes ?? [])
    .filter((i) => !isCompany(i) && isUsable(i) && (i.ownerUserId ?? i.owner_user_id) === currentUserId)
    .map((i) => ({ id: i.id, email: i.address ?? i.email_address ?? '', access }))
    .sort((a, b) => a.email.localeCompare(b.email));
  const shared = companyMailboxes(inboxes).map((m) => ({ ...m, access }));
  return { access, own, shared };
}

/** Members who can be made owner: everyone but the owner and viewers. */
export function ownershipCandidates(members, currentUserId) {
  return (members ?? []).filter((m) => m.userId !== currentUserId && m.role !== 'owner' && m.role !== 'viewer');
}
