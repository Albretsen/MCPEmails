/**
 * Who has newsletters. One database row (`newsletter_rollout`), read on every
 * use and never cached, so both off switches work at once and without a
 * release: `enabled` for everyone, `blocked_workspace_ids` for one customer.
 *
 * Unlike Calendar there is no environment variable to set: moving to production
 * is the migration plus one UPDATE. A missing table or a failed read means off.
 *
 * Pure: shared by the web app and the MCP server.
 */
import { isPlatformId, type PlatformId } from "./contract.ts";

export interface NewsletterPolicy {
  enabled: boolean;
  /** Platforms this workspace may connect. */
  platforms: PlatformId[];
  /** False: every account is drafts only, whatever the customer picked. */
  scheduling: boolean;
  /** Whether `newsletter_unsubscribe` exists. */
  removals: boolean;
  /** Whether ChatGPT is shown the tools. */
  chatgpt: boolean;
}

export const NEWSLETTERS_OFF: NewsletterPolicy = {
  enabled: false, platforms: [], scheduling: false, removals: false, chatgpt: false,
};

const has = (ids: unknown, workspace: string) => Array.isArray(ids) && ids.includes(workspace);

/** The practice platform sends nothing. It is for staging and tests, so production refuses it even if the row lists it. */
export function practiceAllowed(appUrl: string | undefined): boolean {
  if (!appUrl) return false;
  try {
    const url = new URL(appUrl);
    return url.origin === "https://staging.mcpemails.com" ||
      (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && ["http:", "https:"].includes(url.protocol));
  } catch {
    return false;
  }
}

export function newsletterPolicy(row: unknown, workspace: string, appUrl: string | undefined): NewsletterPolicy {
  const data = row as Record<string, unknown> | null;
  if (!data || !workspace || data.enabled !== true || has(data.blocked_workspace_ids, workspace)) return NEWSLETTERS_OFF;
  // NULL means everyone. Anything else must name the workspace.
  if (data.workspace_ids !== null && !has(data.workspace_ids, workspace)) return NEWSLETTERS_OFF;
  const platforms = (Array.isArray(data.platforms) ? data.platforms : []).filter(isPlatformId)
    .filter((p) => p !== "practice" || practiceAllowed(appUrl));
  return {
    enabled: true,
    platforms,
    scheduling: data.scheduling === true,
    removals: data.removals === true,
    chatgpt: data.chatgpt === true,
  };
}

// Supabase's generated client types differ between the web app and Deno, so
// this names only the one read it makes.
type PolicyRead = {
  select(columns: string): { eq(key: string, value: boolean): { maybeSingle(): PromiseLike<{ data: unknown; error: unknown }> } };
};

export async function readNewsletterPolicy(
  db: { from(table: "newsletter_rollout"): unknown },
  workspace: string,
  appUrl: string | undefined,
): Promise<NewsletterPolicy> {
  try {
    const { data, error } = await (db.from("newsletter_rollout") as PolicyRead).select("*").eq("id", true).maybeSingle();
    if (!error) return newsletterPolicy(data, workspace, appUrl);
  } catch {
    // A failed read is a closed door. Ordinary email never depends on it.
  }
  return NEWSLETTERS_OFF;
}
