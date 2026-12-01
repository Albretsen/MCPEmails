/**
 * Who can reach which mailbox, and how (MCPE-3, MCPE-4, MCPE-5).
 *
 * Built from what the dashboard page already loads, so it shows exactly what
 * the server enforces (migration 20261201220000_mailbox_access_read_send):
 *   - a company mailbox is shared with everyone (`everyoneAccess` 'read' or
 *     'send') or with chosen people (`everyoneAccess` null), and a person's
 *     own row (`grants`) overrides the everyone level both ways;
 *   - "can read" includes drafting; "can send" is everything;
 *   - a personal mailbox is open only to the person who connected it, never
 *     to owner or admins, who only ever see a count per person.
 * API keys and AI connections can narrow this further, never widen it.
 *
 * `mailboxAccess` is workspace.mailboxAccess from the page:
 *   [{ id, email, name, ownerUserId, myAccess, everyoneAccess,
 *      grants: [{ userId, access }] | null }]   (company mailboxes only;
 *   grants are null for anyone but owner/admin).
 * `personalCounts` is { userId: number }.
 * A parked mailbox is in nobody's reach and is not listed. A company mailbox
 * still being connected ('pending') IS listed, marked `pending: true`, so
 * owners and admins can set who gets it before it connects, and the Members
 * page agrees with the Inboxes page, which lists it too (isListed).
 */

export const ACCESS_LEVELS = ['read', 'send'];

const isLevel = (v) => v === 'read' || v === 'send';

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

/**
 * May this person disconnect, reconnect or change the settings of this
 * mailbox? The server's rule (canManageMailbox, lib/workspace/roles.ts):
 * a company mailbox is managed by owner and admin only, whatever access a
 * member has; a personal mailbox only by the person who connected it.
 */
export function managesMailbox(inbox, userRole, currentUserId) {
  if (!inbox || !(userRole === 'owner' || userRole === 'admin' || userRole === 'member')) return false;
  if (inbox.visibility === 'private') {
    const owner = inbox.ownerUserId ?? inbox.owner_user_id ?? null;
    return Boolean(currentUserId) && owner === currentUserId;
  }
  return userRole === 'owner' || userRole === 'admin';
}

/**
 * Is this company mailbox listed on the Members page? Everything but a parked
 * one: a pending mailbox is listed with a pending label (isPending).
 */
export function isListed(inbox) {
  return Boolean(inbox) && inbox.parked !== true;
}

export function isPending(inbox) {
  return inbox?.status === 'pending';
}

/** The person's own row on a mailbox, or null. */
export function grantFor(mailbox, userId) {
  const row = (mailbox?.grants ?? []).find((g) => g.userId === userId);
  return row && isLevel(row.access) ? row.access : null;
}

/** 'read' | 'send' | null: their own row, else the everyone level. */
export function effectiveAccess(mailbox, userId) {
  return grantFor(mailbox, userId) ?? (isLevel(mailbox?.everyoneAccess) ? mailbox.everyoneAccess : null);
}

/**
 * The company mailboxes, sorted by address. Falls back to the company
 * mailboxes in `inboxes` (every member can send) when the page did not load
 * the access list.
 */
export function companyMailboxes(mailboxAccess, inboxes = []) {
  const list = Array.isArray(mailboxAccess)
    ? mailboxAccess
    : (inboxes ?? []).filter(isCompany).map((i) => ({
        id: i.id,
        email: i.address ?? i.email_address ?? '',
        name: i.displayName ?? i.display_name ?? null,
        ownerUserId: i.ownerUserId ?? null,
        status: i.status,
        parked: i.parked,
        myAccess: 'send',
        everyoneAccess: 'send',
        grants: [],
      }));
  return list
    .filter(isListed)
    .map((m) => ({ ...m, pending: isPending(m) }))
    .sort((a, b) => (a.email ?? '').localeCompare(b.email ?? ''));
}

/** userId -> personal mailbox count, as a Map. */
export function personalCountMap(personalCounts) {
  return new Map(Object.entries(personalCounts ?? {}).filter(([, n]) => typeof n === 'number'));
}

/** Total personal mailboxes in the workspace (everyone's). */
export function personalTotal(personalCounts) {
  let total = 0;
  for (const n of personalCountMap(personalCounts).values()) total += n;
  return total;
}

/** Everything one person can reach: company mailboxes at their level, and a count of personal ones. */
export function reachForMember(member, mailboxAccess, personalCounts) {
  const company = companyMailboxes(mailboxAccess)
    .map((m) => ({ id: m.id, email: m.email, pending: m.pending === true, access: effectiveAccess(m, member?.userId) }))
    .filter((m) => m.access);
  const personalCount = personalCountMap(personalCounts).get(member?.userId) ?? 0;
  return { company, personalCount };
}

const byName = (a, b) => (a.displayName || a.email || '').localeCompare(b.displayName || b.email || '');

/**
 * How many members a company mailbox shared with everyone treats differently
 * from everyone: their own row gives another level than the everyone level
 * ("Everyone can send, 1 exception"). Zero when it is shared with chosen
 * people, where every row is the rule rather than an exception.
 */
export function exceptionCount(mailbox, members) {
  const everyone = isLevel(mailbox?.everyoneAccess) ? mailbox.everyoneAccess : null;
  if (!everyone) return 0;
  let n = 0;
  for (const m of members ?? []) {
    const own = grantFor(mailbox, m.userId);
    if (own && own !== everyone) n += 1;
  }
  return n;
}

/** For one company mailbox: who can send from it and who can only read it. */
export function whoCanReach(mailbox, members) {
  const send = [];
  const read = [];
  for (const m of members ?? []) {
    const level = effectiveAccess(mailbox, m.userId);
    if (level === 'send') send.push(m);
    else if (level === 'read') read.push(m);
  }
  return { send: send.sort(byName), read: read.sort(byName) };
}

/**
 * The signed-in person's own view: their personal mailboxes and the company
 * ones they can open, at their level (`myInboxAccess`: { inboxId: level }).
 */
export function myReach(currentUserId, inboxes, myInboxAccess) {
  const levelOf = (id) => (isLevel(myInboxAccess?.[id]) ? myInboxAccess[id] : 'send');
  const own = (inboxes ?? [])
    .filter((i) => !isCompany(i) && isUsable(i) && (i.ownerUserId ?? i.owner_user_id) === currentUserId)
    .map((i) => ({ id: i.id, email: i.address ?? i.email_address ?? '', access: 'send' }))
    .sort((a, b) => a.email.localeCompare(b.email));
  const shared = (inboxes ?? [])
    .filter((i) => isCompany(i) && isListed(i))
    .map((i) => ({ id: i.id, email: i.address ?? i.email_address ?? '', pending: isPending(i), access: levelOf(i.id) }))
    .sort((a, b) => a.email.localeCompare(b.email));
  return { own, shared };
}

/** Members who can be made owner: everyone but the current owner. */
export function ownershipCandidates(members, currentUserId) {
  return (members ?? []).filter((m) => m.userId !== currentUserId && m.role !== 'owner');
}

// ---------------------------------------------------------------------------
// The access dialog (owner/admin): a draft and the PUT payload it saves.
// ---------------------------------------------------------------------------

/** The dialog's starting state: the everyone level and each member's current level. */
export function accessDraft(mailbox, members) {
  const levels = {};
  for (const m of members ?? []) levels[m.userId] = effectiveAccess(mailbox, m.userId);
  return { everyone: isLevel(mailbox?.everyoneAccess) ? mailbox.everyoneAccess : null, levels };
}

/**
 * The "Shared with" choice changed. People who followed the old everyone
 * level (or had none) follow the new one; anyone set apart keeps their level.
 * Switching to chosen people keeps everyone's current level, so nobody loses
 * access until the admin says so.
 */
export function withEveryone(draft, everyone) {
  const next = isLevel(everyone) ? everyone : null;
  const levels = { ...draft.levels };
  if (next) {
    for (const [userId, level] of Object.entries(levels)) {
      if (level === null || level === draft.everyone) levels[userId] = next;
    }
  }
  return { everyone: next, levels };
}

/**
 * The body for PUT /api/inboxes/[id]/access: only what changed.
 * A person whose level equals the everyone level needs no row of their own.
 * Returns null when nothing changed.
 */
export function accessPayload(mailbox, draft) {
  const body = {};
  const before = isLevel(mailbox?.everyoneAccess) ? mailbox.everyoneAccess : null;
  if (draft.everyone !== before) body.everyone_access = draft.everyone;
  const grants = [];
  for (const [userId, level] of Object.entries(draft.levels ?? {})) {
    const wanted = !isLevel(level) || level === draft.everyone ? null : level;
    if (wanted !== grantFor(mailbox, userId)) grants.push({ user_id: userId, access: wanted });
  }
  if (grants.length) body.grants = grants;
  return Object.keys(body).length ? body : null;
}

/** The mailbox as saved, from the PUT answer. */
export function applySavedAccess(mailbox, saved, currentUserId) {
  const next = {
    ...mailbox,
    everyoneAccess: isLevel(saved?.everyone_access) ? saved.everyone_access : null,
    grants: (saved?.grants ?? [])
      .filter((g) => typeof g?.user_id === 'string' && isLevel(g.access))
      .map((g) => ({ userId: g.user_id, access: g.access })),
  };
  next.myAccess = effectiveAccess(next, currentUserId);
  return next;
}
