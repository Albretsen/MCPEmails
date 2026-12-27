/**
 * How each permission is shown on the consent screen (/authorize).
 *
 * The page decides on the server which scopes to offer and sends their ids with
 * the icon and flags below. The words are looked up in the browser, because the
 * screen follows the visitor's language there: `authorize.scopes.<key>.title`
 * and `.desc` in messages/<locale>/auth.json, with the key from scopeTextKey().
 *
 * The `desc` texts name the tools `tools/list` actually advertises, because a
 * consent screen that names a tool the client never shows is unverifiable: the
 * human is asked to trust a list they cannot check against their own client.
 * Kept in sync with TOOL_REGISTRY in supabase/functions/mcp-server/index.ts
 * (scope-display.test.mjs checks every name, in every language).
 * Scope assignments did not change when the read/write split shipped
 * (2026-09-09), only the tool names the actions live under.
 */
export const SCOPE_DISPLAY = {
  'read:email':      { icon: 'inbox',  required: false, destructive: false },
  'search:email':    { icon: 'search', required: false, destructive: false },
  // email_organize's flag and archive actions are manage:folders, not
  // send:email. They were remapped in the 2026-07-28 scope bugfix and the
  // description still claimed them for two months afterwards. What send:email
  // really grants is mail leaving the mailbox, plus the From-line identity that
  // signature_set writes.
  'send:email':      { icon: 'mail',   required: false, destructive: false },
  'manage:folders':  { icon: 'menu',   required: false, destructive: false },
  'delete:email':    { icon: 'trash',  required: false, destructive: true },
  'manage:drafts':   { icon: 'copy',   required: false, destructive: false },
  'manage:contacts': { icon: 'users',  required: false, destructive: false },
  'schedule:email':  { icon: 'bell',   required: false, destructive: false },
  // Not marked destructive: an automation can never delete mail, and the two
  // actions that leave the mailbox (forward, draft_reply) are approval-gated or
  // produce a draft. It is still a standing, unattended capability rather than
  // a one-off call, which is what the description has to make plain.
  'manage:automations': { icon: 'zap', required: false, destructive: false },
};

/** The icon and flags of a scope we have no entry for. The screen shows its raw id. */
export const UNKNOWN_SCOPE = { icon: 'key', required: false, destructive: false };

/**
 * The message key of a scope ('read:email' -> 'read_email'), or null for one we
 * have no text for, which the screen then names by its raw id.
 */
export function scopeTextKey(scope) {
  return Object.hasOwn(SCOPE_DISPLAY, scope) ? scope.replace(':', '_') : null;
}
