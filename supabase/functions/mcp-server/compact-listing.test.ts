// The tool list for TRAE (compact-listing.ts): the short descriptions against
// the real registry, then tools/list through the real handleRequest over a fake
// database (http-harness-fake.ts). modern-protocol-legacy.test.ts pins the bytes
// an OpenAI key and an unknown client get; here every other client is held to
// those same bytes.

import { assert, assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import { isAdvertisedTool } from "./advertised-schema.ts";
import { calendarTools } from "./calendar/model.ts";
import { compactDescriptions, compactListing, isTraeClientName } from "./compact-listing.ts";
import { contactTools } from "./contacts/service.ts";
import { dashboardKey, rpc, run, world, type World } from "./http-harness-fake.ts";
import { serializeToolForList, withListingCardMeta } from "./mcp-app-resources.ts";

const { handleToolsList, TOOL_REGISTRY } = await import("./index.ts");

/** TRAE gives all MCP servers together 8,000. This leaves the user's others 2,000. */
const BUDGET = 6_000;

type Tool = Record<string, unknown> & { name: string; description: string };

/** The longest list a workspace can get: every tool handleToolsList can add, every card on. */
const EVERY_TOOL = withListingCardMeta(
  [...TOOL_REGISTRY.filter((tool) => isAdvertisedTool(tool.name)), ...calendarTools, ...contactTools],
  { outbound: true, bulk: true, drafts: true, subscriptions: true, automations: true },
).map(serializeToolForList) as Tool[];

const names = (tools: Record<string, unknown>[]) => tools.map((tool) => tool.name);

/** tools/list on a key whose last `initialize` named `storedClientName`. */
const list = (storedClientName: string | null, overrides: Partial<World> = {}) =>
  run(world({ storedClientName, ...overrides }), rpc("tools/list"));

/** The same from a 2026-07-28 request that names its own client. */
const modernList = (clientName: string, storedClientName: string) =>
  run(
    world({ storedClientName }),
    rpc("tools/list", {
      _meta: {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientInfo": { name: clientName, version: "1.0.0" },
        "io.modelcontextprotocol/clientCapabilities": {},
      },
    }, { headers: { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/list" } }),
    { MCP_MODERN: "all" },
  );

// ── The texts ─────────────────────────────────────────────────────────────

Deno.test("every tool that can be listed has a short description, and no other", () => {
  const missing = EVERY_TOOL.filter((tool) => !compactDescriptions[tool.name]);
  assertEquals(
    names(missing),
    [],
    "Give these tools a short description in compact-listing.ts, 80 to 190 characters: what it " +
      "does, what to confirm with the user first, and which tool gives the ids it takes",
  );
  const stale = Object.keys(compactDescriptions).filter((name) => !names(EVERY_TOOL).includes(name));
  assertEquals(stale, [], "Remove the texts of tools that are no longer listed from compact-listing.ts");
});

Deno.test("the longest list a workspace can get stays in budget", () => {
  const total = (compactListing(EVERY_TOOL) as Tool[]).reduce((sum, tool) => sum + tool.description.length, 0);
  assert(
    total <= BUDGET,
    `The descriptions in compact-listing.ts add up to ${total} characters, over ${BUDGET}: shorten some`,
  );
});

Deno.test("only the description and the order change", () => {
  const compact = new Map((compactListing(EVERY_TOOL) as Tool[]).map((tool) => [tool.name, tool]));
  assertEquals(compact.size, EVERY_TOOL.length);
  for (const tool of EVERY_TOOL) {
    assertEquals(JSON.stringify({ ...compact.get(tool.name), description: tool.description }), JSON.stringify(tool));
  }
});

Deno.test("the tools about the in-chat cards come last, and the rest keep their order", () => {
  const aboutCards = [
    "approval_review",
    "approval_decide",
    "approval_update",
    "approval_schedule",
    "bulk_execute",
    "bulk_cancel",
    "draft_editor_save",
    "draft_editor_hide",
    "card_automation",
  ];
  assertEquals(names(compactListing(EVERY_TOOL)), [
    ...names(EVERY_TOOL).filter((name) => !aboutCards.includes(name as string)),
    ...aboutCards,
  ]);
});

Deno.test("a key that may change calendars has calendar_confirm among TRAE's 40 tools", () => {
  // subscriptions_* are for our own workspace only (cleanup_internal_owner).
  const listed = EVERY_TOOL.filter((tool) =>
    !contactTools.some(({ name }) => name === tool.name) && !tool.name.startsWith("subscriptions_")
  );
  const first40 = names(compactListing(listed)).slice(0, 40);
  for (const { name } of calendarTools) assert(first40.includes(name), `TRAE would drop ${name}`);
});

// ── Who gets it ───────────────────────────────────────────────────────────

Deno.test("isTraeClientName: TRAE under every name it uses, and nobody else", () => {
  for (const name of ["Trae", "Trae (via mcp-remote 0.18.0)", "trae-cn", "TRAE", " Trae"]) {
    assert(isTraeClientName(name), name);
  }
  for (const name of [null, undefined, "", "Cursor", "straeto"]) assert(!isTraeClientName(name), String(name));
});

Deno.test("tools/list: TRAE gets the compact list without another database call, and the log says so", async () => {
  const proFeatures = { plan: "pro", rollout_enabled: true, public_launch: true };
  const cursor = await list("Cursor", { proFeatures });
  const trae = await list("Trae (via mcp-remote 0.18.0)", { proFeatures });
  assertEquals(trae.body.result.tools, compactListing(cursor.body.result.tools));
  assertNotEquals(trae.body.result.tools, cursor.body.result.tools);
  assertEquals([...trae.labels].sort(), [...cursor.labels].sort());
  assertEquals(trae.labels.filter((label) => label === "GET mcp_client_capabilities").length, 1);
  const logged = trae.logs.find(({ args }) => args[0] === "[mcp-server] tools/list")?.args[1] as Record<string, unknown>;
  assertEquals(logged.surface, "compact");
  assertEquals(logged.visible_tools, names(trae.body.result.tools).join(","));
});

Deno.test("tools/list: when the name lookup fails, TRAE gets the long list and no error", async () => {
  const long = await list(null);
  const answer = globalThis.fetch;
  globalThis.fetch = (async (input, init) => {
    const response = await answer(input, init);
    const url = input instanceof Request ? input.url : String(input);
    return url.includes("/mcp_client_capabilities") ? Response.json({ message: "down" }, { status: 500 }) : response;
  }) as typeof fetch;
  try {
    const trae = await list("Trae");
    assertEquals(trae.status, 200);
    assertEquals(trae.text, long.text);
  } finally {
    globalThis.fetch = answer;
  }
});

Deno.test("tools/list: a 2026-07-28 request is answered for the client it names, not the key's last one", async () => {
  const cursor = (await modernList("Cursor", "Trae")).body.result.tools;
  const trae = (await modernList("Trae", "Cursor")).body.result.tools;
  assertEquals(cursor, (await list(null)).body.result.tools);
  assertEquals(trae, compactListing(cursor));
});

Deno.test("tools/list: every other client gets the long descriptions, byte for byte as before", async () => {
  const unknown = await list(null);
  const long = new Map(TOOL_REGISTRY.map((tool) => [tool.name, tool.description]));
  for (const tool of unknown.body.result.tools as Tool[]) assertEquals(tool.description, long.get(tool.name));
  for (const name of ["Cursor", "claude-code", "straeto"]) assertEquals((await list(name)).text, unknown.text, name);
});

Deno.test("tools/list: an OpenAI key keeps one tool per operation, whoever last used it", async () => {
  const key = dashboardKey({ name: "OAuth: ChatGPT", expires_at: "2099-01-01T00:00:00Z" });
  const openAi = await list(null, { key });
  assert(names(openAi.body.result.tools).includes("email_send"));
  assertEquals((await list("Trae", { key })).text, openAi.text);
});

Deno.test("skills are built from the long descriptions for TRAE too", async () => {
  const key = dashboardKey();
  const cursor = await list("Cursor", { key });
  // The harness keeps answering from the last world it ran, so this key is TRAE's.
  await list("Trae", { key });
  const response = await handleToolsList({ jsonrpc: "2.0", method: "skills/list" }, null, key as never, null, true);
  assertEquals((response.result as { tools: Tool[] }).tools, cursor.body.result.tools);
});
