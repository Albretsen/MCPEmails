// The OAuth-only endpoint's catalogue, held to the server it describes: every
// argument, requirement, limit, hint and scope is compared with the operation
// index.ts runs under that name.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { INBOX_CATALOG, type InboxToolDefinition } from "./inbox-catalog.ts";
import { INBOX_TOOLS } from "./inbox-surface.ts";

// index.ts reads its environment at module load, so it is set before the import.
Deno.env.set("MCP_INTROSPECTION_ONLY", "1");
Deno.env.set("MCP_SERVER_NO_LISTEN", "1");
const { PER_OPERATION_LISTING, validateInputSchema } = await import("./index.ts");

// deno-lint-ignore no-explicit-any
type Schema = Record<string, any>;

/** The single-operation definition, also for email_read and email_delete, which TOOL_REGISTRY holds as consolidated tools. */
function server(name: string) {
  const found = PER_OPERATION_LISTING.find((tool) => tool.name === name);
  assert(found, `${name} is not an operation of the server`);
  return found;
}
/** listedInputSchema is where email_flag's argument has its public name, flag_action. */
const serverSchema = (name: string): Schema => server(name).listedInputSchema ?? server(name).inputSchema;
const schemaOf = (tool: InboxToolDefinition): Schema => tool.inputSchema;

function everyText(tool: InboxToolDefinition): string[] {
  const texts = [tool.name, tool.title, tool.description];
  JSON.stringify(tool.inputSchema, (key, value) => {
    if (key === "description") texts.push(value);
    return value;
  });
  return texts;
}

Deno.test("one entry per tool, in the order of INBOX_TOOLS", () => {
  assertEquals(INBOX_CATALOG.map((tool) => tool.name), [...INBOX_TOOLS]);
});

Deno.test("names, titles and descriptions fit the directory's limits", () => {
  for (const tool of INBOX_CATALOG) {
    assert(tool.name.length <= 64, tool.name);
    assert(tool.title.length > 0 && tool.title.length <= 40, tool.name);
    assertEquals(tool.annotations.title, tool.title, tool.name);
    assert(tool.description.length <= 1024, tool.name);
    const sentences = tool.description.split(/[.] (?=[A-Z])/).length;
    assert(sentences <= 4, `${tool.name}: ${sentences} sentences`);
  }
  assertEquals(new Set(INBOX_CATALOG.map((tool) => tool.title)).size, INBOX_CATALOG.length);
});

/** The parts of `ours` that ask for more, or allow more, than `theirs`. */
function beyondServer(ours: Schema, theirs: Schema | undefined, path: string): string[] {
  if (!theirs) return [`${path} does not exist on the server`];
  const problems: string[] = [];
  if (ours.type !== theirs.type) problems.push(`${path}: type ${ours.type}, server ${theirs.type}`);
  for (const key of ["maximum", "maxItems", "maxLength"]) {
    if (theirs[key] !== undefined && !(ours[key] <= theirs[key])) problems.push(`${path}: ${key} is looser`);
  }
  for (const key of ["minimum", "minItems", "minLength"]) {
    if (theirs[key] !== undefined && !(ours[key] >= theirs[key])) problems.push(`${path}: ${key} is looser`);
  }
  for (const value of ours.enum ?? []) {
    if (!theirs.enum?.includes(value)) problems.push(`${path}: "${value}" is not a server value`);
  }
  if (ours.items) problems.push(...beyondServer(ours.items, theirs.items, `${path}[]`));
  for (const [name, property] of Object.entries(ours.properties ?? {})) {
    problems.push(...beyondServer(property as Schema, theirs.properties?.[name], `${path}.${name}`));
  }
  return problems;
}

Deno.test("every argument exists on the server's own operation, with limits no looser", () => {
  const problems = INBOX_CATALOG.flatMap((tool) =>
    beyondServer(schemaOf(tool), serverSchema(tool.name), tool.name)
  );
  assertEquals(problems, []);
});

/** What the executor asks for although the server's own schema does not list it. */
const REQUIRED_BY_THE_EXECUTOR: Record<string, string[]> = {
  // The server also takes message_ids here; this surface forwards one message.
  email_forward: ["message_id"],
};

Deno.test("required holds everything the server's operation requires", () => {
  for (const tool of INBOX_CATALOG) {
    const required: string[] = schemaOf(tool).required ?? [];
    const wanted = [...(serverSchema(tool.name).required ?? []), ...(REQUIRED_BY_THE_EXECUTOR[tool.name] ?? [])];
    assertEquals([...required].sort(), [...new Set(wanted)].sort(), tool.name);
    for (const name of required) assert(name in schemaOf(tool).properties, `${tool.name}.${name}`);
  }
});

const SAMPLES: Record<string, unknown> = {
  message_id: "m1",
  message_ids: ["m1", "m2"],
  draft_id: "d1",
  folder_id: "f1",
  destination_folder_id: "archive",
  to: ["person@example.com"],
  subject: "Hello",
  body: "Hello",
  flag_action: "read",
  name: "Receipts",
  new_name: "Receipts 2026",
};

Deno.test("a call with only the required arguments passes the server's schema", () => {
  for (const tool of INBOX_CATALOG) {
    const args = Object.fromEntries((schemaOf(tool).required ?? []).map((name: string) => [name, SAMPLES[name]]));
    assertEquals(validateInputSchema(tool.inputSchema, args), [], tool.name);
    assertEquals(validateInputSchema(serverSchema(tool.name), args), [], tool.name);
  }
});

Deno.test("schemas are closed, described, and carry no default", () => {
  const visit = (schema: Schema, path: string) => {
    assert(!("default" in schema), `${path} has a default`);
    if (schema.type === "object") assertEquals(schema.additionalProperties, false, path);
    if (schema.items) visit(schema.items, `${path}[]`);
    for (const [name, property] of Object.entries(schema.properties ?? {}) as [string, Schema][]) {
      assert(property.description?.length > 0, `${path}.${name} has no description`);
      visit(property, `${path}.${name}`);
    }
  };
  for (const tool of INBOX_CATALOG) visit(schemaOf(tool), tool.name);
});

Deno.test("a mailbox can be chosen everywhere, and writes can be retried where the server supports it", () => {
  for (const tool of INBOX_CATALOG) {
    const ours = Object.keys(schemaOf(tool).properties);
    const theirs = Object.keys(serverSchema(tool.name).properties);
    for (const name of ["inbox_id", "inbox", "idempotency_key"]) {
      assertEquals(ours.includes(name), theirs.includes(name), `${tool.name}.${name}`);
    }
  }
});

/** Where a hint here differs from the server's per-operation annotations on purpose. */
const ANNOTATION_DIFFERENCES: Record<string, Record<string, boolean>> = {
  // Additive writes. Anthropic's directory asks for readOnlyHint or
  // destructiveHint on every tool, and toolsForListing already sets
  // destructiveHint on every write it lists there.
  draft_reply: { destructiveHint: true },
  email_copy: { destructiveHint: true },
  folder_create: { destructiveHint: true },
  // The same, and a repeated call without a key saves a second draft.
  draft_create: { destructiveHint: true, idempotentHint: false },
  // attachments adds files, so a repeated call adds them twice.
  draft_update: { idempotentHint: false },
};

Deno.test("annotations are the server's own, apart from the listed differences", () => {
  for (const tool of INBOX_CATALOG) {
    const expected = { ...server(tool.name).annotations, ...ANNOTATION_DIFFERENCES[tool.name], title: tool.title };
    assertEquals(tool.annotations, expected as typeof tool.annotations, tool.name);
    assertEquals(tool.annotations.destructiveHint, !tool.annotations.readOnlyHint, tool.name);
  }
});

Deno.test("scope is the one the server enforces, and fits the kind of tool", () => {
  // The server asks for these although the general rule says otherwise.
  const exceptions: Record<string, string> = {
    draft_list: "manage:drafts",
    draft_read: "manage:drafts",
    draft_delete: "manage:drafts",
    // Also needs delete:email when the folder holds mail; the executor checks.
    folder_delete: "manage:folders",
  };
  const sends = ["draft_send", "email_send", "email_reply", "email_forward"];
  for (const tool of INBOX_CATALOG) {
    assertEquals(tool.scope, server(tool.name).requiredScope as string, tool.name);
    const kind = tool.annotations.readOnlyHint
      ? "read:email"
      : sends.includes(tool.name)
      ? "send:email"
      : tool.name.includes("_delete")
      ? "delete:email"
      : null;
    if (kind) assertEquals(tool.scope as string, exceptions[tool.name] ?? kind, tool.name);
    assertEquals(tool.annotations.openWorldHint, sends.includes(tool.name), tool.name);
  }
});

Deno.test("no banned word, instruction to the model or other product in any text", () => {
  const banned =
    /password|app-specific|\bimap\b|\bsmtp\b|dashboard|mcpemails\.com|https?:|soc 2|30 days|gmail|google|chatgpt|openai|\bplan\b|\bprice|upgrade|[\u2013\u2014]|approv|automation|schedul|reminder|calendar event|\bcloud\b|upload|\bcard\b|\balways\b|\bnever\b|\bmust\b|\bshould\b|\bplease\b|\bdo not\b(?! apply)|\bask the user\b|\byou\b|\byour\b/i;
  for (const tool of INBOX_CATALOG) {
    for (const text of everyText(tool)) assertEquals(text.match(banned)?.[0], undefined, `${tool.name}: ${text}`);
  }
});

Deno.test("a destination says which folders need delete:email, and a changed id says where the new one is", () => {
  const find = (name: string) => INBOX_CATALOG.find((tool) => tool.name === name)!;
  for (const name of ["email_move", "email_move_batch", "email_copy"]) {
    const { destination_folder_id } = find(name).inputSchema.properties as Record<string, { description: string }>;
    assert(destination_folder_id.description.includes("delete:email permission, and so does Drafts on Fastmail and Zoho"), name);
  }
  assert(find("folder_rename").description.includes("folder_id in the result is the new one"));
  assert(find("email_delete").description.includes("new_message_id"));
});

Deno.test("sends say the mail cannot be recalled, deletes say what can be undone", () => {
  for (const tool of INBOX_CATALOG) {
    if (tool.scope === "send:email") assert(tool.description.includes("cannot be recalled"), tool.name);
    if (tool.name.includes("_delete")) assert(/cannot (be undone|undo it|restore it)/.test(tool.description), tool.name);
  }
});
