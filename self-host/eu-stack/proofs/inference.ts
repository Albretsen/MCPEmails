// Exercise the shared streaming Responses adapter against llama.cpp only.
// No mailbox import, secret lookup or arbitrary prompt.
import { createOpenAiProvider } from "../../../supabase/functions/client-api/assistant/llm/openai.ts";
const baseUrl = "http://127.0.0.1:8080/v1";
const provider = createOpenAiProvider({
  baseUrl,
  apiKey: "unused-offline",
  fetch: (input, init) => {
    if (input !== baseUrl + "/responses") throw Error();
    return fetch(input, { ...init, redirect: "error" });
  },
});
let step = "startup";
try {
  for (let n = 0; n < 45; n++) {
    const ready = await fetch("http://127.0.0.1:8080/health", {
      redirect: "error",
      signal: AbortSignal.timeout(1000),
    }).catch(() => null);
    await ready?.body?.cancel();
    if (ready?.ok) break;
    if (n === 44) throw Error();
    await new Promise((r) => setTimeout(r, 1000));
  }
  const invoice = await new Response(Deno.stdin.readable).text();
  if (invoice && invoice !== "2026-0841") throw Error();
  for (const code of invoice ? [invoice] : ["7421", "1836"]) {
    step = "stream";
    let reply = "";
    let finished = false;
    for await (
      const event of provider.stream({
        model: "fixture",
        system: invoice
          ? "Copy the reference from the synthetic subject. Output the exact invoice number only. Example: Subject: Receipt #2021-5728. Output: 2021-5728."
          : "Copy the reference from the synthetic subject. Output the exact four digits only. Example: Subject: Receipt #5728. Output: 5728.",
        messages: [{
          role: "user",
          text: "Subject: Receipt #" + code + "\nOutput:",
        }],
        tools: [],
        temperature: 0,
        maxOutputTokens: 24,
        signal: AbortSignal.timeout(60000),
      })
    ) {
      if (event.type === "text_delta") reply += event.text;
      if (event.type === "finish") finished = event.reason === "stop";
    }
    step = "response validation";
    if (!finished || reply.trim() !== code) throw Error();
  }
  console.log(
    invoice
      ? "PASS matched reviewer invoice through offline Responses inference"
      : "PASS two local model extractions through shared streaming Responses adapter",
  );
} catch {
  console.error("FAIL local inference " + step);
  Deno.exit(1);
}
