// ---------------------------------------------------------------------------
// A client that fills every published default must not be refused for it.
//
// Some MCP clients send each optional property with the `default` its schema
// declares. A consolidated tool publishes one flat property map for all its
// actions, so a default on an argument only ONE action takes is then sent with
// every other action too. `include_attachments` (forward only) and
// `include_signature` published `default: true`, which is not droppable the
// way false, 0, "" and [] are, so such a client could not send a new email
// (email_compose send) or a saved draft (draft send) at all. 2026-12-23.
//
// The first test is the contract for every tool: nothing we publish as a
// default may be a reason to refuse the call.
// ---------------------------------------------------------------------------

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { allowsLenientArguments, reviewExtraArguments } from "./consolidated-arguments.ts";
import { advertisedInputSchema } from "./advertised-schema.ts";

Deno.env.set("MCP_INTROSPECTION_ONLY", "1");
Deno.env.set("MCP_SERVER_NO_LISTEN", "1");
const { CONSOLIDATED_ARGUMENT_INDEX, TOOL_REGISTRY } = await import("./index.ts");

type Properties = Record<string, Record<string, unknown>>;

function listedProperties(toolName: string): Properties {
  const tool = TOOL_REGISTRY.find((entry: { name: string }) => entry.name === toolName);
  assert(tool, `${toolName} is registered`);
  const schema = (tool.listedInputSchema ?? advertisedInputSchema(tool.inputSchema)) as Record<string, unknown>;
  return schema.properties as Properties;
}

function refusedFor(toolName: string, action: string, args: Record<string, unknown>): string[] {
  return reviewExtraArguments(
    CONSOLIDATED_ARGUMENT_INDEX[toolName],
    action,
    { action, ...args },
    allowsLenientArguments(toolName, action),
  ).misplaced.map((entry) => entry.property);
}

Deno.test("filling in every published default never gets an action refused", () => {
  const refused: string[] = [];
  let checked = 0;
  for (const toolName of Object.keys(CONSOLIDATED_ARGUMENT_INDEX)) {
    const properties = listedProperties(toolName);
    const defaults = Object.fromEntries(
      Object.entries(properties)
        .filter(([, schema]) => "default" in schema)
        .map(([name, schema]) => [name, schema.default]),
    );
    for (const action of properties.action.enum as string[]) {
      checked++;
      for (const property of refusedFor(toolName, action, defaults)) {
        refused.push(`${toolName} ${action}: ${property}=${JSON.stringify(defaults[property])}`);
      }
    }
  }
  assert(checked > 20, `checked ${checked} actions`);
  assertEquals(refused, []);
});

Deno.test("a cached listing's true defaults still let a send and a draft send run", () => {
  // The listing before 2026-12-23 is what connected clients hold.
  assertEquals(refusedFor("email_compose", "send", { include_attachments: true }), []);
  assertEquals(refusedFor("email_compose", "send", { include_attachments: false }), []);
  for (const action of ["send", "delete", "upload_link"]) {
    assertEquals(refusedFor("draft", action, { include_signature: true }), [], action);
  }
});

Deno.test("a value that asks for something is still refused on a write", () => {
  // A reply has an original, and never carries its files: the caller must hear it.
  assertEquals(refusedFor("email_compose", "reply", { include_attachments: true }), ["include_attachments"]);
  assertEquals(refusedFor("draft", "send", { include_signature: false }), ["include_signature"]);
});

Deno.test("an unpublished default is still stated in the description", () => {
  const compose = listedProperties("email_compose");
  assert(!("default" in compose.include_attachments));
  assert(/default true/i.test(String(compose.include_attachments.description)));
  // Every email_compose action takes this one, so its default stays published.
  assertEquals(compose.include_signature.default, true);
  const draft = listedProperties("draft");
  assert(!("default" in draft.include_signature));
  assert(/default true/i.test(String(draft.include_signature.description)));
});
