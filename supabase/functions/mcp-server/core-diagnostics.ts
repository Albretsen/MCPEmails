// An Edge worker or a self-host process runs a single policy. Install once,
// before the handler and its dependencies, so provider SDK log calls cannot
// accidentally print request arguments, raw exceptions, hosts or tokens.
// Never stringify or spread a caller-supplied value. A fixed label is the
// only information carried forward, including when an error looks like JSON.
const events = new Set([
  "[mcp-server] tools/call", "[mcp-server] tools/list",
  "[mcp-server] tools/call: unhandled_exception",
  "[mcp-server] tools_call_preflight_failed", "[mcp-server] download_link_fetch_failed",
  "[mcp-server] idempotency_claim_failed", "[mcp-server] rate_limit_exceeded",
  "[client-api] startup_failed", "[client-api] beforeunload",
]);

export function safeDiagnostic(value: unknown): string {
  if (typeof value !== "string") return "diagnostic_redacted";
  if (events.has(value)) return value;
  for (const prefix of ["[mcp-server]", "[client-api]", "[outlook-token-refresh]", "[dispatch]"]) {
    if (value.startsWith(prefix)) return prefix + " diagnostic_redacted";
  }
  return "diagnostic_redacted";
}

export function restrictDiagnostics(sink: Pick<Console, "log" | "info" | "debug" | "warn" | "error" | "trace">): void {
  for (const level of ["log", "info", "debug", "warn", "error", "trace"] as const) {
    if (typeof sink[level] !== "function") continue;
    const write = sink[level].bind(sink);
    sink[level] = (label?: unknown) => write(safeDiagnostic(label));
  }
}
