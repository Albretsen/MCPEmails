import { describe, expect, it } from "vitest";
import { apiUrl, resolveConfig, resolveOrigins } from "./config";

describe("resolveOrigins", () => {
  it("defaults to production", () => {
    expect(resolveOrigins({})).toEqual({
      webAppUrl: "https://mcpemails.com",
      appOrigin: "https://app.mcpemails.com",
    });
  });

  it("takes a staging build's origins and drops trailing slashes", () => {
    expect(
      resolveOrigins({
        VITE_WEB_APP_URL: "https://staging.mcpemails.com/",
        VITE_APP_ORIGIN: " https://app-staging.mcpemails.com ",
      }),
    ).toEqual({
      webAppUrl: "https://staging.mcpemails.com",
      appOrigin: "https://app-staging.mcpemails.com",
    });
  });
});

describe("EU mailbox routing", () => {
  const project = "https://swvaxorwumispmjaaszb.supabase.co";
  const env = { VITE_SUPABASE_URL: project, VITE_SUPABASE_ANON_KEY: "test",
    VITE_API_BASE: "https://legacy.invalid", VITE_MCP_EU_ROUTING: "1" };
  it("derives the API endpoint from the matching Auth project", () => {
    expect(resolveConfig(env).apiBase).toBe(project + "/functions/v1/client-api");
    expect(resolveConfig({ ...env, VITE_WEB_APP_URL: "https://staging.mcpemails.com" }).misconfigured).toBe(true);
    expect(resolveConfig({ ...env, VITE_SUPABASE_URL: "https://other.supabase.co" }).misconfigured).toBe(true);
    expect(resolveConfig({ ...env, VITE_MCP_EU_ROUTING: undefined }).apiBase).toBe(env.VITE_API_BASE);
  });
  it("replaces a conflicting selection without losing query parameters", () => {
    for (const scheme of ["https", "wss"]) {
      const url = scheme + "://example.invalid/ws?cursor=42&forceFunctionRegion=us-east-1";
      expect(apiUrl(url, true)).toBe(url.replace("us-east-1", "eu-central-1"));
      expect(apiUrl(url, false)).toBe(url);
    }
  });
});
