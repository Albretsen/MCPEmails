/**
 * MailerLite (new API, connect.mailerlite.com). Groups are the lists. There is
 * no endpoint for the account, the senders or a test.
 */
import {
  LIMITS, PlatformError, type Campaign, type CampaignState, type CampaignSummary, type DraftInput,
  type PlatformClient, type PlatformSecret, type Sender,
} from "../contract.ts";
import type { PlatformDeps } from "./index.ts";
import { iso, num, onQuarter, orTooLate, request, seg, totals, type Call } from "./http.ts";
import { md5 } from "./md5.ts";

/** Names for UTC in MailerLite's zone list, with zones that never leave it as a fallback. */
const UTC_ZONES = ["UTC", "Etc/UTC", "Atlantic/Reykjavik", "Africa/Abidjan"];

// deno-lint-ignore no-explicit-any
function stateOf(c: any): CampaignState {
  if (c.is_currently_sending_out) return "sending";
  if (c.is_stopped) return "paused";
  return c.status === "draft" ? "draft" : c.status === "ready" ? "scheduled" : c.status === "sent" ? "sent" : "unknown";
}

/** MailerLite writes UTC times without saying so. */
const time = (value: unknown) => typeof value === "string" ? iso(`${value.replace(" ", "T")}Z`) : null;

/** The operators that mean "is in". Anything else ("not in", ...) must never be read as "in". */
const IN_GROUP = ["in_any", "in_all"];

/** The one group a campaign goes to. Null when it is several, a segment, or anything else. */
// deno-lint-ignore no-explicit-any
function groupOf(c: any): string | null {
  if (c.segments?.length) return null;
  const rules = (c.filter ?? []).flat();
  if (rules.length > 1) return null;
  // Either shape MailerLite uses may be there. Both must name the same single group.
  // deno-lint-ignore no-explicit-any
  const ids = new Set<string>((c.groups ?? []).map((g: any) => String(g.id ?? g)));
  if (rules.length) {
    const [target, named] = rules[0]?.args ?? [];
    if (!IN_GROUP.includes(rules[0]?.operator) || target !== "groups" || !Array.isArray(named) || !named.length) {
      return null;
    }
    for (const id of named) ids.add(String(id));
  }
  return ids.size === 1 ? [...ids][0] : null;
}

export function mailerlite(secret: PlatformSecret, deps: PlatformDeps): PlatformClient {
  const token = secret.kind === "key" ? secret.key : secret.accessToken;
  const id = (value: string) => seg("mailerlite", value);
  // deno-lint-ignore no-explicit-any
  const call = (method: Call["method"], path: string, extra: Partial<Call> = {}): Promise<any> =>
    request("mailerlite", deps.fetch, {
      method,
      url: `https://connect.mailerlite.com/api${path}`,
      headers: { authorization: `Bearer ${token}` },
      ...extra,
    });

  // deno-lint-ignore no-explicit-any
  async function groups(): Promise<any[]> {
    return (await call("GET", `/groups?limit=${LIMITS.lists}`)).data ?? [];
  }

  // deno-lint-ignore no-explicit-any
  function summary(c: any): CampaignSummary {
    const state = stateOf(c);
    return {
      id: String(c.id),
      state,
      subject: c.emails?.[0]?.subject ?? "",
      audienceName: null,
      sendAt: state === "scheduled" ? time(c.scheduled_for) : null,
      sentAt: state === "sent" ? time(c.finished_at) : null,
      people: (state === "sent" ? num(c.stats?.sent) : undefined) ?? null,
      editUrl: null,
    };
  }

  async function read(campaignId: string, options?: { content?: boolean }): Promise<Campaign> {
    const c = (await call("GET", `/campaigns/${id(campaignId)}`)).data;
    const email = c.emails?.[0] ?? {};
    const listId = groupOf(c);
    const audienceName = listId ? (await groups()).find((g) => String(g.id) === listId)?.name ?? null : null;
    return {
      ...summary(c),
      audienceName,
      // MailerLite has no preview text field: the preheader is part of the HTML.
      previewText: null,
      // The API docs show `content` only in what is sent, not in this answer, and
      // there is no other call that gives it. Missing or empty is "not told".
      html: options?.content && typeof email.content === "string" && email.content ? email.content : null,
      text: options?.content ? email.plain_text ?? null : null,
      audience: listId ? { listId, partId: null } : null,
      fromName: email.from_name ?? "",
      fromEmail: email.from ?? "",
      replyTo: email.reply_to || email.from || "",
    };
  }

  function campaignBody(draft: DraftInput) {
    if (draft.audience.partId) {
      throw new PlatformError("mailerlite", "refused", "Parts of a list are not supported for MailerLite.");
    }
    return {
      name: draft.title,
      emails: [{
        subject: draft.subject,
        from_name: draft.fromName,
        from: draft.fromEmail,
        ...(draft.replyTo && draft.replyTo !== draft.fromEmail ? { reply_to: draft.replyTo } : {}),
        content: draft.html,
      }],
      groups: [id(draft.audience.listId)],
    };
  }

  const state = (campaignId: string) => async () => (await read(campaignId)).state;

  return {
    async account() {
      // No account endpoint. Campaigns carry the account id; before the first one
      // the token is all that tells accounts apart.
      const answer = await call("GET", "/campaigns?limit=1", { account: true });
      const accountId = answer.data?.[0]?.account_id;
      return {
        id: accountId ? String(accountId) : `token-${md5(token)}`,
        name: "MailerLite account",
        timeZone: null,
        postalAddress: null,
        canSchedule: null,
        planName: null,
      };
    },

    async lists() {
      return (await groups()).map((g) => ({
        id: String(g.id),
        name: g.name,
        people: num(g.active_count) ?? null,
        reason: null,
        defaultFrom: null,
        parts: [],
        partsCut: false,
      }));
    },

    async count({ listId, partId }) {
      const group = (await groups()).find((g) => String(g.id) === listId);
      if (!group || partId) throw new PlatformError("mailerlite", "not_found");
      return { listName: group.name, partName: null, people: num(group.active_count) ?? null };
    },

    /**
     * There is no senders endpoint. MailerLite only sends from a verified
     * address, so the From addresses of campaigns it has sent are verified ones.
     * An account that has sent nothing has none.
     */
    async senders() {
      const answer = await call("GET", "/campaigns?filter[status]=sent&limit=25");
      const senders = new Map<string, Sender>();
      for (const c of answer.data ?? []) {
        for (const e of c.emails ?? []) {
          if (e.from) senders.set(e.from.toLowerCase(), { email: e.from, name: e.from_name ?? "", verified: true });
        }
      }
      return [...senders.values()];
    },

    async createDraft(draft, made) {
      const created = await call("POST", "/campaigns", { json: { type: "regular", ...campaignBody(draft) } });
      const newId = created?.data?.id;
      if (!newId) throw new PlatformError("mailerlite", "unknown_outcome");
      await made(String(newId));
    },

    async updateDraft(campaignId, draft) {
      const body = campaignBody(draft);
      await orTooLate(
        "mailerlite",
        () => call("PUT", `/campaigns/${id(campaignId)}`, { json: body, discard: true }),
        state(campaignId),
        ["scheduled", "sending", "sent", "paused"],
      );
    },

    read,

    async recent(limit) {
      // Without a filter the list has every status.
      const answer = await call("GET", `/campaigns?limit=${Math.trunc(limit)}`);
      return (answer.data ?? []).map(summary);
    },

    sendTest() {
      return Promise.reject(new PlatformError("mailerlite", "refused", "no_test"));
    },

    async schedule(campaignId, at) {
      const [date, clock] = onQuarter("mailerlite", at).split("T");
      const zones = (await call("GET", "/timezones")).data ?? [];
      // deno-lint-ignore no-explicit-any
      const zone = UTC_ZONES.map((name) => zones.find((z: any) => z.name === name)).find(Boolean);
      if (!zone) throw new PlatformError("mailerlite", "unavailable");
      const schedule = { date, hours: clock.slice(0, 2), minutes: clock.slice(3, 5), timezone_id: Number(zone.id) };
      await orTooLate(
        "mailerlite",
        () =>
          call("POST", `/campaigns/${id(campaignId)}/schedule`, {
            json: { delivery: "scheduled", schedule },
            discard: true,
          }),
        state(campaignId),
        ["sending", "sent"],
      );
    },

    async unschedule(campaignId) {
      await orTooLate(
        "mailerlite",
        () => call("POST", `/campaigns/${id(campaignId)}/cancel`, { discard: true }),
        state(campaignId),
        ["sending", "sent"],
      );
    },

    async results(campaignId) {
      const c = (await call("GET", `/campaigns/${id(campaignId)}`)).data;
      if (stateOf(c) !== "sent") return totals(deps.now(), {});
      const s = c.stats ?? {};
      const hard = num(s.hard_bounces_count);
      const soft = num(s.soft_bounces_count);
      return totals(deps.now(), {
        recipients: num(s.sent),
        clicked: num(s.unique_clicks_count),
        unsubscribed: num(s.unsubscribes_count),
        bounced: hard === undefined || soft === undefined ? undefined : hard + soft,
        complaints: num(s.spam_count),
      });
    },

    /**
     * Two requests, because the change takes an id and only the lookup takes an
     * address. The one-call upsert would ADD an unknown address to the account.
     * The person found is used for the id and the group check, then dropped.
     */
    async unsubscribe(listId, email) {
      const found = (await call("GET", `/subscribers/${encodeURIComponent(email)}`)).data;
      // deno-lint-ignore no-explicit-any
      const inList = !Array.isArray(found?.groups) || found.groups.some((g: any) => String(g.id) === listId);
      if (!found?.id || !inList) throw new PlatformError("mailerlite", "not_found");
      await call("PUT", `/subscribers/${id(String(found.id))}`, { json: { status: "unsubscribed" }, discard: true });
    },
  };
}
