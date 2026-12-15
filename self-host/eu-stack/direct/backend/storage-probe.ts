// Run inside mcp with the synthetic fixture. Never print provider errors,
// object names, signed URLs or bearer credentials. No mailbox operations.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { issueUploadSlot, resolveUploadedAttachment, supabaseUploadStore } from "./mcp-server/attachment-uploads.ts";
import { issueDownloadTarget, supabaseDownloadStore } from "./mcp-server/files-downloads.ts";

const api = "http://backend:8080";
const origin = "https://staging.mcpemails.com";
const workspaceId = "00000000-0000-0000-0000-000000000001";
const filename = "synthetic.txt";
const mimeType = "text/plain";
const content = "synthetic EU probe " + crypto.randomUUID();
const bytes = new TextEncoder().encode(content);
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const slotId = crypto.randomUUID();
let step = "environment";
function check(ok: unknown) {
  if (!ok) throw new Error("failed check");
}
function publish(signed: string, bucket: string) {
  const url = new URL(signed);
  check(url.origin === api && url.pathname.startsWith("/storage/v1/object/" + bucket + "/" + workspaceId + "/"));
  check(url.searchParams.has("token"));
  return origin + url.pathname + url.search;
}
async function call(url: string, init: RequestInit = {}) {
  return await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000), ...init });
}
async function run() {
  check(Deno.env.get("SUPABASE_URL") === api && Deno.env.get("MCP_EU_DIRECT") === "1");
  check(await (await call(origin + "/.well-known/eu-staging")).text() === "eu-staging:staging.mcpemails.com");
  const db = createClient(api, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const workspace = await db.from("workspaces").select("slug,owner_id").eq("id", workspaceId).single();
  check(workspace.data?.slug === "eu-staging" && workspace.data?.owner_id === workspaceId);
  const upload = supabaseUploadStore(db, api, key);
  const download = supabaseDownloadStore(db, api);
  const put = { method: "PUT", body: bytes, headers: { "content-type": mimeType } };
  let path = "";
  try {
    step = "create slot";
    const slot = await issueUploadSlot(upload, {
      id: slotId, workspaceId, apiKeyId: null, inboxId: null, appUrl: origin,
      request: { filename, mime_type: mimeType, size_bytes: bytes.length },
    });
    const url = publish(slot.put_url, "upload/sign/attachment-uploads");
    step = "denied unsigned upload";
    check(!(await call(url.split("?")[0], put)).ok);
    step = "signed PUT";
    const sent = await call(url, put);
    step += " " + sent.status;
    check(sent.ok);
    step = "duplicate PUT";
    check(!(await call(url, put)).ok);
    step = "resolve upload";
    const file = await resolveUploadedAttachment(upload, { workspaceId, uploadId: slotId, budgetBytes: bytes.length });
    check(atob(file.data) === content);
    step = "extract";
    const extracted = await (await call(api + "/functions/v1/attachment-extract", {
      method: "POST", body: bytes,
      headers: { authorization: "Bearer " + key, "X-Filename": filename, "X-Mime-Type": mimeType },
    })).json();
    check(extracted.outcome === "ok" && extracted.text.trim() === content);
    step = "download target";
    const target = await issueDownloadTarget({
      ...download,
      listOlderThan: async () => [],
      put: async (p, b, type) => { path = p; await download.put(p, b, type); },
    }, { workspaceId, filename, mimeType, bytes });
    const get = publish(target.url, "sign/attachment-downloads");
    step = "denied unsigned download";
    check(!(await call(get.split("?")[0])).ok);
    check(!(await call(origin + "/storage/v1/object/public/attachment-downloads/" + path)).ok);
    step = "signed GET";
    const response = await call(get);
    check(response.ok && await response.text() === content);
    step = "download headers";
    check(response.headers.get("cache-control")?.includes("no-store"));
    check(response.headers.get("content-disposition") === "attachment");
    check(response.headers.get("content-security-policy")?.includes("sandbox"));
    step = "expiry";
    const short = publish(await download.sign(path, 1), "sign/attachment-downloads");
    await new Promise(resolve => setTimeout(resolve, 2500));
    check(!(await call(short)).ok);
  } finally {
    if (path) await download.remove([path]);
    await upload.removeObjects([workspaceId + "/" + slotId]);
    await upload.deleteRows([slotId]);
    check(!await upload.get(slotId));
  }
}
try {
  await run();
  console.log("Signed TLS upload, exact bytes, extraction, signed TLS download, expiry and denial checks passed");
} catch {
  console.error("Failed at " + step);
  Deno.exit(1);
}
