import { AUTOMATION_WORKER_FLAG } from "../mcp-server/automation-worker.ts";
import { refuseRegion } from "../mcp-server/mail-region.ts";

export type Handler = (req: Request) => Promise<Response>;

/**
 * mcp-server's request handler, loaded as the automations worker. Both flags are
 * on this isolate's globalThis (the edge runtime refuses Deno.env.set) and must
 * be there before the module is evaluated: one turns on the per-worker rule
 * limit, the other keeps mcp-server from listening by itself.
 */
export async function loadAutomationHandler(
  importer: () => Promise<{ handleRequest?: unknown }> = () => import("../mcp-server/index.ts"),
): Promise<Handler> {
  const flags = globalThis as Record<string, unknown>;
  flags[AUTOMATION_WORKER_FLAG] = true;
  flags.MCP_SERVER_NO_LISTEN = "1";
  const { handleRequest } = await importer();
  if (typeof handleRequest !== "function") throw new Error("mcp-server has no handleRequest");
  return handleRequest as Handler;
}

/** One route. mcp-server checks the method and the dispatch secret. */
export function serveAutomations(handler: Handler): Handler {
  return (req) => {
    const refused = refuseRegion(req);
    if (refused) return Promise.resolve(refused);
    if (!new URL(req.url).pathname.endsWith("/mcp-automations/triage-dispatch")) {
      return Promise.resolve(new Response(null, { status: 404 }));
    }
    return handler(req);
  };
}
