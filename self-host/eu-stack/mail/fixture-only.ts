// Private fixture image only. Never resolve or connect to a caller-selected host.
export * from "./mcp-server/base-guard.ts";
export function connectGuardedTcp(
  { host, port, protocol }: { host: string; port: number; protocol: string },
) {
  if (host !== "fixture.invalid") throw new Error("fixture only");
  if (protocol === "imap" && port === 993) {
    return Deno.connect({ hostname: host, port: 3993 });
  }
  if (protocol === "smtp" && port === 465) {
    return Deno.connect({ hostname: host, port: 3465 });
  }
  throw new Error("fixture only");
}
