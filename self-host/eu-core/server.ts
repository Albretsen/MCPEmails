// A read-only protocol harness. Only the seeded fixture can be addressed.
import { handleRequest } from "./mcp-server/index.ts";
import { policy } from "./mcp-server/staging-region.ts";

const site = Deno.env.get("EU_SITE");
const base = Deno.env.get("APP_URL")!;
const password = Deno.env.get("FIXTURE_PASSWORD");
if (
  !policy.restricted || Deno.env.get("MCP_SERVER_NO_LISTEN") !== "1" ||
  !["local-test", "fsn1", "nbg1"].includes(site ?? "") || !password ||
  Deno.env.get("SUPABASE_URL") !== "http://gateway" ||
  !/^https:\/\/[a-z0-9.-]+(:[0-9]+)?$/.test(base)
) throw new Error("Invalid fixture configuration");

const cert = (name: string) => Deno.readTextFileSync("/tls/" + name);
const listener = Deno.listenTls({
  hostname: "127.0.0.1",
  port: 1993,
  cert: cert("fixture.crt"),
  key: cert("fixture.key"),
});
// One fixed multipart/mixed message. Its bytes exist only in this test
// process. No message store, SMTP listener or writable mailbox is involved.
const message = [
  "From: Fixture Sender <sender@fixture.invalid>",
  "To: Probe <probe@fixture.invalid>",
  "Date: Mon, 14 Dec 2026 12:00:00 +0000",
  "Message-ID: <one@fixture.invalid>",
  "Subject: Fixture receipt",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="probe-boundary"',
  "",
  "--probe-boundary",
  "Content-Type: text/plain; charset=UTF-8",
  "Content-Transfer-Encoding: quoted-printable",
  "",
  "Synthetic receipt =E2=82=AC42",
  "--probe-boundary",
  'Content-Type: application/octet-stream; name="proof.bin"',
  'Content-Disposition: attachment; filename="proof.bin"',
  "Content-Transfer-Encoding: base64",
  "",
  "AAECf4D/",
  "--probe-boundary--",
  "",
].join("\r\n");
const octets = new TextEncoder().encode(message).byteLength;

async function serveFixture(conn: Deno.TlsConn) {
  const writer = conn.writable.getWriter();
  const reply = (s: string) =>
    writer.write(new TextEncoder().encode(s + "\r\n"));
  let loggedIn = false;
  let examined = false;
  try {
    await reply(
      "* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN SASL-IR] synthetic inbox",
    );
    let buf = "";
    for await (
      const chunk of conn.readable.pipeThrough(new TextDecoderStream())
    ) {
      buf += chunk;
      if (buf.length > 8192) break;
      while (buf.includes("\r\n")) {
        const line = buf.slice(0, buf.indexOf("\r\n"));
        buf = buf.slice(line.length + 2);
        const [tag, verb] = line.split(" ");
        if (verb === "LOGOUT") {
          await reply("* BYE");
          await reply(tag + " OK");
          return;
        }
        if (verb === "AUTHENTICATE") {
          loggedIn = line ===
            tag + " AUTHENTICATE PLAIN " +
              btoa("\0probe@fixture.invalid\0" + password);
          if (!loggedIn) {
            await reply(tag + " NO");
            return;
          }
        } else if (verb === "LOGIN") {
          loggedIn =
            line === tag + ' LOGIN "probe@fixture.invalid" "' + password + '"';
          if (!loggedIn) {
            await reply(tag + " NO");
            return;
          }
        } else if (verb === "CAPABILITY") {
          await reply("* CAPABILITY IMAP4rev1 AUTH=PLAIN SASL-IR");
        } else if (loggedIn && verb === "LIST") {
          await reply('* LIST (\\HasNoChildren) "/" "INBOX"');
        } else if (loggedIn && line === tag + ' EXAMINE "INBOX"') {
          examined = true;
          await reply("* 1 EXISTS");
          await reply("* OK [UIDVALIDITY 1] stable");
          await reply(tag + " OK [READ-ONLY] examined");
          continue;
        } else if (
          loggedIn && examined &&
          line === tag + " UID FETCH 1 (FLAGS BODY.PEEK[])"
        ) {
          await reply(
            "* 1 FETCH (UID 1 FLAGS () BODY[] {" + octets + "}\r\n" + message +
              ")",
          );
        } else {
          await reply(tag + " BAD");
          continue;
        }
        await reply(tag + " OK completed");
      }
    }
  } finally {
    try {
      conn.close();
    } catch { /* peer closed */ }
  }
}
void (async () => {
  for await (const c of listener) void serveFixture(c).catch(() => {});
})();

const allowedTools = new Set(["inbox_list", "folder_list", "email_read"]);
const deny = (status = 403) => new Response(null, { status });
Deno.serve({
  hostname: "0.0.0.0",
  port: 8443,
  cert: cert("server.crt"),
  key: cert("server.key"),
  onError: () => deny(500),
}, async (req) => {
  const url = new URL(req.url);
  if (url.origin !== base || url.pathname !== "/api/mcp" || url.search) {
    return deny(404);
  }
  if (req.method !== "POST") return deny(405);
  const token = req.headers.get("authorization");
  if (!token?.match(/^Bearer mcpe_[a-f0-9]{64}$/)) return deny(401);
  const n = Number(req.headers.get("content-length"));
  if (
    !Number.isInteger(n) || n < 1 || n > 16384 ||
    req.headers.has("transfer-encoding")
  ) return deny(413);
  const rpc = await req.json().catch(() => null);
  if (
    !rpc || rpc.jsonrpc !== "2.0" ||
    ![
      "initialize",
      "ping",
      "notifications/initialized",
      "tools/list",
      "tools/call",
    ].includes(rpc.method)
  ) return deny();
  if (rpc.method === "tools/call" && !allowedTools.has(rpc.params?.name)) {
    return deny();
  }
  if (rpc.method === "tools/call" && rpc.params.name === "email_read") {
    const args = rpc.params.arguments;
    if (
      !args || args.message_id !== "INBOX:1" ||
      !["read", "attachment"].includes(args.action) ||
      typeof args.inbox_id !== "string" ||
      Object.keys(args).some((key) =>
        !["action", "inbox_id", "message_id", "attachment_index"].includes(key)
      ) ||
      (args.action === "attachment"
        ? args.attachment_index !== 0
        : "attachment_index" in args)
    ) return deny();
  }
  // Forward only known headers and a fresh fixed path. No URL keys, service
  // role headers, dispatch paths, or client-selected infrastructure.
  const result = await handleRequest(
    new Request(base + "/", {
      method: "POST",
      headers: { "content-type": "application/json", "authorization": token },
      body: JSON.stringify(rpc),
    }),
  );
  const headers = new Headers({
    "content-type": "application/json",
    "cache-control": "no-store",
    "x-fixture-site": site!,
  });
  if (!result.ok) return deny(result.status);
  if (rpc.method === "tools/list") {
    const out = await result.json();
    if (!Array.isArray(out?.result?.tools)) return deny(500);
    out.result.tools = out.result.tools.filter((t: { name: string }) =>
      allowedTools.has(t.name)
    );
    const mail = out.result.tools.find((t: { name: string }) =>
      t.name === "email_read"
    );
    if (!mail) return deny(500);
    mail.description =
      "Read fixture message INBOX:1 or its attachment at index 0.";
    mail.inputSchema = {
      type: "object",
      properties: {
        action: { type: "string", enum: ["read", "attachment"] },
        inbox_id: { type: "string" },
        message_id: { type: "string", const: "INBOX:1" },
        attachment_index: { type: "integer", const: 0 },
      },
      required: ["action", "inbox_id", "message_id"],
      additionalProperties: false,
    };
    return Response.json(out, { headers });
  }
  return new Response(result.body, { headers, status: result.status });
});
