// Runs the automations (POST /triage-dispatch, called every minute by pg_cron)
// with mcp-server's code, in workers of its own.
//
// Why: the runtime gives a worker 2 seconds of CPU in total, for every request
// it serves. In mcp-server the automations shared that with live tool calls. On
// 2026-12-26, 97 of the 101 workers killed for CPU in eight hours were running
// both. A kill stops up to ten rules at once and shuts their mailboxes until the
// lease is reclaimed, so rules ran up to 45 minutes late.
//
// Deploying mcp-server does not update this function. The deploy workflow
// deploys both; from the CLI, deploy this one too.

import { loadAutomationHandler, serveAutomations } from "./app.ts";

Deno.serve(serveAutomations(await loadAutomationHandler()));
