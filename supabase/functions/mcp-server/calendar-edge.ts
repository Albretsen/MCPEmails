import { getRollout as readPolicy } from "./calendar-rollout.ts";
export type { Rollout } from "./calendar-rollout.ts";

export function getRollout(
  db: Parameters<typeof readPolicy>[0],
  workspace: string,
) {
  return readPolicy(
    db,
    workspace,
    Deno.env.get("APP_URL") === "https://mcpemails.com",
  );
}
