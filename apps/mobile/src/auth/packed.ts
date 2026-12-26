/**
 * A request with files as they are. In base64 they are a third larger, and Vercel refuses a body of 4.5 MB or more before
 * our server sees it.
 *
 * The length of the JSON in four bytes, the highest first, then the JSON, then the files one after the other. In the JSON
 * a new file has its `size` in place of its bytes. The server reads it in apps/web/src/lib/mobile/edit-body.ts.
 */
export const packedType = 'application/vnd.mcpemails.edit';
export function packed(body: unknown, files: readonly Uint8Array[]) {
  const json = new TextEncoder().encode(JSON.stringify(body));
  const all = new Uint8Array(files.reduce((sum, file) => sum + file.length, 4 + json.length));
  new DataView(all.buffer).setUint32(0, json.length);
  let at = 4;
  for (const part of [json, ...files]) { all.set(part, at); at += part.length; }
  return all;
}
