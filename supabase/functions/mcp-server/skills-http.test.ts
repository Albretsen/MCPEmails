// The MCP Skills extension end to end, through the real handleRequest
// (http-harness-fake.ts): declared in server/discover for modern requests
// only, skills/list, skills/get and resources/read on skill:// in the
// 2026-07-28 shape, -32602 for unknown skills and files, MCP_SKILLS=off as the
// kill switch, and a legacy client that sees nothing new.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { dashboardKey, rpc, type RpcOptions, run, world } from "./http-harness-fake.ts";
import { SERVER_VERSION } from "./server-version.ts";
import { SKILL_FILES } from "./skills-bundle.generated.ts";

const ALL = { MCP_MODERN: "all", MCP_FILES_EXTENSION: null, FILES_REQUEST_STATE_SECRET: null, MCP_SKILLS: null };
const SERVER_INFO = { name: "mcpemails", version: SERVER_VERSION };
const SKILLS = "io.modelcontextprotocol/skills";

function modern(method: string, params: Record<string, unknown> = {}, opts: RpcOptions = {}): Request {
  const body: Record<string, unknown> = {
    ...params,
    _meta: {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { name: "claude-code", version: "2.1.331" },
      "io.modelcontextprotocol/clientCapabilities": {},
    },
  };
  const name = method === "resources/read" ? body.uri : body.name;
  return rpc(method, body, {
    ...opts,
    headers: {
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": method,
      ...(typeof name === "string" ? { "mcp-name": name } : {}),
      ...(opts.headers ?? {}),
    },
  });
}

async function sha(text: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return "sha256:" + Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.test("server/discover declares the skills extension beside resources", async () => {
  const out = await run(world(), modern("server/discover"), ALL);
  const caps = out.body.result.capabilities;
  assertEquals(caps.extensions[SKILLS], {});
  assert(caps.resources !== undefined);
});

Deno.test("discovery points to the connection catalog without promising gated tools", async () => {
  const out = await run(world(), modern("server/discover"), ALL);
  assert(out.body.result.instructions.includes("skills/list"));
  assert(!out.body.result.instructions.includes("skill://calendars"));
});

Deno.test("skills/list: every visible skill, manifests matching the bytes resources/read serves", async () => {
  const out = await run(world(), modern("skills/list"), ALL);
  assertEquals(out.status, 200);
  const { skills, ...rest } = out.body.result;
  assertEquals(rest, {
    resultType: "complete",
    _meta: { "io.modelcontextprotocol/serverInfo": SERVER_INFO },
    ttlMs: 300_000,
    cacheScope: "private",
  });
  assertEquals(skills.map((s: { uri: string }) => s.uri), [
    "skill://attachments/SKILL.md",
    "skill://automations/SKILL.md",
    "skill://contacts/SKILL.md",
    "skill://finding-mail/SKILL.md",
    "skill://organizing-mail/SKILL.md",
    "skill://sending-mail/SKILL.md",
  ]);
  for (const skill of skills) {
    assertEquals(skill.resources[0].uri, skill.uri);
    for (const resource of skill.resources) {
      const read = await run(world(), modern("resources/read", { uri: resource.uri }), ALL);
      assertEquals(read.status, 200, resource.uri);
      const [content] = read.body.result.contents;
      assertEquals(content.mimeType, "text/markdown");
      assertEquals(resource.digest, await sha(content.text), resource.uri);
      assertEquals(resource.size, new TextEncoder().encode(content.text).byteLength, resource.uri);
      assertEquals(read.body.result.resultType, "complete");
      assertEquals([read.body.result.ttlMs, read.body.result.cacheScope], [300_000, "private"]);
    }
  }
});

Deno.test("skills/get: one entry, same as the list; unknown skill is -32602", async () => {
  const list = await run(world(), modern("skills/list"), ALL);
  const out = await run(world(), modern("skills/get", { uri: "skill://finding-mail/SKILL.md" }), ALL);
  assertEquals(out.body.result.skill, list.body.result.skills.find((s: { uri: string }) => s.uri === out.body.result.skill.uri));
  assertEquals([out.body.result.resultType, out.body.result.ttlMs, out.body.result.cacheScope], ["complete", 300_000, "private"]);
  const missing = await run(world(), modern("skills/get", { uri: "skill://nope/SKILL.md" }), ALL);
  assertEquals(missing.status, 200);
  assertEquals(missing.body.error.code, -32602);
});

Deno.test("resources/read on an unknown skill file is -32602", async () => {
  const out = await run(world(), modern("resources/read", { uri: "skill://finding-mail/nope.md" }), ALL);
  assertEquals(out.body.error, {
    code: -32602,
    message: "Resource not found: skill://finding-mail/nope.md",
    data: { uri: "skill://finding-mail/nope.md" },
  });
});

Deno.test("MCP_SKILLS=off: not declared, skills/* is -32601, skill:// reads are not found", async () => {
  const env = { ...ALL, MCP_SKILLS: "off" };
  const discover = await run(world(), modern("server/discover"), env);
  assertEquals(SKILLS in discover.body.result.capabilities.extensions, false);
  assertEquals(discover.body.result.instructions.includes("SKILLS:"), false);
  const list = await run(world(), modern("skills/list"), env);
  assertEquals(list.body.error.code, -32601);
  const read = await run(world(), modern("resources/read", { uri: "skill://finding-mail/SKILL.md" }), env);
  assertEquals(read.body.error.code, -32602);
});

Deno.test("legacy clients see no change: no skills/* methods and no skill:// files", async () => {
  for (const env of [{}, ALL]) {
    const list = await run(world(), rpc("skills/list", {}), env);
    assertEquals(list.body, { jsonrpc: "2.0", id: 1, error: { code: -32601, message: "Method not found: skills/list" } });
    const read = await run(world(), rpc("resources/read", { uri: "skill://finding-mail/SKILL.md" }), env);
    assertEquals(read.body.error.code, -32002);
    const init = await run(world(), rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {} }), env);
    assertEquals(JSON.stringify(init.body).includes(SKILLS), false);
  }
  // And the files are really there for a modern client.
  assert(Object.keys(SKILL_FILES).includes("finding-mail/SKILL.md"));
});

Deno.test("resources/list: a modern client sees each SKILL.md beside the card; legacy and off do not", async () => {
  const skillUris = (body: { result: { resources: { uri: string }[] } }) =>
    body.result.resources.map((r) => r.uri).filter((u) => u.startsWith("skill://"));
  const out = await run(world(), modern("resources/list"), ALL);
  const listed = out.body.result.resources;
  assert(listed.some((r: { uri: string }) => r.uri.startsWith("ui://")), "the card is still listed");
  assertEquals(skillUris(out.body), [
    "skill://attachments/SKILL.md",
    "skill://automations/SKILL.md",
    "skill://contacts/SKILL.md",
    "skill://finding-mail/SKILL.md",
    "skill://organizing-mail/SKILL.md",
    "skill://sending-mail/SKILL.md",
  ]);
  const rules = listed.find((r: { uri: string }) => r.uri === "skill://automations/SKILL.md");
  assertEquals(rules.name, "automations");
  assertEquals(rules.mimeType, "text/markdown");
  assert(rules.description.includes("recurring"), rules.description);

  const off = await run(world(), modern("resources/list"), { ...ALL, MCP_SKILLS: "off" });
  assertEquals(skillUris(off.body), []);
  const legacy = await run(world(), rpc("resources/list", {}), ALL);
  assertEquals(skillUris(legacy.body), []);
  const openai = await run(world(), rpc("resources/list", {
    _meta: {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { name: "openai-mcp", version: "1.0.0" },
      "io.modelcontextprotocol/clientCapabilities": {},
    },
  }, { headers: { "mcp-protocol-version": "2026-07-28", "mcp-method": "resources/list" } }), ALL);
  assertEquals(openai.status, 200);
  assertEquals(skillUris(openai.body), skillUris(out.body));
});

Deno.test("restricted keys cannot retrieve hidden skills by URI", async () => {
  const restricted = () => world({ key: dashboardKey({ scopes: ["read:email"] }) });
  const listed = await run(restricted(), modern("skills/list"), ALL);
  const names = listed.body.result.skills.map((s: {frontmatter: {name: string}}) => s.frontmatter.name);
  assertEquals(names, ["attachments", "contacts", "finding-mail"]);
  for (const method of ["skills/get", "resources/read"]) {
    const out = await run(restricted(), modern(method, { uri: "skill://sending-mail/SKILL.md" }), ALL);
    assertEquals(out.body.error.code, -32602);
  }
});

Deno.test("OpenAI receives per-operation names and argument spelling, with matching hashes", async () => {
  for (const openai of [true, false]) {
    const client = () => world({ key: dashboardKey({ name: openai ? "OAuth: ChatGPT" : "Test", expires_at: "2099-01-01T00:00:00Z" }) });
    const listed = await run(client(), modern("skills/list"), ALL);
    for (const skill of listed.body.result.skills) {
      const read = await run(client(), modern("resources/read", { uri: skill.uri }), ALL);
      const body = read.body.result.contents[0].text;
      assert(!body.includes("{{"));
      assertEquals(await sha(body), skill.resources[0].digest);
      if (skill.frontmatter.name === "finding-mail") {
        assert(body.includes(openai ? "`email_search`" : '`email_read` with `action: "search"`'), body);
        assertEquals(body.includes("`email_search`"), openai);
      }
      if (skill.frontmatter.name === "automations") {
        assert(body.includes(openai ? "`automation_preview`" : '`automation_read` with `action: "preview"`'), body);
        assertEquals(body.includes("`rule_action`"), !openai);
        if (openai) assert(!body.includes("`automation_create`"));
      }
    }
  }
});
