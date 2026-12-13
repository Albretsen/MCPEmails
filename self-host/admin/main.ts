// Entry point: wires configuration, the database client, the brand assets and
// the maintenance job, then serves the admin.

import { decryptStoredToken, encryptForStorage } from "../../supabase/functions/mcp-server/storage-crypto.ts";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { Maintenance } from "./maintenance.ts";
import { createRestClient } from "./rest.ts";
import { createStore } from "./store.ts";

const STATIC_TYPES: Record<string, string> = {
  "app.css": "text/css; charset=utf-8",
  "app.js": "text/javascript; charset=utf-8",
  "fonts/Geist-Latin.woff2": "font/woff2",
  "fonts/GeistMono-Latin.woff2": "font/woff2",
  "fonts/OFL.txt": "text/plain; charset=utf-8",
};

const here = (p: string) => new URL(p, import.meta.url);

/** The product's own wordmark and favicon (apps/web/public), read once. */
async function loadBrand() {
  const logo = await Deno.readTextFile(here("../../apps/web/public/logo-wordmark.svg"));
  const favicon = await Deno.readFile(here("../../apps/web/public/favicon.svg"));
  let bin = "";
  for (const b of favicon) bin += String.fromCharCode(b);
  return {
    logoSvg: logo
      .trim()
      .replace("<svg ", '<svg class="logo" role="img" aria-label="MCPEmails" ')
      // The wordmark's canvas is wider than its text; trim it so the badge sits next to it.
      .replace('viewBox="0 0 280 48"', 'viewBox="0 0 186 48"'),
    faviconUrl: `data:image/svg+xml;base64,${btoa(bin)}`,
  };
}

async function selfCheck() {
  // Fails fast on a missing or malformed ENCRYPTION_KEY instead of on the first connect.
  const probe = await encryptForStorage("self-check");
  if ((await decryptStoredToken(probe)) !== "self-check") throw new Error("ENCRYPTION_KEY self-check failed");
}

const config = loadConfig();
if (!config.adminPassword) console.warn("ADMIN_PASSWORD is not set: every request will get 503.");
await selfCheck();

const rest = createRestClient(config.restUrl, config.serviceKey);
const maintenance = new Maintenance(rest, config.activityRetentionDays);
if (config.maintenance) maintenance.start();

const handler = createApp({
  config,
  store: createStore(rest, encryptForStorage),
  maintenance,
  brand: await loadBrand(),
  readStatic: async (path) => {
    const type = STATIC_TYPES[path];
    return type ? { body: await Deno.readFile(here(`./static/${path}`)), type } : null;
  },
});

Deno.serve({ port: config.port }, handler);
