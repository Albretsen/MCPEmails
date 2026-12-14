// Test image only. No arbitrary TCP destination, including private addresses.
// All other exports come from the unchanged shared validation library.
export * from "./mcp-server/base-guard.ts";
export function connectGuardedTcp(
  { host, port, protocol }: { host: string; port: number; protocol: string },
) {
  if (host !== "fixture.invalid" || port !== 993 || protocol !== "imap") {
    throw new Error("fixture only");
  }
  return Deno.connect({ hostname: "127.0.0.1", port: 1993 });
}
