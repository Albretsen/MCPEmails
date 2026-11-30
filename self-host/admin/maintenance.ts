// Hourly housekeeping. The hosted product runs these from pg_cron, which the
// self-host database does not have (see the comments above
// purge_outbound_send_events() and purge_send_history() in
// self-host/db/00-schema.sql):
//
//   - delete activity_log rows older than the retention window;
//   - purge_outbound_send_events(): drop expired abuse-brake events;
//   - purge_send_history(): clear stored message bodies of finished sends and
//     decided approvals, drop expired idempotency keys and bulk plans.

import type { RestClient } from "./rest.ts";
import { SEED_WORKSPACE_ID } from "./store.ts";

export interface MaintenanceRun {
  at: string;
  ok: boolean;
  purgedActivity: number;
  error?: string;
}

export class Maintenance {
  last: MaintenanceRun | null = null;

  constructor(private rest: RestClient, private retentionDays: number, private now: () => number = Date.now) {}

  async run(): Promise<MaintenanceRun> {
    const at = new Date(this.now()).toISOString();
    try {
      const cutoff = new Date(this.now() - this.retentionDays * 86_400_000).toISOString();
      const purgedActivity = await this.rest.deleteCounting(
        `activity_log?workspace_id=eq.${SEED_WORKSPACE_ID}&created_at=lt.${cutoff}`,
      );
      await this.rest.request("rpc/purge_outbound_send_events", { method: "POST", body: "{}" });
      await this.rest.request("rpc/purge_send_history", { method: "POST", body: "{}" });
      this.last = { at, ok: true, purgedActivity };
    } catch (e) {
      console.error("maintenance failed:", e);
      this.last = { at, ok: false, purgedActivity: 0, error: (e as Error).message };
    }
    return this.last;
  }

  /** First run a minute after start (the stack is still coming up), then hourly. */
  start(): void {
    setTimeout(() => this.run(), 60_000);
    setInterval(() => this.run(), 3_600_000);
  }
}
