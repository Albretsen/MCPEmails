/** Mailchimp Marketing API 3.0. "Lists" are audiences; parts are tags and segments. */
import {
  LIMITS, PlatformError, type AccountInfo, type Audience, type Campaign, type CampaignState, type CampaignSummary,
  type DraftInput, type ListInfo, type ListPart, type PlatformClient, type PlatformSecret, type Sender,
} from "../contract.ts";
import type { PlatformDeps } from "./index.ts";
import { base64, iso, num, onQuarter, afterChange, orTooLate, request, seg, totals, type Call } from "./http.ts";
import { md5 } from "./md5.ts";

export const MAILCHIMP_API_HOST = /^https:\/\/[a-z0-9]+\.api\.mailchimp\.com$/;

// Anything else (canceled, archived, ...) is "unknown": a state is never guessed.
const STATES: Record<string, CampaignState> = {
  save: "draft", schedule: "scheduled", sending: "sending", sent: "sent", paused: "paused",
};

const PLANS: Record<string, string> = { forever_free: "Free", monthly: "Monthly", pay_as_you_go: "Pay as you go" };

const CAMPAIGN_FIELDS = [
  "id", "web_id", "status", "send_time", "emails_sent", "recipients.list_id", "recipients.list_name",
  "recipients.recipient_count", "recipients.segment_opts", "settings.subject_line", "settings.preview_text",
  "settings.from_name", "settings.reply_to",
];

/** Null: a filter made in Mailchimp, which is neither the whole list nor one saved part. */
// deno-lint-ignore no-explicit-any
function audienceOf(recipients: any): Audience | null {
  const listId = String(recipients?.list_id ?? "");
  if (!listId) return null;
  const opts = recipients.segment_opts;
  if (opts?.saved_segment_id) return { listId, partId: String(opts.saved_segment_id) };
  if (opts?.prebuilt_segment_id) return null;
  const conditions = opts?.conditions ?? [];
  if (!conditions.length) return { listId, partId: null };
  // A tag picked in Mailchimp's own editor is stored as this one condition.
  const tag = conditions.length === 1 && conditions[0].condition_type === "StaticSegment" &&
    conditions[0].op === "static_is";
  return tag ? { listId, partId: String(conditions[0].value) } : null;
}

export function mailchimp(secret: PlatformSecret, deps: PlatformDeps): PlatformClient {
  if (secret.kind !== "oauth" || !MAILCHIMP_API_HOST.test(secret.apiUrl ?? "")) {
    // The host decides where the token goes, so nothing but Mailchimp's own is accepted.
    throw new PlatformError("mailchimp", "reconnect");
  }
  const host = secret.apiUrl as string;
  const dc = host.slice("https://".length).split(".")[0];
  const auth = { authorization: `Bearer ${secret.accessToken}` };
  const id = (value: string) => seg("mailchimp", value);
  // deno-lint-ignore no-explicit-any
  const call = (method: Call["method"], path: string, extra: Partial<Call> = {}): Promise<any> =>
    request("mailchimp", deps.fetch, { method, url: `${host}/3.0${path}`, headers: auth, ...extra });
  // `fields` everywhere: small answers, and never a member.
  const get = (path: string, fields: string[], query = "", extra: Partial<Call> = {}) =>
    call("GET", `${path}?${query}fields=${fields.join(",")}`, extra);

  // deno-lint-ignore no-explicit-any
  function summary(c: any): CampaignSummary {
    const state = Object.hasOwn(STATES, c.status) ? STATES[c.status] : "unknown";
    return {
      id: String(c.id),
      state,
      subject: c.settings?.subject_line ?? "",
      // The list's name alone would pass a filtered campaign off as the whole list.
      audienceName: audienceOf(c.recipients) ? c.recipients.list_name || null : null,
      sendAt: state === "scheduled" ? iso(c.send_time) : null,
      sentAt: state === "sent" ? iso(c.send_time) : null,
      people: (state === "sent" ? num(c.emails_sent) : num(c.recipients?.recipient_count)) ?? null,
      editUrl: c.web_id ? `https://${dc}.admin.mailchimp.com/campaigns/show/?id=${c.web_id}` : null,
    };
  }

  async function partName(listId: string, partId: string): Promise<string> {
    try {
      return (await get(`/lists/${id(listId)}/segments/${id(partId)}`, ["name"])).name;
    } catch (error) {
      if (error instanceof PlatformError && error.kind === "not_found") return "a part that is gone";
      throw error;
    }
  }

  async function read(campaignId: string, options?: { content?: boolean }): Promise<Campaign> {
    const c = await get(`/campaigns/${id(campaignId)}`, CAMPAIGN_FIELDS);
    const content = options?.content ? await get(`/campaigns/${id(campaignId)}/content`, ["html", "plain_text"]) : null;
    const audience = audienceOf(c.recipients);
    const base = summary(c);
    if (audience?.partId && base.audienceName) {
      base.audienceName = `${base.audienceName}: ${await partName(audience.listId, audience.partId)}`;
    }
    // Mailchimp has one address for both: what it calls reply_to is the From address.
    const from = c.settings?.reply_to ?? "";
    return {
      ...base,
      previewText: c.settings?.preview_text ?? "",
      html: content ? content.html ?? "" : null,
      text: content ? content.plain_text ?? "" : null,
      audience,
      fromName: c.settings?.from_name ?? "",
      fromEmail: from,
      replyTo: from,
    };
  }

  function campaignBody(draft: DraftInput) {
    const { listId, partId } = draft.audience;
    if (partId && !/^\d+$/.test(partId)) throw new PlatformError("mailchimp", "not_found");
    return {
      recipients: {
        list_id: listId,
        // An empty filter, said out loud, so an update also removes an earlier part.
        segment_opts: partId ? { saved_segment_id: Number(partId) } : { match: "all", conditions: [] },
      },
      settings: {
        title: draft.title,
        subject_line: draft.subject,
        preview_text: draft.previewText,
        from_name: draft.fromName,
        reply_to: draft.fromEmail,
      },
      tracking: { opens: false, html_clicks: true, text_clicks: false },
    };
  }

  async function putContent(campaignId: string, draft: DraftInput): Promise<void> {
    await call("PUT", `/campaigns/${id(campaignId)}/content`, {
      json: { html: draft.html, plain_text: draft.text },
      discard: true,
    });
  }

  const state = (campaignId: string) => async () => (await read(campaignId)).state;

  // deno-lint-ignore no-explicit-any
  async function listRows(fields: string[]): Promise<any[]> {
    return (await get("/lists", fields.map((f) => `lists.${f}`), `count=${LIMITS.lists}&`)).lists ?? [];
  }

  async function parts(listId: string): Promise<{ parts: ListPart[]; partsCut: boolean }> {
    const answer = await get(
      `/lists/${id(listId)}/segments`,
      ["segments.id", "segments.name", "segments.type", "segments.member_count", "total_items"],
      `count=${LIMITS.parts}&`,
    );
    const rows = answer.segments ?? [];
    return {
      // deno-lint-ignore no-explicit-any
      parts: rows.map((s: any) => ({
        id: String(s.id),
        kind: s.type === "static" ? "tag" : "segment",
        name: s.name,
        people: num(s.member_count) ?? null,
      })),
      partsCut: (answer.total_items ?? 0) > rows.length,
    };
  }

  return {
    async account(): Promise<AccountInfo> {
      const fields = ["account_id", "account_name", "pricing_plan_type", "account_timezone", "contact"];
      const a = await get("/", fields, "", { account: true });
      const c = a.contact ?? {};
      const town = [c.zip, c.city].filter(Boolean).join(" ");
      const known = Object.hasOwn(PLANS, a.pricing_plan_type);
      return {
        id: String(a.account_id),
        name: a.account_name ?? "Mailchimp account",
        timeZone: a.account_timezone || null,
        postalAddress: [c.company, c.addr1, c.addr2, town, c.state, c.country].filter(Boolean).join(", ") || null,
        // The free plan has no scheduling; both paying plan types do.
        canSchedule: known ? a.pricing_plan_type !== "forever_free" : null,
        planName: known ? PLANS[a.pricing_plan_type] : null,
      };
    },

    async lists(): Promise<ListInfo[]> {
      const rows = await listRows([
        "id", "name", "permission_reminder", "stats.member_count", "campaign_defaults.from_name",
        "campaign_defaults.from_email",
      ]);
      const out: ListInfo[] = [];
      // Five at a time: Mailchimp allows ten connections per user.
      for (let i = 0; i < rows.length; i += 5) {
        out.push(...await Promise.all(rows.slice(i, i + 5).map(async (l) => ({
          id: String(l.id),
          name: l.name,
          people: num(l.stats?.member_count) ?? null,
          reason: l.permission_reminder || null,
          defaultFrom: l.campaign_defaults?.from_email
            ? { name: l.campaign_defaults.from_name ?? "", email: l.campaign_defaults.from_email }
            : null,
          ...await parts(String(l.id)),
        }))));
      }
      return out;
    },

    async count({ listId, partId }) {
      const list = await get(`/lists/${id(listId)}`, ["name", "stats.member_count"]);
      if (!partId) return { listName: list.name, partName: null, people: num(list.stats?.member_count) ?? null };
      const part = await get(`/lists/${id(listId)}/segments/${id(partId)}`, ["name", "member_count"]);
      return { listName: list.name, partName: part.name, people: num(part.member_count) ?? null };
    },

    /**
     * Mailchimp verifies DOMAINS, not addresses. The addresses offered are the
     * lists' own default From addresses. A domain that Mailchimp does not list
     * is unknown, not refused: it sends from free addresses in its own way.
     */
    async senders(): Promise<Sender[]> {
      const answer = await get("/verified-domains", ["domains.domain", "domains.verified"]);
      const domains = new Map<string, boolean>(
        // deno-lint-ignore no-explicit-any
        (answer.domains ?? []).map((d: any) => [String(d.domain).toLowerCase(), d.verified === true]),
      );
      const senders = new Map<string, Sender>();
      for (const l of await listRows(["campaign_defaults.from_name", "campaign_defaults.from_email"])) {
        const email = l.campaign_defaults?.from_email;
        if (!email) continue;
        senders.set(email.toLowerCase(), {
          email,
          name: l.campaign_defaults.from_name ?? "",
          verified: domains.get(email.split("@")[1]?.toLowerCase()) ?? null,
        });
      }
      return [...senders.values()];
    },

    async createDraft(draft, made) {
      const created = await call("POST", "/campaigns?fields=id", { json: { type: "regular", ...campaignBody(draft) } });
      if (!created?.id) throw new PlatformError("mailchimp", "unknown_outcome");
      const newId = String(created.id);
      await made(newId);
      await afterChange("mailchimp", () => putContent(newId, draft));
    },

    async updateDraft(campaignId, draft) {
      const body = campaignBody(draft);
      await orTooLate(
        "mailchimp",
        () => call("PATCH", `/campaigns/${id(campaignId)}`, { json: body, discard: true }),
        state(campaignId),
        ["scheduled", "sending", "sent", "paused"],
      );
      await afterChange("mailchimp", () => putContent(campaignId, draft));
    },

    read,

    async recent(limit) {
      const answer = await get(
        "/campaigns",
        CAMPAIGN_FIELDS.map((f) => `campaigns.${f}`),
        `count=${Math.trunc(limit)}&sort_field=create_time&sort_dir=DESC&`,
      );
      return (answer.campaigns ?? []).map(summary);
    },

    async sendTest(campaignId, email) {
      await call("POST", `/campaigns/${id(campaignId)}/actions/test`, {
        json: { test_emails: [email], send_type: "html" },
        discard: true,
      });
    },

    async schedule(campaignId, at) {
      const time = onQuarter("mailchimp", at);
      await orTooLate(
        "mailchimp",
        () =>
          call("POST", `/campaigns/${id(campaignId)}/actions/schedule`, {
            json: { schedule_time: time },
            discard: true,
          }),
        state(campaignId),
        ["sending", "sent"],
      );
    },

    async unschedule(campaignId) {
      await orTooLate(
        "mailchimp",
        () => call("POST", `/campaigns/${id(campaignId)}/actions/unschedule`, { discard: true }),
        state(campaignId),
        ["sending", "sent"],
      );
    },

    async results(campaignId) {
      const r = await get(`/reports/${id(campaignId)}`, [
        "emails_sent", "bounces", "clicks.unique_subscriber_clicks", "unsubscribed", "abuse_reports",
      ]);
      const clicks = await get(
        `/reports/${id(campaignId)}/click-details`,
        ["urls_clicked.url", "urls_clicked.total_clicks", "urls_clicked.unique_clicks"],
        "count=5&sort_field=total_clicks&sort_dir=DESC&",
      );
      const sent = num(r.emails_sent);
      const hard = num(r.bounces?.hard_bounces);
      const soft = num(r.bounces?.soft_bounces);
      const bounced = hard === undefined || soft === undefined ? undefined : hard + soft;
      // deno-lint-ignore no-explicit-any
      const links = (clicks.urls_clicked ?? []).flatMap((u: any) => {
        const clicked = num(u.unique_clicks) ?? num(u.total_clicks);
        return clicked === undefined ? [] : [{ url: String(u.url), clicked }];
      });
      return totals(deps.now(), {
        recipients: sent,
        delivered: sent === undefined || bounced === undefined ? undefined : sent - bounced,
        clicked: num(r.clicks?.unique_subscriber_clicks),
        unsubscribed: num(r.unsubscribed),
        bounced,
        complaints: num(r.abuse_reports),
        links: links.length ? links : undefined,
      });
    },

    async unsubscribe(listId, email) {
      await call("PATCH", `/lists/${id(listId)}/members/${md5(email.trim().toLowerCase())}?fields=status`, {
        json: { status: "unsubscribed" },
        discard: true,
      });
    },

    async uploadPicture(file) {
      const answer = await call("POST", "/file-manager/files?fields=full_size_url", {
        json: { name: file.name, file_data: base64(file.bytes) },
      });
      if (!/^https:\/\//.test(answer?.full_size_url ?? "")) throw new PlatformError("mailchimp", "unknown_outcome");
      return answer.full_size_url;
    },
  };
}
