const operations = new Map<string, Record<string, string>>([
  ["inbox_list", { plain: "" }],
  ["folder_list", { plain: "" }],
  ["email_read", {
    list: "limit offset folder",
    read: "message_id",
    search: "subject limit offset",
    attachment: "message_id attachment_index",
  }],
  ["draft_list", { plain: "limit" }],
  ["draft_read", { plain: "draft_id" }],
  ["draft", { create: "to subject body attachments", update: "draft_id body" }],
  ["email_compose", { send: "to subject body attachments" }],
  ["schedule", { create: "to subject body send_at attachments", cancel: "id" }],
  ["schedule_list", { plain: "" }],
]);

// Never delegate upload IDs, cross-message references or unbounded files.
// The fixture only exercises one inline text file (up to 3 KiB).
const attachmentSchema = {
  type: "array",
  minItems: 1,
  maxItems: 1,
  items: {
    type: "object",
    additionalProperties: false,
    required: ["filename", "mime_type", "data"],
    properties: {
      filename: { const: "fixture.txt" },
      mime_type: { const: "text/plain" },
      data: {
        type: "string",
        contentEncoding: "base64",
        minLength: 4,
        maxLength: 4096,
      },
    },
  },
};
function inlineFile(files: unknown) {
  if (!Array.isArray(files) || files.length !== 1) return false;
  const file = files[0];
  const spec = attachmentSchema.items.properties;
  if (
    !file || typeof file !== "object" || Array.isArray(file) ||
    Object.keys(file).length !== 3 ||
    file.filename !== spec.filename.const ||
    file.mime_type !== spec.mime_type.const ||
    typeof file.data !== "string" || file.data.length < spec.data.minLength ||
    file.data.length > spec.data.maxLength
  ) return false;
  try {
    return btoa(atob(file.data)) === file.data;
  } catch {
    return false;
  }
}

export function allowed(
  name: string,
  args: Record<string, unknown>,
  inbox: string,
) {
  if (!args || typeof args !== "object" || Array.isArray(args)) return false;
  const routes = operations.get(name);
  if (!routes) return false;
  const action = Object.hasOwn(routes, "plain") ? "plain" : args.action;
  if (typeof action !== "string" || !Object.hasOwn(routes, action)) {
    return false;
  }
  const fields = routes[action].split(" ").filter(Boolean);
  if (name !== "inbox_list" && args.inbox_id !== inbox) return false;
  if (
    Object.keys(args).some((k) =>
      !(k === "action" && action !== "plain") &&
      !(k === "inbox_id" && name !== "inbox_list") && !fields.includes(k)
    )
  ) return false;
  if (
    fields.includes("to") &&
    (!Array.isArray(args.to) || args.to.length !== 1 ||
      args.to[0] !== "probe@fixture.invalid")
  ) return false;
  return fields.every((k) =>
    !(k in args) || k === "to" ||
    (k === "attachments"
      ? inlineFile(args[k])
      : ["attachment_index", "limit", "offset"].includes(k)
      ? Number.isSafeInteger(args[k])
      : typeof args[k] === "string")
  );
}
export function describeTools(
  tools: {
    name: string;
    inputSchema: { properties: Record<string, object> };
  }[],
) {
  return tools.filter((t) => operations.has(t.name)).map((t) => {
    const routes = operations.get(t.name)!;
    const keys = new Set(Object.values(routes).flatMap((x) => x.split(" ")));
    if (t.name !== "inbox_list") keys.add("inbox_id");
    const properties = Object.fromEntries(
      Object.entries(t.inputSchema.properties).filter(([k]) => keys.has(k)),
    );
    const required = t.name === "inbox_list" ? [] : ["inbox_id"];
    if (!Object.hasOwn(routes, "plain")) {
      properties.action = { type: "string", enum: Object.keys(routes) };
      required.push("action");
    }
    if (keys.has("attachments")) properties.attachments = attachmentSchema;
    if (keys.has("to")) {
      properties.to = {
        type: "array",
        items: { const: "probe@fixture.invalid" },
        minItems: 1,
        maxItems: 1,
      };
    }
    return {
      name: t.name,
      description: t.name +
        " in the isolated synthetic mailbox. Only probe@fixture.invalid may receive mail.",
      inputSchema: {
        type: "object",
        properties,
        required,
        additionalProperties: false,
      },
    };
  });
}
