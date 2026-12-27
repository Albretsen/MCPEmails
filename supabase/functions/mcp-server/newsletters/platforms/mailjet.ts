/** Mailjet REST v3. A newsletter is a "campaign draft" with its content beside it. */
import {
  LIMITS, PlatformError, type Campaign, type CampaignState, type CampaignSummary, type DraftInput,
  type PlatformClient, type PlatformSecret,
} from "../contract.ts";
import type { PlatformDeps } from "./index.ts";
import { base64, iso, num, onQuarter, afterChange, orTooLate, request, seg, totals, type Call } from "./http.ts";

// Archived (-1), cancelled A/B (-3) and running A/B tests (3, 4) stay "unknown".
const STATES: Record<number, CampaignState> = { 0: "draft", 1: "scheduled", 2: "sent" };
const DELETED = -2;

export function mailjet(secret: PlatformSecret, deps: PlatformDeps): PlatformClient {
  if (secret.kind !== "key" || !secret.secret) throw new PlatformError("mailjet", "reconnect");
  const authorization = `Basic ${base64(new TextEncoder().encode(`${secret.key}:${secret.secret}`))}`;
  const id = (value: string) => seg("mailjet", value);
  // deno-lint-ignore no-explicit-any
  const call = (method: Call["method"], path: string, extra: Partial<Call> = {}): Promise<any> =>
    request("mailjet", deps.fetch, {
      method,
      url: `https://api.mailjet.com/v3/REST${path}`,
      headers: { authorization },
      ...extra,
    });
  // Every Mailjet answer is { Count, Data: [...] }.
  const first = async (path: string, extra: Partial<Call> = {}) => (await call("GET", path, extra))?.Data?.[0];
  const all = async (path: string) => (await call("GET", path))?.Data ?? [];

  async function listOf(listId: string) {
    const list = await first(`/contactslist/${id(listId)}`);
    if (!list || list.IsDeleted) throw new PlatformError("mailjet", "not_found");
    return list;
  }

  // deno-lint-ignore no-explicit-any
  function summary(d: any): CampaignSummary {
    const state = STATES[d.Status] ?? "unknown";
    return {
      id: String(d.ID),
      state,
      subject: d.Subject ?? "",
      audienceName: null,
      sendAt: null,
      sentAt: state === "sent" ? iso(d.DeliveredAt) : null,
      people: null,
      editUrl: null,
    };
  }

  async function read(campaignId: string, options?: { content?: boolean }): Promise<Campaign> {
    const path = `/campaigndraft/${id(campaignId)}`;
    const d = await first(path);
    if (!d || d.Status === DELETED) throw new PlatformError("mailjet", "not_found");
    const content = options?.content ? await first(`${path}/detailcontent`) : null;
    const base = summary(d);
    if (base.state === "scheduled") base.sendAt = iso((await first(`${path}/schedule`))?.Date);
    // A segment narrows the list to something this version cannot name.
    const listId = d.ContactsListID && !d.SegmentationID ? String(d.ContactsListID) : null;
    if (listId) {
      try {
        base.audienceName = (await listOf(listId)).Name ?? null;
      } catch (error) {
        if (!(error instanceof PlatformError && error.kind === "not_found")) throw error;
      }
    }
    return {
      ...base,
      previewText: d.PreviewText ?? null,
      html: options?.content ? content?.["Html-part"] ?? "" : null,
      text: options?.content ? content?.["Text-part"] ?? "" : null,
      audience: listId ? { listId, partId: null } : null,
      fromName: d.SenderName ?? "",
      fromEmail: d.SenderEmail ?? "",
      replyTo: d.ReplyEmail || d.SenderEmail || "",
    };
  }

  function draftBody(draft: DraftInput) {
    if (draft.audience.partId) {
      throw new PlatformError("mailjet", "refused", "Parts of a list are not supported for Mailjet.");
    }
    return {
      Locale: "en_US",
      Title: draft.title,
      Subject: draft.subject,
      SenderEmail: draft.fromEmail,
      SenderName: draft.fromName,
      ReplyEmail: draft.replyTo,
      ContactsListID: Number(id(draft.audience.listId)),
      EditMode: "html2",
    };
  }

  async function putContent(campaignId: string, draft: DraftInput): Promise<void> {
    await call("POST", `/campaigndraft/${id(campaignId)}/detailcontent`, {
      json: { "Html-part": draft.html, "Text-part": draft.text },
      discard: true,
    });
  }

  const state = (campaignId: string) => async () => (await read(campaignId)).state;

  return {
    async account() {
      const user = await first("/user", { account: true });
      if (!user?.ID) throw new PlatformError("mailjet", "unavailable");
      // The profile only adds a name and an address: the account works without it.
      const p = await first("/myprofile").catch(() => null) ?? {};
      const town = [p.AddressPostalCode, p.AddressCity].filter(Boolean).join(" ");
      return {
        id: String(user.ID),
        name: p.CompanyName || user.Username || "Mailjet account",
        timeZone: typeof user.Timezone === "string" && user.Timezone.includes("/") ? user.Timezone : null,
        postalAddress: p.AddressStreet
          ? [p.CompanyName, p.AddressStreet, town, p.AddressCountry].filter(Boolean).join(", ")
          : null,
        canSchedule: null,
        planName: null,
      };
    },

    async lists() {
      // deno-lint-ignore no-explicit-any
      return (await all(`/contactslist?Limit=${LIMITS.lists}`)).filter((l: any) => !l.IsDeleted).map((l: any) => ({
        id: String(l.ID),
        name: l.Name,
        // Mailjet's count includes people who unsubscribed; it has no other.
        people: num(l.SubscriberCount) ?? null,
        reason: null,
        defaultFrom: null,
        parts: [],
        partsCut: false,
      }));
    },

    async count({ listId, partId }) {
      if (partId) throw new PlatformError("mailjet", "not_found");
      const list = await listOf(listId);
      return { listName: list.Name, partName: null, people: num(list.SubscriberCount) ?? null };
    },

    async senders() {
      return (await all("/sender?Limit=100"))
        // `*@domain` senders cannot be used to schedule: it takes the exact address.
        // deno-lint-ignore no-explicit-any
        .filter((s: any) => s.Email && !s.Email.startsWith("*"))
        // deno-lint-ignore no-explicit-any
        .map((s: any) => ({ email: s.Email, name: s.Name ?? "", verified: s.Status === "Active" }));
    },

    async createDraft(draft, made) {
      const created = await call("POST", "/campaigndraft", { json: draftBody(draft) });
      const newId = created?.Data?.[0]?.ID;
      if (!newId) throw new PlatformError("mailjet", "unknown_outcome");
      await made(String(newId));
      await afterChange("mailjet", () => putContent(String(newId), draft));
    },

    async updateDraft(campaignId, draft) {
      const body = draftBody(draft);
      await orTooLate(
        "mailjet",
        () => call("PUT", `/campaigndraft/${id(campaignId)}`, { json: body, discard: true }),
        state(campaignId),
        ["scheduled", "sent"],
      );
      await afterChange("mailjet", () => putContent(campaignId, draft));
    },

    read,

    async recent(limit) {
      const rows = await all(`/campaigndraft?Limit=${Math.trunc(limit)}&Sort=ID+DESC`);
      // deno-lint-ignore no-explicit-any
      return rows.filter((d: any) => d.Status !== DELETED).map(summary);
    },

    async sendTest(campaignId, email) {
      await call("POST", `/campaigndraft/${id(campaignId)}/test`, {
        json: { Recipients: [{ Email: email }] },
        discard: true,
      });
    },

    async schedule(campaignId, at) {
      const time = onQuarter("mailjet", at);
      await orTooLate(
        "mailjet",
        () => call("POST", `/campaigndraft/${id(campaignId)}/schedule`, { json: { Date: time }, discard: true }),
        state(campaignId),
        ["sent"],
      );
    },

    async unschedule(campaignId) {
      await orTooLate(
        "mailjet",
        // Removes the time, not the newsletter.
        () => call("DELETE", `/campaigndraft/${id(campaignId)}/schedule`, { discard: true }),
        state(campaignId),
        ["sent"],
      );
    },

    async results(campaignId) {
      if ((await state(campaignId)()) !== "sent") return totals(deps.now(), {});
      const s = await first(`/campaignstatistics?NewsLetter=${id(campaignId)}`) ?? {};
      return totals(deps.now(), {
        recipients: num(s.ProcessedCount),
        delivered: num(s.DeliveredCount),
        clicked: num(s.ClickedCount),
        unsubscribed: num(s.UnsubscribedCount),
        bounced: num(s.BouncedCount),
        complaints: num(s.SpamComplaintCount),
      });
    },

    async unsubscribe(listId, email) {
      await call("POST", `/contactslist/${id(listId)}/managecontact`, {
        json: { Email: email, Action: "unsub" },
        discard: true,
      });
    },
  };
}
