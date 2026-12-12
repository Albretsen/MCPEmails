// Thin PostgREST client, authenticated as service_role like the MCP server.
//
// Retries a request whose connection fails (the gateway restarting, Docker DNS
// not ready yet), never one that got an HTTP answer.

export class RestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export class UnreachableError extends Error {}

export interface RestClient {
  /** JSON request; returns the parsed body, or null for an empty one. */
  request<T = unknown>(path: string, init?: RequestInit): Promise<T>;
  /** Exact row count for a filter, from PostgREST's Content-Range header. */
  count(path: string): Promise<number>;
  /** DELETE that returns how many rows it removed. */
  deleteCounting(path: string): Promise<number>;
}

const RETRIES = 5;

export function createRestClient(baseUrl: string, serviceKey: string, fetchFn: typeof fetch = fetch): RestClient {
  const auth = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };

  async function send(path: string, init: RequestInit): Promise<Response> {
    for (let attempt = 1;; attempt++) {
      try {
        return await fetchFn(`${baseUrl}/${path}`, init);
      } catch (e) {
        if (attempt >= RETRIES) throw new UnreachableError(`database unreachable: ${(e as Error).message}`);
        await new Promise((r) => setTimeout(r, 300 * attempt));
      }
    }
  }

  function totalFrom(res: Response): number {
    return parseInt((res.headers.get("content-range") ?? "").split("/")[1] ?? "0", 10) || 0;
  }

  return {
    async request<T>(path: string, init: RequestInit = {}): Promise<T> {
      const res = await send(path, {
        ...init,
        headers: { ...auth, "Content-Type": "application/json", Prefer: "return=representation", ...init.headers },
      });
      const text = await res.text();
      if (!res.ok) throw new RestError(`PostgREST ${res.status}: ${text.slice(0, 300)}`, res.status);
      return (text ? JSON.parse(text) : null) as T;
    },
    async count(path: string): Promise<number> {
      const res = await send(path, { method: "HEAD", headers: { ...auth, Prefer: "count=exact" } });
      if (!res.ok) throw new RestError(`PostgREST ${res.status}`, res.status);
      return totalFrom(res);
    },
    async deleteCounting(path: string): Promise<number> {
      const res = await send(path, { method: "DELETE", headers: { ...auth, Prefer: "count=exact,return=minimal" } });
      if (!res.ok) throw new RestError(`PostgREST ${res.status}: ${(await res.text()).slice(0, 300)}`, res.status);
      return totalFrom(res);
    },
  };
}
