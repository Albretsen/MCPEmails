// Expo File.write is asynchronous. Handing the URI to the native viewer before
// it resolves can expose a missing or partially written file.
export async function writePreviewCopy(
  file: { write(data: string | Uint8Array): Promise<void>; delete(): void },
  data: string | Uint8Array,
  current: () => boolean,
) {
  let ready = false;
  try {
    await file.write(data);
    ready = current();
    return ready;
  } finally {
    if (!ready) {
      try { file.delete(); } catch { /* Cache entry may not exist. */ }
    }
  }
}
