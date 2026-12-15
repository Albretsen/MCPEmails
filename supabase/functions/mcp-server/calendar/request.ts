export class CalendarError extends Error {}
export function requireValid(ok: unknown, message: string): asserts ok {
  if (!ok) throw new CalendarError(message);
}
export async function request(
  url: string,
  init: RequestInit,
  transport: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  const response = await transport(url, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  requireValid(
    response.ok,
    response.status === 412
      ? "Event changed. Read again and request fresh approval."
      : response.status === 401 || response.status === 403
      ? "Check provider permissions or reconnect."
      : "Provider request failed (" + response.status +
        "). Check the calendar before retrying.",
  );
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let text = "", size = 0;
  while (reader) {
    const { value, done } = await reader.read();
    if (done) break;
    if ((size += value.length) > 3000000) {
      await reader.cancel();
      throw new CalendarError("Too much calendar data. Narrow the window.");
    }
    text += decoder.decode(value, { stream: true });
  }
  return { text: text + decoder.decode(), headers: response.headers };
}
