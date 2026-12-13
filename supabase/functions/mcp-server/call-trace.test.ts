import { assert, assertEquals } from "jsr:@std/assert@1";
import { callStartFields, nextCallSeq } from "./call-trace.ts";

Deno.test("call sequence numbers are unique and increasing within a worker", () => {
  const a = nextCallSeq();
  const b = nextCallSeq();
  const c = nextCallSeq();
  assert(a >= 1);
  assertEquals([b - a, c - b], [1, 1]);
});

Deno.test("the start line names the call and carries nothing from its arguments", () => {
  assertEquals(
    callStartFields({ seq: 7, keyId: "key-1", toolName: "email_read", dispatchName: "email_extract" }),
    { call_seq: 7, key_id: "key-1", tool_name: "email_read", dispatch_name: "email_extract" },
  );
});

Deno.test("index.ts logs the start before the handler runs and repeats call_seq on the finish line", async () => {
  const source = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  const start = source.indexOf('console.log("[mcp-server] tools/call: start"');
  const handler = source.indexOf("let toolResult!: JsonRpcSuccessResponse | JsonRpcErrorResponse;");
  const finish = source.indexOf('console.log("[mcp-server] tools/call", {');
  assert(start !== -1 && handler !== -1 && finish !== -1);
  assert(start < handler, "the start line must be written before the tool runs");
  const finishLine = source.slice(finish, source.indexOf("});", finish));
  assert(finishLine.includes("call_seq: callSeq"), "the finish line must carry call_seq to pair with the start");
});
