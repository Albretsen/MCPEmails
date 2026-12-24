/**
 * The app names the workspace on screen in this header. Without it (builds 11
 * and 14, or nothing chosen yet) the API answers for the oldest one, as before.
 * It only ever selects among live memberships. It grants nothing.
 */
export const workspaceHeader = 'X-MCPEmails-Workspace';

/**
 * The answer when the named workspace is malformed, deleted, or no longer this
 * person's. No other mobile answer uses it, and it is neither 401 nor 403:
 * those sign the phone out. The app goes back to the default workspace.
 */
export const workspaceUnavailable = 412;
