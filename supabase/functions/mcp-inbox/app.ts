import { INBOX_SURFACE, onInboxSurface, SURFACE_FLAG } from "../mcp-server/inbox-surface.ts";
import { refuseRegion } from "../mcp-server/mail-region.ts";

export type Handler = (req: Request) => Promise<Response>;

/**
 * mcp-server's request handler, loaded as the OAuth-only endpoint. Both flags
 * are on this isolate's globalThis (the edge runtime refuses Deno.env.set) and
 * must be there before the module is evaluated: one turns on every
 * `onInboxSurface()` branch, the other keeps it from listening by itself.
 * Without either, this function would serve the main connector.
 */
export async function loadInboxHandler(
  flags: Record<string, unknown> = globalThis as Record<string, unknown>,
  importer: () => Promise<{ handleRequest?: unknown }> = () => import("../mcp-server/index.ts"),
): Promise<Handler> {
  flags[SURFACE_FLAG] = INBOX_SURFACE;
  flags.MCP_SERVER_NO_LISTEN = "1";
  if (!onInboxSurface() || (globalThis as Record<string, unknown>).MCP_SERVER_NO_LISTEN !== "1") {
    throw new Error("surface flags did not read back");
  }
  const { handleRequest } = await importer();
  if (typeof handleRequest !== "function") throw new Error("mcp-server has no handleRequest");
  return handleRequest as Handler;
}

/** One route. A null handler means the server did not load as this endpoint: answer 500, never serve it. */
export function serveInbox(handler: Handler | null): Handler {
  return (req) => {
    const refused = refuseRegion(req);
    if (refused) return Promise.resolve(refused);
    if (!new URL(req.url).pathname.endsWith("/mcp-inbox/web")) return Promise.resolve(new Response(null, { status: 404 }));
    if (!handler) {
      return Promise.resolve(Response.json(
        { error: "internal_error", error_description: "The service is not available. Try again later." },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      ));
    }
    return handler(req);
  };
}
