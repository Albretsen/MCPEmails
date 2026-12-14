// A private staging shortcut, never a mailbox operation or an approval.
// No registry entry, user-supplied URL, token, return path or provider call.
const ORIGIN = "https://staging.mcpemails.com";
const PROJECT = "https://wwsstwvvkjfqmuuasecu.supabase.co";
const CHECKS = ["threads", "labels", "search"] as const;
const TASKS = [...CHECKS, "create"] as const;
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

// This exchanges only a pending request and a one-use, dashboard-approved
// count. The assistant never receives Google credentials, mail or a write task.
export const checkTool = {
  name: "gmail_agent_check",
  title: "Request a Gmail staging count",
  description:
    "Start one review with task (threads, labels or search). Show the owner the exact review_url including its fragment. Stop and wait for the owner to act and tell you to continue. Then use request_id alone to collect the one-time result. Never open the link yourself, poll in the background or automatically retry. Pending means wait. Denied means stop.",
  requiredScope: reviewLinkTool.requiredScope,
  annotations: {
    readOnlyHint: false,
    destructiveHint: true, // Polling consumes a shared result.
    idempotentHint: false,
    openWorldHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {
      task: { type: "string", enum: CHECKS },
      request_id: { type: "string", pattern: UUID.source },
    },
    minProperties: 1,
    maxProperties: 1,
    additionalProperties: false,
  },
};

type CheckRpc = (
  name: "gmail_stage_start" | "gmail_stage_poll",
  args: { p_key: string; p_task: string } | {
    p_key: string;
    p_request: string;
  },
) => PromiseLike<{ data: unknown; error: unknown }>;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function countResult(value: unknown) {
  if (
    !record(value) || !Object.hasOwn(value, "status") ||
    !Object.hasOwn(value, "task")
  ) return null;
  const task = CHECKS.find((t) => t === value.task);
  if (!task) return null;
  const { status, count } = value;
  const fields = Object.keys(value).length;
  if (fields === 2 && (status === "pending" || status === "denied")) {
    return { status, task };
  }
  if (
    fields === 3 && status === "shared" && Object.hasOwn(value, "count") &&
    typeof count === "number" && Number.isSafeInteger(count) && count >= 0
  ) return { status, task, count };
  return null;
}

// Invalid arguments are protocol errors. Missing, expired, consumed, malformed
// and failed RPC responses share one opaque tool error. Never repeat a call.
export async function runGmailCheck(args: unknown, key: string, rpc: CheckRpc) {
  if (!record(args) || Object.keys(args).length !== 1) return null;
  const task = Object.hasOwn(args, "task")
    ? CHECKS.find((t) => t === args.task)
    : undefined;
  const request = Object.hasOwn(args, "request_id")
    ? args.request_id
    : undefined;
  const unavailable = {
    isError: true,
    content: [{
      type: "text",
      text: "Review unavailable. Stop without retrying.",
    }],
  };
  const reply = (value: object) => ({
    content: [{ type: "text", text: JSON.stringify(value) }],
  });
  try {
    if (task) {
      const { data, error } = await rpc("gmail_stage_start", {
        p_key: key,
        p_task: task,
      });
      if (error || typeof data !== "string" || !UUID.test(data)) {
        return unavailable;
      }
      return reply({
        request_id: data,
        review_url: reviewLink({ task }) + "#request=" + data,
        status: "pending",
      });
    }
    if (typeof request !== "string" || !UUID.test(request)) return null;
    const { data, error } = await rpc("gmail_stage_poll", {
      p_key: key,
      p_request: request,
    });
    const result = !error && countResult(data);
    return result ? reply(result) : unavailable;
  } catch {
    return unavailable;
  }
}
