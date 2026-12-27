/**
 * The coarse client label for a request, read from its User-Agent.
 *
 * Since 2026-10-20 `/api/mcp` reaches this function as a Vercel rewrite, so the
 * User-Agent and X-Forwarded-For seen here are the real client's, not the old
 * proxy's (`node` and a Vercel address). Neither is stored or logged: the raw
 * header is read in memory and only this fixed label ("claude", "cursor",
 * "unknown", ...) may leave the request, in the first-use funnel marker and in
 * log lines that need to tell clients apart. The client IP is not read at all.
 */

/**
 * Client name (lower case) -> chip id, first match wins, so the order matters:
 * a tool of a family comes before the family ("claude-code" before "claude",
 * "gemini-cli" before "gemini", "qwenwork" before "qwen"), and "cursor" before
 * "vscode" ("cursor-vscode").
 *
 * Twin: HANDSHAKE_NAMES in apps/web/src/lib/onboarding/clients.mjs, which also
 * says which names were seen in production. Add a name to both. They differ in
 * three places on purpose: "codex-mcp-client" is Codex here, because
 * openAiClientFamily below settles it with the key name first; `curl` is a
 * User-Agent only this side sees; and a bare "anthropic" (Anthropic's own
 * tools) names no app here.
 */
const CLIENT_NAMES: ReadonlyArray<readonly [RegExp, string]> = [
  [/claude[-_ ]code/, "claude_code"],
  [/claude/, "claude"],
  // Codex before the generic OpenAI name: Codex can present as
  // `openai-mcp (Codex)`, and that is Codex, not ChatGPT.
  [/codex/, "codex"],
  // ChatGPT's connector User-Agent is `openai-mcp/<version>`, with no
  // "chatgpt" in it. Until 2026-11-16 that labelled every ChatGPT workspace
  // "unknown".
  [/chatgpt|openai/, "chatgpt"],
  [/^tbh$|\bmuse\b/, "muse"],
  [/cursor/, "cursor"],
  [/grok[-_ ]?bot/, "grok_bot"],
  // Grok on the web calls itself connectors-manager.
  [/^connectors-manager|\bgrok\b/, "grok"],
  [/perplexity/, "perplexity"],
  [/\bkimi\b/, "kimi"],
  [/workbuddy|codebuddy/, "workbuddy"],
  [/doubao|\bdola\b/, "doubao"],
  [/qwen[-_ ]?work/, "qwenwork"],
  [/qwen[-_ ]?code/, "qwen_code"],
  [/qwen|qianwen/, "qwen"],
  [/deepseek/, "deepseek"],
  [/(^|[^a-z])trae($|[^a-z])/, "trae"],
  [/cherry[-_ ]?studio/, "cherry_studio"],
  [/openclaw/, "openclaw"],
  [/\bhermes\b/, "hermes"],
  [/windsurf|codeium/, "windsurf"],
  [/cline/, "cline"],
  [/visual studio code|vscode|vs code/, "vscode"],
  [/(microsoft|m365|365)[-_ ]?copilot|copilot[-_ ]?studio/, "copilot"],
  [/copilot|^github\/autopilot/, "github_copilot"],
  [/gemini[-_ ]cli/, "gemini_cli"],
  [/gemini/, "gemini"],
  [/zed/, "zed"],
  [/jetbrains|intellij/, "jetbrains"],
  [/raycast/, "raycast"],
  [/warp/, "warp"],
  [/curl/, "curl"],
];

/** The chip id a User-Agent, handshake name or key name names, or null. */
export function namedClient(text: string | null | undefined): string | null {
  const name = (text ?? "").trim().toLowerCase();
  return CLIENT_NAMES.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}

/**
 * The label for flags, logs and the first-use marker. Claude Code stays
 * "claude" here, as it always was: the per-client flags and the read-outs
 * count the two together.
 */
export function clientLabel(userAgent: string | null): string {
  const client = namedClient(userAgent) ?? "unknown";
  return client === "claude_code" ? "claude" : client;
}

/**
 * Which OpenAI client this is, from what `initialize` recorded
 * (`mcp_client_capabilities.client_name`) and the key's own name, or null when
 * neither names an OpenAI client. Mirrored in SQL by
 * `public.openai_client_family(text, text)`; keep the two in step.
 *
 * Names seen in production: `openai-mcp`, `openai-mcp (ChatGPT)`,
 * `openai-mcp (Codex)`, `Codex`, `codex-config-check` and `codex-mcp-client`.
 * The last is ambiguous: ChatGPT connectors present it too. ChatGPT connects
 * through OAuth, and our token endpoint names the key after the client's
 * registration (`OAuth: ChatGPT`, `OAuth: chatgpt.com`, `OAuth: Codex`, see
 * isOpenAiOAuthKeyName), so the key name settles it: an OAuth key not
 * registered as Codex is ChatGPT, and a pasted API key is Codex.
 */
export function openAiClientFamily(
  clientName: string | null | undefined,
  keyName: string | null | undefined,
): "chatgpt" | "codex" | null {
  const name = (clientName ?? "").trim().toLowerCase();
  const key = (keyName ?? "").trim();
  const keyIsOAuth = /^OAuth: /i.test(key);
  const keyIsCodex = /^OAuth: codex( \(\d+\))?$/i.test(key);
  const keyIsChatGpt = /^OAuth: (chatgpt(\.com)?|openai)( \(\d+\))?$/i.test(key);
  if (name.startsWith("openai-mcp")) return name.includes("codex") ? "codex" : "chatgpt";
  if (name.startsWith("codex-mcp-client")) {
    if (keyIsCodex) return "codex";
    return keyIsOAuth ? "chatgpt" : "codex";
  }
  if (name.startsWith("codex")) return "codex";
  if (keyIsCodex) return "codex";
  if (keyIsChatGpt) return "chatgpt";
  return null;
}

/**
 * The label markFirstProductUse stores in `analytics_first_tool_client`. For
 * OpenAI clients the handshake name and key name win, since their User-Agent
 * says little. Everything else keeps the User-Agent label it always had and
 * falls back to the handshake name only when the User-Agent names nothing.
 */
export function firstUseClientLabel(
  userAgent: string | null,
  clientName: string | null | undefined,
  keyName: string | null | undefined,
): string {
  const openAi = openAiClientFamily(clientName, keyName);
  if (openAi) return openAi;
  const fromUa = clientLabel(userAgent);
  if (fromUa !== "unknown") return fromUa;
  // Muse Code 1.4.28 sends no User-Agent and initializes as "tbh".
  // Prefer the OAuth registration name when the header is absent.
  if (/^OAuth: Muse( Code)?( \(\d+\))?$/i.test((keyName ?? "").trim())) return "muse";
  return clientName ? clientLabel(clientName) : "unknown";
}
