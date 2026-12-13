// MCP API keys: format and hash, identical to what the MCP server checks.
//
// The server (supabase/functions/mcp-server/index.ts, hashApiKey and
// authenticateRequest) accepts "mcpe_" + 64 lowercase hex characters and looks
// the key up by its SHA-256 hex digest. self-host/cli/mcpe.ts mints keys the
// same way. Only the hash and an 8-character prefix are ever stored.

export const KEY_PATTERN = /^mcpe_[0-9a-f]{64}$/;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function generateApiKey(): string {
  return `mcpe_${toHex(crypto.getRandomValues(new Uint8Array(32)))}`;
}

export async function hashApiKey(key: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))));
}

export function keyPrefix(key: string): string {
  return key.slice(0, 8);
}
