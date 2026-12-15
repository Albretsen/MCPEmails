// Direct staging only. The Storage API owns deletion of both bytes and object
// metadata. Always retry a failed removal before releasing its slot.
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const pageSize = 100;
const ttl = 2 * 60 * 60 * 1000;
type Row = { name: string; id: string | null; created_at: string; updated_at: string; storage_path: string };
type Requester = (path: string, method?: string, body?: unknown) => Promise<Row[]>;

async function request(path: string, method = "GET", body?: unknown): Promise<Row[]> {
  const base = path.startsWith("/attachment_uploads?") ? "http://postgrest:3000" : "http://storage:5000";
  const key = Deno.env.get("SERVICE_KEY");
  if (!key) throw new Error("missing key");
  const response = await fetch(base + path, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { apikey: key, authorization: "Bearer " + key, "content-type": "application/json" },
    redirect: "error", signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("retention API failure");
  if (response.status === 204) return [];
  const result = await response.json();
  if (!Array.isArray(result)) throw new Error("invalid inventory");
  return result;
}

export async function sweep(api: Requester, now: number) {
  const cutoff = now - ttl;
  async function list(bucket: string, prefix: string) {
    const items = [];
    for (let offset = 0;; offset += pageSize) {
      const page = await api("/object/list/" + bucket, "POST", {
        prefix, limit: pageSize, offset, sortBy: { column: "name", order: "asc" },
      });
      items.push(...page);
      if (page.length < pageSize) return items;
    }
  }
  for (const bucket of ["attachment-downloads", "attachment-uploads"]) {
    for (const dir of await list(bucket, "")) {
      if (!uuid.test(dir.name) || dir.id !== null) throw new Error("unexpected namespace");
      const stale = [];
      for (const file of await list(bucket, dir.name + "/")) {
        if (!uuid.test(file.name) || !file.id) throw new Error("unexpected object");
        const timestamp = Math.max(Date.parse(file.created_at), Date.parse(file.updated_at));
        if (!Number.isFinite(timestamp)) throw new Error("invalid timestamp");
        if (timestamp <= cutoff) stale.push(dir.name + "/" + file.name);
      }
      while (stale.length) await api("/object/" + bucket, "DELETE", { prefixes: stale.splice(0, pageSize) });
    }
  }
  const expired = "expires_at=lt." + new Date(now).toISOString();
  const slots = await api("/attachment_uploads?" + expired + "&select=id,storage_path&limit=100&order=expires_at.asc");
  if (slots.length) {
    const prefixes = slots.map(({ id, storage_path }) => {
      if (!id || !uuid.test(id) || !uuid.test(storage_path.split("/")[0]) ||
        storage_path !== storage_path.split("/")[0] + "/" + id) throw new Error("invalid slot");
      return storage_path;
    });
    await api("/object/attachment-uploads", "DELETE", { prefixes });
    await api("/attachment_uploads?" + expired + "&id=in.(" + slots.map(s => s.id).join(",") + ")", "DELETE");
  }
}

if (import.meta.main) {
  while (true) {
    try {
      await sweep(request, Date.now());
      await Deno.writeTextFile("/tmp/ok", String(Date.now()));
    } catch {
      // Liveness expires if a retry cannot finish. No provider data in logs.
    }
    await new Promise(resolve => setTimeout(resolve, 60000));
  }
}
