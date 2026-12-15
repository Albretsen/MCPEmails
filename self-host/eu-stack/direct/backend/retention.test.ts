import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { sweep } from "./retention.ts";

const folder = crypto.randomUUID();
const file = crypto.randomUUID();
const old = new Date(0).toISOString();
const now = 2 * 60 * 60 * 1000;
const fresh = new Date(now).toISOString();
const path = folder + "/" + file;
const expired = { name: file, id: file, storage_path: path, created_at: old, updated_at: old };

Deno.test("retention removes only stale UUID objects and expires slots only after object removal", async () => {
  const calls: string[] = [];
  await sweep((url, method, body) => {
    if (method === "POST") {
      if (!(body as { prefix: string }).prefix) return Promise.resolve([{ ...expired, name: folder, id: null }]);
      return Promise.resolve([expired, { ...expired, name: crypto.randomUUID(), updated_at: fresh }]);
    }
    if (method === "DELETE") {
      if (url.startsWith("/object/")) assertEquals(body, { prefixes: [path] });
      calls.push(url.split("?")[0]);
      return Promise.resolve([]);
    }
    return Promise.resolve([expired]);
  }, now);
  assertEquals(calls, ["/object/attachment-downloads", "/object/attachment-uploads",
    "/object/attachment-uploads", "/attachment_uploads"]);
});

Deno.test("retention refuses unknown paths and keeps slot rows when object deletion fails", async () => {
  for (const storage_path of [path, "../" + file, folder + "/" + crypto.randomUUID()]) {
    const calls: string[] = [];
    await assertRejects(() => sweep((url, method) => {
      if (method === "POST") return Promise.resolve([]);
      if (method === "DELETE") {
        calls.push(url);
        throw new Error("API refused");
      }
      return Promise.resolve([{ ...expired, storage_path }]);
    }, now));
    assertEquals(calls, storage_path === path ? ["/object/attachment-uploads"] : []);
  }
});
