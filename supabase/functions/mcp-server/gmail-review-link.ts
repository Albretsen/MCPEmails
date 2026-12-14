// A private staging shortcut, never a mailbox operation or an approval.
// No registry entry, user-supplied URL, token, return path or provider call.
const ORIGIN = "https://staging.mcpemails.com";
const PROJECT = "https://wwsstwvvkjfqmuuasecu.supabase.co";
const TASKS = ["threads", "labels", "search", "create"] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const reviewLinkTool = {
  name: "gmail_agent_review_link",
  title: "Open Gmail staging review",
  description:
    "Return a link for the staging owner to review one Gmail verification task. Nothing runs here. The owner must sign in and confirm in the dashboard.",
  requiredScope: "review:gmail-staging" as const,
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  inputSchema: {
    type: "object",
    properties: { task: { type: "string", enum: TASKS } },
    required: ["task"],
    additionalProperties: false,
  },
};

type AuthenticatedKey = {
  id: string;
  workspace_id: string;
  created_by?: string | null;
  deleted_at: string | null;
  expires_at: string | null;
  scopes: string[];
};
type Deployment = {
  stagingAllowed: boolean;
  projectUrl: string;
  env: (name: string) => string | undefined;
};
type VerifiedOwner = {
  id: string;
  email?: string;
  email_confirmed_at?: string;
};

// Re-evaluate on both listing and call. No caller-controlled metadata or
// connector name can choose the deployment, key, identity or workspace.
export async function canReviewGmail(
  key: AuthenticatedKey,
  deployment: Deployment,
  verifyOwner: (
    workspaceId: string,
    userId: string,
  ) => Promise<VerifiedOwner | null>,
): Promise<boolean> {
  try {
    const { stagingAllowed, projectUrl, env } = deployment;
    if (
      !stagingAllowed || projectUrl !== PROJECT ||
      env("APP_ENV") !== "staging" ||
      env("APP_URL") !== ORIGIN || env("GMAIL_AGENT_STAGING_ENABLED") !== "true"
    ) return false;
    const id = env("GMAIL_AGENT_STAGING_USER_ID");
    const keyId = env("GMAIL_AGENT_STAGING_KEY_ID");
    const email = env("GMAIL_AGENT_STAGING_EMAIL")?.trim().toLowerCase();
    if (
      !id || !keyId || !email || !UUID.test(id) || !UUID.test(keyId) ||
      key.created_by !== id || key.id !== keyId ||
      !UUID.test(key.workspace_id) ||
      key.deleted_at !== null ||
      (key.expires_at !== null && !(Date.parse(key.expires_at) > Date.now())) ||
      !Array.isArray(key.scopes) ||
      key.scopes.length !== 1 || key.scopes[0] !== reviewLinkTool.requiredScope
    ) return false;
    const owner = await verifyOwner(key.workspace_id, id);
    return owner?.id === id && !!owner.email_confirmed_at &&
      owner.email?.toLowerCase() === email;
  } catch {
    return false;
  }
}

export function reviewLink(args: unknown): string | null {
  if (
    !args || typeof args !== "object" || Array.isArray(args) ||
    Object.keys(args).length !== 1 || !Object.hasOwn(args, "task")
  ) return null;
  const task = TASKS.find((value) =>
    value === (args as Record<string, unknown>).task
  );
  return task ? ORIGIN + "/dashboard/gmail-agent?task=" + task : null;
}
