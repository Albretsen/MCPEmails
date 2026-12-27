/**
 * A Brevo that remembers, for tests: campaigns are stored, changed and read
 * back the way the client calls for them. It has no tests of its own and the
 * app never imports it.
 */

export interface BrevoCampaign {
  id: number;
  status: string;
  subject?: string;
  previewText?: string;
  sender?: { name: string; email: string };
  replyTo?: string;
  htmlContent?: string;
  recipients?: { lists: number[]; exclusionLists: number[] };
  scheduledAt?: string;
}

/** What the client sends when it creates or changes a campaign, or a list. */
export interface BrevoBody {
  subject?: string;
  previewText?: string;
  sender?: { name: string; email: string };
  replyTo?: string;
  htmlContent?: string;
  recipients?: { listIds: number[] };
  scheduledAt?: string;
  status?: string;
  emails?: string[];
}

/** Runs before each call. What it answers is used instead of the pretend Brevo's own answer. */
export type BrevoHook = (
  method: string,
  path: string,
  body: BrevoBody | undefined,
) => Response | void | Promise<Response | void>;

export const reply = (status: number, body: unknown = {}) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status });

/** Only what was sent changes. An empty preview text is something that was sent. */
function changes(b: BrevoBody): Partial<BrevoCampaign> {
  return {
    ...(b.subject ? { subject: b.subject } : {}),
    ...(b.previewText !== undefined ? { previewText: b.previewText } : {}),
    ...(b.sender ? { sender: b.sender } : {}),
    ...(b.replyTo ? { replyTo: b.replyTo } : {}),
    ...(b.htmlContent ? { htmlContent: b.htmlContent } : {}),
    ...(b.recipients ? { recipients: { lists: b.recipients.listIds, exclusionLists: [] } } : {}),
  };
}

export interface BrevoServer {
  campaigns: Map<number, BrevoCampaign>;
  /** The id the next campaign gets. */
  next: number;
  removed: string[];
  /** "METHOD /path", in order. */
  calls: string[];
  before: BrevoHook | null;
  fetch: typeof fetch;
}

export function brevoServer(): BrevoServer {
  const list = { id: 3, name: "Regulars", uniqueSubscribers: 1200 };
  const s: BrevoServer = {
    campaigns: new Map(),
    next: 5,
    removed: [],
    calls: [],
    before: null,
    fetch: (async (input: string | URL | Request, init: RequestInit = {}) => {
      const path = new URL(String(input)).pathname.replace("/v3", "");
      const method = init.method ?? "GET";
      const body: BrevoBody | undefined = init.body ? JSON.parse(init.body as string) : undefined;
      s.calls.push(`${method} ${path}`);
      const early = await s.before?.(method, path, body);
      if (early) return early;
      if (path === "/account") {
        return reply(200, {
          organization_id: "org1",
          companyName: "Bakery",
          plan: [{ type: "free" }],
          dateTimePreferences: { timezone: "Europe/Oslo" },
          address: { street: "12 Harbour Lane", zipCode: "0123", city: "Exampletown" },
        });
      }
      if (path === "/contacts/lists") return reply(200, { lists: [list], count: 1 });
      if (path === "/contacts/lists/3") return reply(200, list);
      if (path === "/contacts/lists/3/contacts/remove") {
        const emails = body?.emails ?? [];
        s.removed.push(...emails);
        return reply(201, { contacts: { success: emails, failure: [] } });
      }
      if (path === "/senders") {
        return reply(200, { senders: [{ name: "Bakery", email: "hello@bakery.example", active: true }] });
      }
      if (path === "/emailCampaigns" && method === "POST") {
        const id = s.next++;
        s.campaigns.set(id, { ...changes(body ?? {}), id, status: "draft" });
        return reply(201, { id });
      }
      if (path === "/emailCampaigns") return reply(200, { campaigns: [...s.campaigns.values()].reverse() });
      const [, id, tail] = /^\/emailCampaigns\/(\d+)(\/\w+)?$/.exec(path) ?? [];
      const campaign = s.campaigns.get(Number(id));
      if (!campaign) return reply(404);
      if (method === "GET") return reply(200, campaign);
      if (tail === "/status") {
        if (campaign.status === "queued" && body?.status === "draft") {
          return reply(400, { code: "invalid_parameter", message: "draft is an invalid status for scheduled campaign" });
        }
        campaign.status = body?.status ?? campaign.status;
        if (campaign.status === "draft") delete campaign.scheduledAt;
        return reply(204);
      }
      if (tail === "/sendTest") return reply(204);
      Object.assign(campaign, changes(body ?? {}));
      if (body?.scheduledAt) Object.assign(campaign, { status: "queued", scheduledAt: body.scheduledAt });
      return reply(204);
    }) as typeof fetch,
  };
  return s;
}
