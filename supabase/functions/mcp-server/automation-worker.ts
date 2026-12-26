// How many automation rules one worker of the mcp-automations function starts.
//
// A worker is killed at 2,000 ms of CPU, counted over its whole life, and every
// rule in flight dies with it. pg_cron's twelve calls usually land on the same
// worker. Measured 2026-12-24/25, when automations had workers to themselves: a
// rule costs about 9 ms, half of the workers ran 145 rules or more without
// trouble, and three quarters of the killed ones had finished 192 or more. The
// enabled rules need about 112 runs a minute, so 170 still leaves room to catch
// up. By then the runtime has stopped sending the worker new calls, and the next
// minute's go to a fresh one.
export const MAX_RULES_PER_WORKER = 170;

/** Set on globalThis by mcp-automations before it imports mcp-server. */
export const AUTOMATION_WORKER_FLAG = "MCP_AUTOMATION_WORKER";

export interface RuleQuota {
  /** False once this worker has started its share. */
  take(): boolean;
  /** Gives one back: nothing was due after all. */
  giveBack(): void;
}

export function ruleQuota(limit: number): RuleQuota {
  let started = 0;
  return {
    take: () => started < limit && ++started > 0,
    giveBack: () => {
      started--;
    },
  };
}

const workerQuota = ruleQuota(MAX_RULES_PER_WORKER);

/** One count for the whole isolate, or undefined (no limit) outside mcp-automations. */
export function automationWorkerQuota(): RuleQuota | undefined {
  return (globalThis as Record<string, unknown>)[AUTOMATION_WORKER_FLAG] === true ? workerQuota : undefined;
}
