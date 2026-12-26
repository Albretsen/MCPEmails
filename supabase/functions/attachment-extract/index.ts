import { refuseRegion } from "../mcp-server/mail-region.ts";
// attachment-extract entry point. The handler lives in handler.ts so tests can
// drive it without binding a port; see that file for what this function does.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { handle } from "./handler.ts";

Deno.serve((req) => refuseRegion(req) ?? handle(req));
