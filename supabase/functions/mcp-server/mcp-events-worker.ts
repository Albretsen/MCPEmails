// Leases are item-specific. A failed request never acknowledges the rest
// of a burst. A retry keeps its event ID but signs again at send time.
import { decryptStoredToken } from "./storage-crypto.ts";
import { sendEvent, validSecret } from "./mcp-events-transport.ts";

interface Lease {
  subscription_id: string;
  api_key_id: string;
  workspace_id: string;
  inbox_id: string;
  item_id: string;
  message_id: string;
  created_at: string;
  lease_token: string;
  callback: string;
  previous_callback: string | null;
  expires_at: string;
}

export async function dispatchEvents(
  rpc: (name: string, args: Record<string, unknown>) => Promise<unknown>,
  permitted: (row: Lease) => Promise<boolean>,
  send = sendEvent,
  decrypt = decryptStoredToken,
) {
  const rows = await rpc("lease_mcp_events", { p_limit: 10 }) as Lease[];
  async function deliver(row: Lease) {
    const lease = { p_item_id: row.item_id, p_lease_token: row.lease_token };
    const open = async (ciphertext: string) => {
      const value = JSON.parse(await decrypt(ciphertext));
      if (value.id !== row.subscription_id || typeof value.url !== "string" || !validSecret(value.secret)) {
        throw new Error("Invalid subscription");
      }
      return value as { url: string; secret: string };
    };
    let status = 0;
    try {
      const destination = await open(row.callback);
      const old = row.previous_callback ? await open(row.previous_callback) : null;
      if (!await permitted(row)) {
        // A failed permission read also fails closed. Never send on stale grants.
        status = 0;
      } else if (await rpc("mcp_event_active", lease) === true && Date.parse(row.expires_at) > Date.now()) {
        status = await send(destination.url, destination.secret, row.subscription_id, {
          eventId: "evt_" + row.item_id,
          name: "email.received",
          timestamp: new Date(row.created_at).toISOString(),
          data: { inbox_id: row.inbox_id, message_id: row.message_id },
          cursor: null,
        }, old?.url === destination.url ? old.secret : undefined);
      }
    } catch {
      // Neither callback URLs nor provider errors belong in logs.
      status = 0;
    }
    await rpc("finish_mcp_event", { ...lease, p_status: status });
    return status >= 200 && status < 300;
  }
  // Within this lease batch, keep a single request in flight per subscription.
  // Even a failed finish RPC must not suppress the next item.
  const tails = new Map<string, Promise<boolean>>();
  const outcomes = await Promise.allSettled(rows.map(row => {
    const previous = tails.get(row.subscription_id);
    const run = () => deliver(row);
    const task = previous ? previous.then(run, run) : run();
    tails.set(row.subscription_id, task);
    return task;
  }));
  const failed = outcomes.filter(o => o.status === "rejected" || !o.value).length;
  if (rows.length) console.info("[mcp-events] deliveries", { attempted: rows.length, failed });
}
