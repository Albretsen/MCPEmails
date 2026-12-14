import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  chooseConnection,
  CLOUD_SAVE_SCOPE_HINT,
  cloudMicrosoftTenant,
  type CloudConnectionRow,
  type CloudSaveDeps,
  DRIVE_CHUNK_BYTES,
  emlFileName,
  GRAPH_CHUNK_BYTES,
  parseCloudSaveArgs,
  parseFolderPath,
  rawSubjectOf,
  runCloudSave,
  sanitizeFileName,
  sha256Hex,
  SourceReadError,
} from "./cloud-save.ts";

const SETTINGS = "https://app.test/dashboard/settings?cloud_setup=choose#cloud-storage";

function conn(provider: "google_drive" | "onedrive", over: Partial<CloudConnectionRow> = {}): CloudConnectionRow {
  return {
    id: `${provider}-1`,
    workspace_id: "ws",
    user_id: "u",
    provider,
    account_email: "me@example.test",
    oauth_access_token: "enc:access",
    oauth_refresh_token: "enc:refresh",
    oauth_token_expires_at: new Date(Date.now() + 3600_000).toISOString(),
    status: "active",
    ...over,
  };
}

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Uint8Array | string | null;
}

/** A fake Drive + Graph that stores what it receives. */
function fakeClouds(opts: { failFirstUpload401?: boolean } = {}) {
  const calls: Call[] = [];
  const stored = new Map<string, Uint8Array>();
  let driveSession: { name: string; parts: Uint8Array[]; total: number } | null = null;
  let graphSession: { name: string; parts: Uint8Array[] } | null = null;
  let folders = 0;
  let failed = false;
  const fetchFn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    const body = init.body instanceof Uint8Array ? init.body : typeof init.body === "string" ? init.body : init.body ? String(init.body) : null;
    calls.push({ url, method, headers, body });
    const host = new URL(url).hostname;
    const json = (v: unknown, status = 200, extra: Record<string, string> = {}) =>
      new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json", ...extra } });

    if (host === "oauth2.googleapis.com" || host === "login.microsoftonline.com") {
      return json({ access_token: "fresh-token", expires_in: 3600, refresh_token: "rotated" });
    }
    if (opts.failFirstUpload401 && !failed && headers.authorization === "Bearer old-token") {
      failed = true;
      return json({ error: { message: "Invalid Credentials" } }, 401);
    }
    // Drive folders
    if (url.startsWith("https://www.googleapis.com/drive/v3/files?") && method === "GET") return json({ files: [] });
    if (url.startsWith("https://www.googleapis.com/drive/v3/files?fields=id") && method === "POST") {
      folders++;
      return json({ id: `folder-${folders}` });
    }
    // Drive resumable
    if (url.startsWith("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable")) {
      const meta = JSON.parse(body as string);
      driveSession = { name: meta.name, parts: [], total: Number(headers["x-upload-content-length"]) };
      return new Response(null, { status: 200, headers: { location: "https://drive.session/1" } });
    }
    if (url === "https://drive.session/1") {
      const s = driveSession!;
      s.parts.push(body as Uint8Array);
      const have = s.parts.reduce((n, p) => n + p.length, 0);
      if (have < s.total) return new Response(null, { status: 308, headers: { range: `bytes=0-${have - 1}` } });
      const all = concat(s.parts);
      stored.set("drive-file", all);
      return json({ id: "drive-file", name: s.name, size: String(all.length), webViewLink: "https://drive.google.com/file/d/drive-file/view" });
    }
    // Graph simple
    if (host === "graph.microsoft.com" && url.includes(":/content")) {
      const name = decodeURIComponent(url.split(":/content")[0].split("/").pop()!);
      stored.set("od-file", body as Uint8Array);
      return json({ id: "od-file", name, size: (body as Uint8Array).length, webUrl: "https://onedrive.test/od-file" });
    }
    if (url.includes(":/createUploadSession")) {
      graphSession = { name: decodeURIComponent(url.split(":/createUploadSession")[0].split("/").pop()!), parts: [] };
      return json({ uploadUrl: "https://graph.session/1" });
    }
    if (url === "https://graph.session/1") {
      const s = graphSession!;
      s.parts.push(body as Uint8Array);
      const total = Number(headers["content-range"].split("/")[1]);
      const have = s.parts.reduce((n, p) => n + p.length, 0);
      if (have < total) return json({ nextExpectedRanges: [`${have}-`] }, 202);
      const all = concat(s.parts);
      stored.set("od-big", all);
      return json({ id: "od-big", name: s.name, size: all.length, webUrl: "https://onedrive.test/od-big" }, 201);
    }
    return json({ error: `unexpected ${method} ${url}` }, 500);
  }) as typeof fetch;
  return { fetchFn, calls, stored };
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function bytes(n: number): Uint8Array {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i++) b[i] = (i * 31 + 7) & 0xff;
  return b;
}

function deps(connections: CloudConnectionRow[], fetchFn: typeof fetch, file: Uint8Array, over: Partial<CloudSaveDeps> = {}) {
  const persisted: Record<string, unknown>[] = [];
  const errors: string[] = [];
  const reads: string[] = [];
  const d: CloudSaveDeps = {
    appUrl: "https://app.test",
    inboxId: "inbox-1",
    fetch: fetchFn,
    decrypt: (c) => Promise.resolve(c.replace(/^enc:/, "")),
    encrypt: (p) => Promise.resolve(`enc:${p}`),
    persist: (_id, patch) => {
      persisted.push(patch);
      return Promise.resolve();
    },
    markError: (_id, m) => {
      errors.push(m);
      return Promise.resolve();
    },
    google: { clientId: "g", clientSecret: "gs" },
    microsoft: { clientId: "m", clientSecret: "ms", tenant: "common" },
    loadConnections: () => Promise.resolve(connections),
    readAttachment: (id, sel) => {
      reads.push(`att:${id}:${sel.attachment_index}`);
      return Promise.resolve({ bytes: file, filename: "Invoice: 42.pdf", mimeType: "application/pdf", attachmentIndex: sel.attachment_index });
    },
    readOriginal: (id) => {
      reads.push(`eml:${id}`);
      return Promise.resolve({ bytes: file, filename: "Hello.eml", mimeType: "message/rfc822", attachmentIndex: null });
    },
    ...over,
  };
  return { d, persisted, errors, reads };
}

const args = (over: Record<string, unknown> = {}) => {
  const parsed = parseCloudSaveArgs({ message_id: "m1", attachment_index: 0, ...over });
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value;
};

Deno.test("no connection: a clear error with the dashboard link, and no mail is read", async () => {
  const clouds = fakeClouds();
  const { d, reads } = deps([], clouds.fetchFn, bytes(10));
  const out = await runCloudSave(args(), d);
  assertEquals(out.result.isError, true);
  assertEquals(out.logErrorCode, "cloud_storage_not_connected");
  assertStringIncludes(out.result.content[0].text, SETTINGS);
  assertEquals(out.result._meta?.connect_url, SETTINGS);
  assertEquals(out.result.structuredContent, undefined);
  assertEquals(reads, []);
  assertEquals(clouds.calls.length, 0);
});

Deno.test("Drive: a small attachment lands byte-exact in one PUT, with link, id, size and sha256", async () => {
  const clouds = fakeClouds();
  const file = bytes(70_000);
  const { d } = deps([conn("google_drive")], clouds.fetchFn, file);
  const out = await runCloudSave(args({ folder: "Invoices/2026" }), d);
  assertEquals(out.result.isError, false);
  const s = out.result.structuredContent!;
  assertEquals(s.file_id, "drive-file");
  assertEquals(s.web_url, "https://drive.google.com/file/d/drive-file/view");
  assertEquals(s.size_bytes, file.length);
  assertEquals(s.sha256, await sha256Hex(file));
  assertEquals(s.name, "Invoice_ 42.pdf");
  assertEquals(s.folder, "Invoices/2026");
  assertEquals(await sha256Hex(clouds.stored.get("drive-file")!), await sha256Hex(file));
  // Two folders created, the second inside the first, and the file inside that.
  const start = clouds.calls.find((c) => c.url.includes("uploadType=resumable"))!;
  assertEquals(JSON.parse(start.body as string).parents, ["folder-2"]);
  assert(!JSON.stringify(out.result).includes("data"), "no file data in the result");
});

Deno.test("Drive: a large file goes up in 256 KiB-aligned chunks and reassembles exactly", async () => {
  const clouds = fakeClouds();
  const file = bytes(DRIVE_CHUNK_BYTES * 2 + 12345);
  const { d } = deps([conn("google_drive")], clouds.fetchFn, file);
  const out = await runCloudSave(args(), d);
  assertEquals(out.result.isError, false);
  const puts = clouds.calls.filter((c) => c.url === "https://drive.session/1");
  assertEquals(puts.length, 3);
  assertEquals(puts[0].headers["content-range"], `bytes 0-${DRIVE_CHUNK_BYTES - 1}/${file.length}`);
  assertEquals(DRIVE_CHUNK_BYTES % (256 * 1024), 0);
  assertEquals(await sha256Hex(clouds.stored.get("drive-file")!), await sha256Hex(file));
});

Deno.test("OneDrive: small file is one PUT under the folder path; the .eml path uses readOriginal", async () => {
  const clouds = fakeClouds();
  const file = bytes(5000);
  const { d, reads } = deps([conn("onedrive")], clouds.fetchFn, file);
  const out = await runCloudSave(args({ whole_message: true, folder: "Mail" }), d);
  assertEquals(out.result.isError, false);
  assertEquals(reads, ["eml:m1"]);
  const put = clouds.calls.find((c) => c.url.includes(":/content"))!;
  assertStringIncludes(put.url, "/me/drive/root:/Mail/Hello.eml:/content?@microsoft.graph.conflictBehavior=rename");
  assertEquals(out.result.structuredContent!.mime_type, "message/rfc822");
  assertEquals(await sha256Hex(clouds.stored.get("od-file")!), await sha256Hex(file));
});

Deno.test("OneDrive: above 4 MB an upload session is used, chunks are 320 KiB multiples, no bearer on the session URL", async () => {
  const clouds = fakeClouds();
  const file = bytes(GRAPH_CHUNK_BYTES + 777_777);
  const { d } = deps([conn("onedrive")], clouds.fetchFn, file);
  const out = await runCloudSave(args(), d);
  assertEquals(out.result.isError, false);
  const puts = clouds.calls.filter((c) => c.url === "https://graph.session/1");
  assertEquals(puts.length, 2);
  assertEquals(GRAPH_CHUNK_BYTES % (320 * 1024), 0);
  assert(puts.every((p) => !("authorization" in p.headers)));
  assertEquals(await sha256Hex(clouds.stored.get("od-big")!), await sha256Hex(file));
});

Deno.test("an expired token is refreshed first; Microsoft's rotated refresh token is persisted", async () => {
  const clouds = fakeClouds();
  const c = conn("onedrive", { oauth_token_expires_at: new Date(Date.now() - 1000).toISOString() });
  const { d, persisted } = deps([c], clouds.fetchFn, bytes(100));
  const out = await runCloudSave(args(), d);
  assertEquals(out.result.isError, false);
  assertEquals(persisted[0].oauth_access_token, "enc:fresh-token");
  assertEquals(persisted[0].oauth_refresh_token, "enc:rotated");
  const refresh = clouds.calls[0];
  assertStringIncludes(refresh.url, "login.microsoftonline.com/common/oauth2/v2.0/token");
  assertStringIncludes(String(refresh.body), "Files.ReadWrite");
});

Deno.test("a 401 on a token that looked valid gets one forced refresh and a retry", async () => {
  const clouds = fakeClouds({ failFirstUpload401: true });
  const c = conn("google_drive", { oauth_access_token: "enc:old-token" });
  const { d } = deps([c], clouds.fetchFn, bytes(100));
  const out = await runCloudSave(args(), d);
  assertEquals(out.result.isError, false);
  assert(clouds.calls.some((x) => x.url.startsWith("https://oauth2.googleapis.com/token")));
});

Deno.test("a revoked grant marks the connection and says to reconnect", async () => {
  const fetchFn = (() =>
    Promise.resolve(new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }))) as typeof fetch;
  const c = conn("google_drive", { oauth_token_expires_at: null });
  const { d, errors } = deps([c], fetchFn, bytes(10));
  const out = await runCloudSave(args(), d);
  assertEquals(out.logErrorCode, "cloud_auth_failed");
  assertStringIncludes(out.result.content[0].text, SETTINGS.replace("choose", "google_drive"));
  assertEquals(errors.length, 1);
});

Deno.test("a read failure from the mailbox passes through as its own error", async () => {
  const clouds = fakeClouds();
  const { d } = deps([conn("google_drive")], clouds.fetchFn, bytes(10), {
    readAttachment: () => Promise.reject(new SourceReadError("{\"error\":\"attachment_index_out_of_range\"}", "attachment_index_out_of_range")),
  });
  const out = await runCloudSave(args(), d);
  assertEquals(out.logErrorCode, "attachment_index_out_of_range");
  assertEquals(clouds.calls.length, 0);
});

Deno.test("choosing a connection", () => {
  assertEquals(chooseConnection([conn("google_drive"), conn("onedrive")], null, SETTINGS).ok, false);
  const both = chooseConnection([conn("google_drive"), conn("onedrive")], "onedrive", SETTINGS);
  assert(both.ok && both.connection.provider === "onedrive");
  const missing = chooseConnection([conn("google_drive")], "onedrive", SETTINGS);
  assert(!missing.ok && missing.code === "cloud_storage_not_connected");
  assertStringIncludes(missing.ok ? "" : missing.message, "Google Drive is connected");
});

Deno.test("argument parsing", () => {
  assertEquals(parseCloudSaveArgs({}).ok, false);
  assertEquals(parseCloudSaveArgs({ message_id: "x", attachment_index: -1 }).ok, false);
  assertEquals(parseCloudSaveArgs({ message_id: "x", destination: "dropbox" }).ok, false);
  const drive = parseCloudSaveArgs({ message_id: "x", destination: "Google Drive" });
  assert(drive.ok && drive.value.destination === "google_drive");
  assertEquals(parseFolderPath("/a//b/ ").ok, true);
  assertEquals(parseFolderPath("a/../b").ok, false);
  assertEquals(sanitizeFileName('a:b*c?.pdf'), "a_b_c_.pdf");
  assertEquals(sanitizeFileName(" . "), "attachment");
});

Deno.test("the .eml name comes from the subject", () => {
  const raw = new TextEncoder().encode("From: a@b\r\nSubject: Re: Invoice\r\n 42\r\n\r\nbody");
  assertEquals(rawSubjectOf(raw), "Re: Invoice 42");
  assertEquals(emlFileName("Re: Invoice 42"), "Re_ Invoice 42.eml");
  assertEquals(emlFileName(null), "email.eml");
});

Deno.test("a Microsoft account with no OneDrive (no SPO license) gets a plain answer", async () => {
  const fetchFn = (() =>
    Promise.resolve(
      new Response(JSON.stringify({ error: { code: "BadRequest", message: "Tenant does not have a SPO license." } }), { status: 400 }),
    )) as typeof fetch;
  const { d, errors } = deps([conn("onedrive")], fetchFn, bytes(10));
  const out = await runCloudSave(args(), d);
  assertEquals(out.logErrorCode, "cloud_storage_unavailable");
  assertEquals(errors.length, 1);
  assertEquals(out.result._meta?.connect_url, SETTINGS.replace("choose", "onedrive"));
  assertStringIncludes(out.result.content[0].text, "Nothing was saved.");
  assertStringIncludes(out.result.content[0].text, "includes no OneDrive");
  assert(!out.result.content[0].text.includes("SPO"));
});

Deno.test("OneDrive's authority is common unless overridden, never the mailbox tenant", () => {
  assertEquals(cloudMicrosoftTenant(undefined), "common");
  assertEquals(cloudMicrosoftTenant(""), "common");
  assertEquals(cloudMicrosoftTenant(" organizations "), "organizations");
});

Deno.test("the scope hint says what to do, in plain words", () => {
  assertStringIncludes(CLOUD_SAVE_SCOPE_HINT, "manage:folders");
  assertStringIncludes(CLOUD_SAVE_SCOPE_HINT, "Full access");
  assertStringIncludes(CLOUD_SAVE_SCOPE_HINT, "Nothing was saved.");
  assert(!/[—<>]/.test(CLOUD_SAVE_SCOPE_HINT));
});

Deno.test("setup links target only the requested provider and keep the save in chat", async () => {
  for (const destination of ["google_drive", "onedrive"] as const) {
    const clouds = fakeClouds();
    const other = destination === "google_drive" ? "onedrive" : "google_drive";
    for (const rows of [[conn(other)], [conn(destination, { status: "error" })]]) {
      const { d, reads } = deps(rows, clouds.fetchFn, bytes(10));
      const out = await runCloudSave(args({ destination, save_as: "private.pdf", folder: "secret" }), d);
      const url = SETTINGS.replace("choose", destination);
      assertEquals(out.result._meta?.connect_url, url);
      const text = out.result.content[0].text;
      assertStringIncludes(text, url);
      assertStringIncludes(text, "Wait for the user");
      assertStringIncludes(text, String(out.result._meta?.idempotency_key));
      assert(!text.includes("private.pdf") && !text.includes("secret"));
      assertEquals(reads, []);
      assertEquals(clouds.calls, []);
    }
  }
});

Deno.test("two drives need a choice, not another grant or a fresh retry key", async () => {
  const { d, reads } = deps([conn("google_drive"), conn("onedrive")], fakeClouds().fetchFn, bytes(10));
  const out = await runCloudSave(args({ idempotency_key: "original" }), d);
  assertEquals(out.logErrorCode, "cloud_storage_choose_destination");
  assertEquals(out.result._meta?.connect_url, undefined);
  assertEquals(out.result._meta?.idempotency_key, "original");
  assertEquals(reads, []);
});

Deno.test("lost upload response never recommends a blind retry", async () => {
  const { d } = deps([conn("google_drive")], (() => Promise.reject(new Error("reset"))) as typeof fetch, bytes(10));
  const out = await runCloudSave(args(), d);
  assertEquals(out.logErrorCode, "cloud_upload_failed");
  assertStringIncludes(out.result.content[0].text, "Do not retry automatically");
  assertEquals(out.result._meta?.connect_url, undefined);
});
