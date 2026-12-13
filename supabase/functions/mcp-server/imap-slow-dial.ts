// Only race unopened transports. TLS, authentication and commands remain
// strictly single-owner. Neither dial has access to the IMAP credentials.
export async function firstOpenSocket<T extends { close(): void }>(
  direct: Promise<T>,
  alternate: () => Promise<T>,
  delayMs = 3000,
): Promise<{ conn: T; viaRelay: boolean }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let started = false;
  let settled = false;
  return await new Promise<{ conn: T; viaRelay: boolean }>(
    (resolve, reject) => {
      function won(conn: T, viaRelay: boolean) {
        if (settled) {
          try {
            conn.close();
          } catch { /* already closed */ }
          return;
        }
        settled = true;
        resolve({ conn, viaRelay });
      }
      // An early direct failure goes back to the existing fallback classifier.
      // A failed alternate must never cut short a slow but usable direct dial.
      direct.then((conn) => won(conn, false), (err) => {
        if (settled || started) return;
        settled = true;
        reject(err);
      });
      timer = setTimeout(() => {
        started = true;
        Promise.resolve().then(alternate).then(
          (conn) => won(conn, true),
          () => {
            direct.catch((err) => {
              settled = true;
              reject(err);
            });
          },
        );
      }, delayMs);
    },
  ).finally(() => clearTimeout(timer));
}
