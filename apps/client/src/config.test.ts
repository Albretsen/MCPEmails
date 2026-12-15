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

describe("EU staging", () => {
  const env = {
    VITE_APP_ORIGIN: "https://app-staging.mcpemails.com",
    VITE_SUPABASE_URL: "https://wwsstwvvkjfqmuuasecu.supabase.co",
    VITE_SUPABASE_ANON_KEY: "test",
    VITE_API_BASE: "https://other.example/api",
  };
  it("derives the function from the staging project, refusing other projects and malformed hosts", () => {
    expect(resolveConfig(env).apiBase).toBe(env.VITE_SUPABASE_URL + "/functions/v1/client-api");
    expect(resolveOrigins(env).webAppUrl).toBe("https://staging.mcpemails.com");
    for (const url of ["", "https://abcdefghijklmnopqrst.supabase.co", "https://swvaxorwumispmjaaszb.supabase.co", env.VITE_SUPABASE_URL + ".example"]) {
      expect(resolveConfig({ ...env, VITE_SUPABASE_URL: url }).misconfigured).toBe(true);
    }
  });
  it("pins HTTP and socket requests and replaces stale or repeated controls", () => {
    for (const url of ["https://api.test/session", "wss://api.test/ws"]) {
      const query = "?page=1&forceFunctionRegion=us-east-1&forceFunctionRegion=us-west-2";
      expect(apiUrl(url + query, true)).toBe(url + "?page=1&forceFunctionRegion=eu-central-1");
      expect(apiUrl(url, false)).toBe(url);
    }
  });
});

it("routes the German client only to its own gateway, with no fallback to hosted services", () => {
  const direct = {
    VITE_EU_DIRECT: "1", VITE_SUPABASE_ANON_KEY: "test",
    VITE_APP_ORIGIN: "https://app-staging.mcpemails.com", VITE_WEB_APP_URL: "https://staging.mcpemails.com",
    VITE_SUPABASE_URL: "https://staging.mcpemails.com", VITE_API_BASE: "https://other.invalid",
  };
  expect(resolveConfig(direct).apiBase).toBe("https://staging.mcpemails.com/functions/v1/client-api");
  for (const change of [{ VITE_SUPABASE_URL: "https://wwsstwvvkjfqmuuasecu.supabase.co" },
    { VITE_APP_ORIGIN: "" }, { VITE_WEB_APP_URL: "" }, { VITE_EU_DIRECT: "" }, { VITE_USE_MOCK: "1" }]) {
    expect(resolveConfig({ ...direct, ...change }).misconfigured).toBe(true);
  }
});
