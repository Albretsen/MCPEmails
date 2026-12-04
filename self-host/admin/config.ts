// Runtime configuration, read once from the environment.

import { type Locale, LOCALES } from "./i18n.ts";

export interface Config {
  /** PostgREST base URL, including the /rest/v1 prefix the gateway adds. */
  restUrl: string;
  /** service_role JWT, the same one the MCP server presents. */
  serviceKey: string;
  /** Admin password. The admin refuses every request while it is empty. */
  adminPassword: string;
  /** Public path the admin is served under, without a trailing slash. */
  basePath: string;
  /** Public base URL of the MCP endpoint, shown next to a new key. */
  appUrl: string;
  locale: Locale;
  timeZone: string;
  /** Activity older than this is deleted by the maintenance job. */
  activityRetentionDays: number;
  /** Run the hourly maintenance job (retention and the schema's purge functions). */
  maintenance: boolean;
  port: number;
}

function intEnv(env: (k: string) => string | undefined, key: string, fallback: number, min: number): number {
  const parsed = parseInt(env(key) ?? "", 10);
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
}

function validTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function loadConfig(env: (k: string) => string | undefined = (k) => Deno.env.get(k)): Config {
  const locale = (env("ADMIN_LOCALE") ?? "en") as Locale;
  const timeZone = env("ADMIN_TIMEZONE") ?? "UTC";
  const basePath = "/" + (env("ADMIN_BASE_PATH") ?? "/admin").replace(/^\/+|\/+$/g, "");
  return {
    restUrl: (env("SUPABASE_URL") ?? "http://gateway").replace(/\/+$/, "") + "/rest/v1",
    serviceKey: env("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    adminPassword: env("ADMIN_PASSWORD") ?? "",
    basePath: basePath === "/" ? "" : basePath,
    appUrl: (env("APP_URL") ?? "http://localhost:8787").replace(/\/+$/, ""),
    locale: LOCALES.includes(locale) ? locale : "en",
    timeZone: validTimeZone(timeZone) ? timeZone : "UTC",
    activityRetentionDays: intEnv(env, "ACTIVITY_RETENTION_DAYS", 90, 1),
    maintenance: (env("ADMIN_MAINTENANCE") ?? "true") !== "false",
    port: intEnv(env, "ADMIN_PORT", 8080, 1),
  };
}
