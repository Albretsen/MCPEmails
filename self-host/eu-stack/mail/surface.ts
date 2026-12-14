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
  ["draft", { create: "to subject body" }],
  ["email_compose", { send: "to subject body" }],
  ["schedule", { create: "to subject body send_at", cancel: "id" }],
  ["schedule_list", { plain: "" }],
]);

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
    (["attachment_index", "limit", "offset"].includes(k)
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
