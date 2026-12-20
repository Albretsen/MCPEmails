type Failure =
  | "approval"
  | "expired"
  | "access"
  | "conflict"
  | "provider"
  | "unknown_outcome"
  | "limit"
  | "invalid";
export class CalendarError extends Error {
  readonly reason: Failure;
  constructor(message: string, reason: Failure = "invalid") {
    super(message);
    this.reason = reason;
  }
}

// Persist only a fixed category. Never copy provider text, grant IDs or request data.
export function operationCode(area: "contacts" | "calendar", error: unknown) {
  return area + "_" + (error instanceof CalendarError ? error.reason : "error");
}
export function requireValid(
  ok: unknown,
  message: string,
  reason?: Failure,
): asserts ok {
  if (!ok) throw new CalendarError(message, reason);
}
export async function request(
  url: string,
  init: RequestInit,
  transport: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  const refresh = init.body instanceof URLSearchParams &&
    init.body.get("grant_type") === "refresh_token";
  const mutation = ["POST", "PATCH", "PUT", "DELETE"].includes(
    init.method?.toUpperCase() ?? "GET",
  ) &&
    !refresh;
  let response: Response;
  try {
    response = await transport(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
  } catch (error) {
    if (error instanceof CalendarError) throw error;
    throw new CalendarError(
      mutation
        ? "Outcome unknown. Check the provider before retrying."
        : "Provider request failed.",
      mutation ? "unknown_outcome" : "provider",
    );
  }
  requireValid(
    response.ok,
    response.status === 412
      ? "Event changed. Read again and request fresh approval."
      : response.status === 401 || response.status === 403 ||
          (refresh && response.status === 400)
      ? "Check provider permissions or reconnect."
      : "Provider request failed (" + response.status +
        "). Check the calendar before retrying.",
    response.status === 412 || response.status === 409
      ? "conflict"
      : response.status === 401 || response.status === 403 ||
          (refresh && response.status === 400)
      ? "access"
      : mutation && response.status >= 500
      ? "unknown_outcome"
      : "provider",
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
