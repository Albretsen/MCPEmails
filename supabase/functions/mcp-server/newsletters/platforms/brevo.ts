/**
 * Brevo API v3. Lists only: Brevo's segments belong to the account, not to a
 * list, so there are no parts in this version. No plain text can be sent.
 */
import {
  LIMITS, PlatformError, type Campaign, type CampaignState, type CampaignSummary, type DraftInput,
  type PlatformClient, type PlatformSecret,
} from "../contract.ts";
import type { PlatformDeps } from "./index.ts";
import { iso, num, onQuarter, afterChange, orTooLate, request, seg, totals, type Call } from "./http.ts";

// archive, in_review, cancelling and cancelled stay "unknown": a state is never guessed.
const STATES: Record<string, CampaignState> = {
  draft: "draft", queued: "scheduled", suspended: "paused", in_process: "sending", sent: "sent",
};

const PLANS: Record<string, string> = { free: "Free", subscription: "Subscription", payAsYouGo: "Pay as you go" };

/** `secret` is asked for every call, so a renewed sign-in is picked up. */
export function brevo(secret: () => Promise<PlatformSecret>, deps: PlatformDeps): PlatformClient {
  const id = (value: string) => seg("brevo", value);
  // deno-lint-ignore no-explicit-any
  async function call(method: Call["method"], path: string, extra: Partial<Call> = {}): Promise<any> {
    const s = await secret();
    const headers: Record<string, string> = s.kind === "key"
      ? { "api-key": s.key }
      : { authorization: `Bearer ${s.accessToken}` };
    return request("brevo", deps.fetch, { method, url: `https://api.brevo.com/v3${path}`, headers, ...extra });
  }

  // deno-lint-ignore no-explicit-any
  function summary(c: any): CampaignSummary {
    const state = Object.hasOwn(STATES, c.status) ? STATES[c.status] : "unknown";
    const sent = num(c.statistics?.globalStats?.sent);
    return {
      id: String(c.id),
      state,
      subject: c.subject ?? "",
      audienceName: null,
      sendAt: state === "scheduled" ? iso(c.scheduledAt) : null,
      sentAt: state === "sent" ? iso(c.sentDate) : null,
      // Brevo gives no count before sending, and a 0 here would not be one.
      people: state === "sent" && sent ? sent : null,
      editUrl: null,
    };
  }

  async function read(campaignId: string, options?: { content?: boolean }): Promise<Campaign> {
    const c = await call("GET", `/emailCampaigns/${id(campaignId)}${options?.content ? "" : "?excludeHtmlContent=true"}`);
    const r = c.recipients ?? {};
    const lists: unknown[] = r.lists ?? [];
    // Only one whole list can be named. Several lists, segments or exclusions cannot.
    const narrowed = [r.segments, r.segmentIds, r.exclusionLists, r.excludedSegments].some((x) => x?.length);
    const listId = lists.length === 1 && !narrowed ? String(lists[0]) : null;
    let audienceName: string | null = null;
    if (listId) {
      try {
        audienceName = (await call("GET", `/contacts/lists/${id(listId)}`)).name ?? null;
      } catch (error) {
        if (!(error instanceof PlatformError && error.kind === "not_found")) throw error;
      }
    }
    return {
      ...summary(c),
      audienceName,
      previewText: c.previewText ?? "",
      html: options?.content ? c.htmlContent ?? "" : null,
      text: options?.content ? "" : null,
      audience: listId ? { listId, partId: null } : null,
      fromName: c.sender?.name ?? "",
      fromEmail: c.sender?.email ?? "",
      replyTo: c.replyTo ?? "",
    };
  }

  function campaignBody(draft: DraftInput, update = false) {
    if (draft.audience.partId) throw new PlatformError("brevo", "refused", "Parts of a list are not supported for Brevo.");
    return {
      name: draft.title,
      subject: draft.subject,
      // An update must say "empty" out loud, or Brevo keeps the old preview text.
      ...(update || draft.previewText ? { previewText: draft.previewText } : {}),
      sender: { name: draft.fromName, email: draft.fromEmail },
      replyTo: draft.replyTo,
      htmlContent: draft.html,
      recipients: { listIds: [Number(id(draft.audience.listId))] },
      // Without it `{{ mirror }}` leads nowhere.
      mirrorActive: true,
    };
  }

  const state = (campaignId: string) => async () => (await read(campaignId)).state;

  return {
    async account() {
      const a = await call("GET", "/account", { account: true });
      const address = a.address ?? {};
      const town = [address.zipCode, address.city].filter(Boolean).join(" ");
      // deno-lint-ignore no-explicit-any
      const plan = (a.plan ?? []).find((p: any) => Object.hasOwn(PLANS, p.type));
      return {
        id: String(a.organization_id ?? a.email),
        name: a.companyName || "Brevo account",
        timeZone: a.dateTimePreferences?.timezone || null,
        postalAddress: address.street
          ? [a.companyName, address.street, town, address.country].filter(Boolean).join(", ")
          : null,
        canSchedule: null,
        planName: plan ? PLANS[plan.type] : null,
      };
    },

    async lists() {
      // deno-lint-ignore no-explicit-any
      const rows: any[] = [];
      for (let offset = 0; offset < LIMITS.lists; offset += 50) {
        const answer = await call("GET", `/contacts/lists?limit=50&offset=${offset}`);
        rows.push(...(answer.lists ?? []));
        if (rows.length >= (answer.count ?? 0)) break;
      }
      return rows.map((l) => ({
        id: String(l.id),
        name: l.name,
        people: num(l.uniqueSubscribers) ?? num(l.totalSubscribers) ?? null,
        reason: null,
        defaultFrom: null,
        parts: [],
        partsCut: false,
      }));
    },

    async count({ listId, partId }) {
      if (partId) throw new PlatformError("brevo", "not_found");
      const l = await call("GET", `/contacts/lists/${id(listId)}`);
      return { listName: l.name, partName: null, people: num(l.uniqueSubscribers) ?? num(l.totalSubscribers) ?? null };
    },

    async senders() {
      const answer = await call("GET", "/senders");
      // deno-lint-ignore no-explicit-any
      return (answer.senders ?? []).map((s: any) => ({ email: s.email, name: s.name ?? "", verified: s.active === true }));
    },

    async createDraft(draft, made) {
      const created = await call("POST", "/emailCampaigns", { json: campaignBody(draft) });
      if (!created?.id) throw new PlatformError("brevo", "unknown_outcome");
      await made(String(created.id));
    },

    async updateDraft(campaignId, draft) {
      const body = campaignBody(draft, true);
      await orTooLate(
        "brevo",
        () => call("PUT", `/emailCampaigns/${id(campaignId)}`, { json: body, discard: true }),
        state(campaignId),
        ["scheduled", "sending", "sent", "paused"],
      );
    },

    read,

    async recent(limit) {
      const answer = await call("GET", `/emailCampaigns?limit=${Math.trunc(limit)}&sort=desc&excludeHtmlContent=true`);
      return (answer.campaigns ?? []).map(summary);
    },

    async sendTest(campaignId, email) {
      await call("POST", `/emailCampaigns/${id(campaignId)}/sendTest`, { json: { emailTo: [email] }, discard: true });
    },

    async schedule(campaignId, at) {
      const scheduledAt = onQuarter("brevo", at);
      await orTooLate(
        "brevo",
        () => call("PUT", `/emailCampaigns/${id(campaignId)}`, { json: { scheduledAt }, discard: true }),
        state(campaignId),
        ["sending", "sent"],
      );
    },

    async unschedule(campaignId) {
      await orTooLate(
        "brevo",
        () => call("PUT", `/emailCampaigns/${id(campaignId)}/status`, { json: { status: "suspended" }, discard: true }),
        state(campaignId),
        ["sending", "sent"],
      );
      // Brevo rejects queued → draft. Suspension cancels the send but can
      // retain scheduledAt. The caller checks for a pause after sending began.
      const after = await afterChange("brevo", state(campaignId));
      if (after === "sending" || after === "sent") throw new PlatformError("brevo", "too_late");
      if (after !== "paused" && after !== "draft") throw new PlatformError("brevo", "unknown_outcome");
    },

    async results(campaignId) {
      const path = `/emailCampaigns/${id(campaignId)}?excludeHtmlContent=true&statistics=`;
      const c = await call("GET", `${path}globalStats`);
      // Before it is sent Brevo's counters are zeros that mean nothing.
      if (c.status !== "sent") return totals(deps.now(), {});
      const g = c.statistics?.globalStats ?? {};
      const hard = num(g.hardBounces);
      const soft = num(g.softBounces);
      // Links are an extra. Brevo allows few calls an hour, so losing them loses nothing else.
      const stats = (await call("GET", `${path}linksStats`).catch(() => null))?.statistics?.linksStats ?? {};
      const links = Object.entries(stats)
        // deno-lint-ignore no-explicit-any
        .flatMap(([url, v]: [string, any]) => {
          const clicked = num(v) ?? num(v?.nbClick);
          return clicked === undefined ? [] : [{ url, clicked }];
        })
        .sort((a, b) => b.clicked - a.clicked)
        .slice(0, 5);
      return totals(deps.now(), {
        recipients: num(g.sent),
        delivered: num(g.delivered),
        clicked: num(g.uniqueClicks),
        unsubscribed: num(g.unsubscriptions),
        bounced: hard === undefined || soft === undefined ? undefined : hard + soft,
        complaints: num(g.complaints),
        links: links.length ? links : undefined,
      });
    },

    async unsubscribe(listId, email) {
      // Takes the contact off this list only, and keeps the address out of the URL.
      let answer;
      try {
        answer = await call("POST", `/contacts/lists/${id(listId)}/contacts/remove`, { json: { emails: [email] } });
      } catch (error) {
        if (error instanceof PlatformError && /does not exist|already removed/i.test(error.detail ?? "")) {
          throw new PlatformError("brevo", "not_found");
        }
        throw error;
      }
      const result = answer?.contacts?.failure ? answer.contacts : answer;
      if (result?.failure?.length && !result?.success?.length) throw new PlatformError("brevo", "not_found");
    },
  };
}
