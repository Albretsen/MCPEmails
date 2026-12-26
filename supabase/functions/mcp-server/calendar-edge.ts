import { getRollout as readPolicy, rolloutMode } from "./calendar-rollout.ts";
export type { Rollout } from "./calendar-rollout.ts";

export function getRollout(
  db: Parameters<typeof readPolicy>[0],
  workspace: string,
) {
  return readPolicy(
    db,
    workspace,
    Deno.env.get("APP_URL") !== "https://mcpemails.com" ? false : rolloutMode(
      Deno.env.get("APP_URL"),
      Deno.env.get("CALENDAR_CONTACTS_RELEASE"),
    ),
  );
}
