// The OAuth-only MCP endpoint behind https://inbox.mcpemails.com/mcp: the same
// server as mcp-server, in its own isolates, with its surface flag set. What
// the flag changes is described in ../mcp-server/inbox-surface.ts. Deploying
// mcp-server does not update this function, and the other way round.

import { loadInboxHandler, serveInbox } from "./app.ts";
import { mailRegion } from "../mcp-server/mail-region.ts";

const handler = mailRegion.allowed
  ? await loadInboxHandler().catch((error) => {
    console.error("[mcp-inbox] startup_failed", { error: error instanceof Error ? error.message : String(error) });
    return null;
  })
  : null;

Deno.serve(serveInbox(handler));
