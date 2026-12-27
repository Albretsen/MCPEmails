import { assertEquals } from "jsr:@std/assert@1";
import { clientLabel, firstUseClientLabel, namedClient, openAiClientFamily } from "./client-label.ts";

Deno.test("clientLabel names ChatGPT's openai-mcp User-Agent", () => {
  assertEquals(clientLabel("openai-mcp/1.0.0"), "chatgpt");
  assertEquals(clientLabel("Mozilla/5.0 ChatGPT-User/1.0"), "chatgpt");
  assertEquals(clientLabel("codex_cli_rs/0.40.0"), "codex");
  assertEquals(clientLabel("openai-mcp (Codex)"), "codex");
  assertEquals(clientLabel("Claude-User"), "claude");
  assertEquals(clientLabel(null), "unknown");
  assertEquals(clientLabel("python-httpx/0.27"), "unknown");
});

Deno.test("openAiClientFamily reads every OpenAI handshake name seen in production", () => {
  assertEquals(openAiClientFamily("openai-mcp", null), "chatgpt");
  assertEquals(openAiClientFamily("openai-mcp (ChatGPT)", null), "chatgpt");
  assertEquals(openAiClientFamily("openai-mcp (Codex)", null), "codex");
  assertEquals(openAiClientFamily("Codex", null), "codex");
  assertEquals(openAiClientFamily("codex-config-check", null), "codex");
});

Deno.test("codex-mcp-client is settled by the key name", () => {
  assertEquals(openAiClientFamily("codex-mcp-client", "OAuth: ChatGPT"), "chatgpt");
  assertEquals(openAiClientFamily("codex-mcp-client", "OAuth: chatgpt.com (2)"), "chatgpt");
  assertEquals(openAiClientFamily("codex-mcp-client", "OAuth: Codex"), "codex");
  assertEquals(openAiClientFamily("codex-mcp-client", "My laptop key"), "codex");
  assertEquals(openAiClientFamily("codex-mcp-client", null), "codex");
});

Deno.test("an OpenAI OAuth key name alone names the client", () => {
  assertEquals(openAiClientFamily(null, "OAuth: ChatGPT"), "chatgpt");
  assertEquals(openAiClientFamily("unknown", "OAuth: OpenAI (3)"), "chatgpt");
  assertEquals(openAiClientFamily(null, "OAuth: Codex (2)"), "codex");
});

Deno.test("non-OpenAI clients are not OpenAI", () => {
  assertEquals(openAiClientFamily("claude-ai", "OAuth: Claude"), null);
  assertEquals(openAiClientFamily("cursor-vscode", "Default key"), null);
  assertEquals(openAiClientFamily(null, null), null);
  assertEquals(openAiClientFamily("my-openai-wrapper", null), null);
});

Deno.test("firstUseClientLabel prefers the handshake for OpenAI, the User-Agent otherwise", () => {
  assertEquals(firstUseClientLabel("python-httpx/0.27", "openai-mcp", "OAuth: ChatGPT"), "chatgpt");
  assertEquals(firstUseClientLabel(null, "codex-mcp-client", "API key"), "codex");
  assertEquals(firstUseClientLabel("Claude-User", "claude-ai", "OAuth: Claude"), "claude");
  assertEquals(firstUseClientLabel(null, "cursor-vscode", null), "cursor");
  assertEquals(firstUseClientLabel(null, null, null), "unknown");
  assertEquals(firstUseClientLabel(null, "Visual Studio Code", null), "vscode");
  assertEquals(firstUseClientLabel("node", "connectors-manager", "OAuth: Grok"), "grok");
  assertEquals(firstUseClientLabel("Go-http-client/2.0", "WorkBuddy", null), "workbuddy");
});

Deno.test("Muse and Muse Code report the Muse chip", () => {
  assertEquals(clientLabel("Muse/1.0"), "muse");
  assertEquals(firstUseClientLabel(null, "Muse Code", null), "muse");
  assertEquals(firstUseClientLabel(null, "tbh", null), "muse");
  assertEquals(firstUseClientLabel(null, null, "OAuth: Muse Code (2)"), "muse");
  assertEquals(firstUseClientLabel(null, null, "OAuth: Museum"), "unknown");
  assertEquals(clientLabel("museum"), "unknown");
});

Deno.test("names the AI apps report, tools before their family", () => {
  const names: Array<[string, string | null]> = [
    ["claude-code/2.0.1", "claude_code"],
    ["claude-ai", "claude"],
    ["codex_cli_rs/0.40.0", "codex"],
    ["cursor-vscode", "cursor"],
    ["grok-bot", "grok_bot"],
    ["connectors-manager", "grok"],
    ["Grok", "grok"],
    ["Perplexity", "perplexity"],
    ["Kimi", "kimi"],
    ["kimi-code (mcpemails)", "kimi"],
    ["WorkBuddy Connector", "workbuddy"],
    ["CodeBuddy", "workbuddy"],
    ["Doubao MCP Client", "doubao"],
    ["DoubaoWork MCP Client", "doubao"],
    ["Dola", "doubao"],
    ["QwenWork", "qwenwork"],
    ["qwen-code", "qwen_code"],
    ["Qwen Code MCP Client", "qwen_code"],
    ["Qwen", "qwen"],
    ["DeepSeek Harness", "deepseek"],
    ["TRAE", "trae"],
    ["Trae CN", "trae"],
    ["Cherry Studio", "cherry_studio"],
    ["openclaw", "openclaw"],
    ["hermes", "hermes"],
    ["Visual Studio Code", "vscode"],
    ["Microsoft 365 Copilot", "copilot"],
    ["copilot-studio", "copilot"],
    ["copilot-cli", "github_copilot"],
    ["gemini-cli-mcp-client", "gemini_cli"],
    ["Gemini", "gemini"],
    ["curl/8.7.1", "curl"],
    // Whole words only for the short names.
    ["extraextract", null],
    ["ragrokker", null],
    ["node", null],
    ["", null],
  ];
  for (const [name, client] of names) assertEquals(namedClient(name), client, name);
});

Deno.test("Claude Code keeps the claude label", () => {
  assertEquals(clientLabel("claude-code/2.0.1"), "claude");
});

// workspaces_onboarding_client_check and the funnel category CHECK refuse an id
// they do not list, which would lose the whole first-use marker.
Deno.test("every label the first-use marker can store is in the newest CHECK migration", async () => {
  const source = await Deno.readTextFile(new URL("./client-label.ts", import.meta.url));
  const schema = await Deno.readTextFile(new URL("../../../self-host/db/00-schema.sql", import.meta.url));
  const check = schema.split("\n").find((line) => line.includes("product_funnel_events_category_check"))!;
  const table = source.slice(source.indexOf("const CLIENT_NAMES"), source.indexOf("export function namedClient"));
  const ids = [...table.matchAll(/\/, "([a-z_]+)"\]/g)].map((m) => m[1]);
  assertEquals(ids.length > 30, true);
  for (const id of ids) assertEquals(check.includes(`'${id}'`), true, id);
});
