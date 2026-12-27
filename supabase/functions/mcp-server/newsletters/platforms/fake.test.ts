// deno-lint-ignore-file no-explicit-any
/**
 * A pretend network for the platform tests, with a small stand-in for each
 * platform's answers. It has no tests of its own; `.test.ts` keeps it out of
 * the source scan and out of the app.
 */
import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { PlatformError, type DraftInput, type PlatformErrorKind } from "../contract.ts";
import type { PlatformDeps } from "./index.ts";

export interface Sent {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: any;
}

/** `answer` returns a body, a `Response`, or throws for a network error. */
export function fake(answer: (sent: Sent) => unknown, now = new Date("2027-01-04T10:00:00Z")) {
  const calls: Sent[] = [];
  const deps: PlatformDeps = {
    now: () => now,
    env: (name) => name === "NEWSLETTER_BREVO_CLIENT_ID" ? "client-1" : undefined,
    fetch: (async (input: string | URL | Request, init: RequestInit = {}) => {
      assertEquals(init.redirect, "error");
      const headers = init.headers as Record<string, string>;
      const raw = init.body as string | undefined;
      const sent = {
        method: init.method ?? "GET",
        url: new URL(String(input)),
        headers,
        body: raw === undefined
          ? undefined
          : headers["content-type"] === "application/json"
          ? JSON.parse(raw)
          : Object.fromEntries(new URLSearchParams(raw)),
      };
      calls.push(sent);
      const result = await answer(sent);
      return result instanceof Response ? result : new Response(result === null ? null : JSON.stringify(result ?? {}));
    }) as typeof fetch,
  };
  return { deps, calls };
}

export const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });

export async function fails(run: () => Promise<unknown>, kind: PlatformErrorKind): Promise<PlatformError> {
  const error = await assertRejects(run, PlatformError);
  assertEquals(error.kind, kind);
  return error;
}

export const draft = (listId: string, partId: string | null = null): DraftInput => ({
  title: "January",
  subject: "A new rye loaf",
  previewText: "On the shelf",
  html: "<p>Hi</p>",
  text: "Hi",
  audience: { listId, partId },
  fromName: "Bakery",
  fromEmail: "hello@bakery.example",
  replyTo: "hello@bakery.example",
});

export const MAILCHIMP_SECRET = { kind: "oauth", accessToken: "tok", apiUrl: "https://us21.api.mailchimp.com" } as const;

/** Mailchimp with one list, one tag (7) and one campaign, `c1`. */
export function mailchimpApi(campaign: Record<string, unknown> = {}) {
  return ({ method, url }: Sent) => {
    const path = url.pathname.replace("/3.0", "");
    const c = {
      id: "c1",
      web_id: 99,
      status: "save",
      recipients: { list_id: "L1", list_name: "Regulars", recipient_count: 214, segment_opts: { saved_segment_id: 7 } },
      settings: { subject_line: "A new rye loaf", from_name: "Bakery", reply_to: "hello@bakery.example" },
      ...campaign,
    };
    if (path === "/") {
      return {
        account_id: "a1",
        account_name: "Bakery",
        pricing_plan_type: "forever_free",
        account_timezone: "Europe/Oslo",
        contact: { addr1: "12 Harbour Lane", zip: "0123", city: "Exampletown" },
      };
    }
    if (path === "/lists") {
      return {
        lists: [{
          id: "L1",
          name: "Regulars",
          permission_reminder: "You signed up.",
          stats: { member_count: 1842 },
          campaign_defaults: { from_name: "Bakery", from_email: "hello@bakery.example" },
        }],
      };
    }
    if (path === "/lists/L1") return { name: "Regulars", stats: { member_count: 1842 } };
    if (path === "/lists/L1/segments") {
      return { segments: [{ id: 7, name: "Oslo", type: "static", member_count: 214 }], total_items: 1 };
    }
    if (path === "/lists/L1/segments/7") return { name: "Oslo", member_count: 214 };
    if (path === "/verified-domains") return { domains: [{ domain: "bakery.example", verified: true }] };
    if (path === "/campaigns") return method === "POST" ? { id: "c1" } : { campaigns: [c] };
    if (path === "/campaigns/c1") return c;
    if (path === "/campaigns/c1/content") return method === "GET" ? { html: "<p>Hi</p>", plain_text: "Hi" } : {};
    if (path === "/reports/c1") return { emails_sent: 100, bounces: { hard_bounces: 2, soft_bounces: 1 } };
    if (path === "/reports/c1/click-details") return { urls_clicked: [{ url: "https://x.example", total_clicks: 3 }] };
    if (path === "/file-manager/files") return { full_size_url: "https://gallery.example/a.png" };
    return {};
  };
}

export function brevoApi(campaign: Record<string, unknown> = {}) {
  return ({ method, url }: Sent) => {
    const path = url.pathname.replace("/v3", "");
    if (path === "/account") return { organization_id: "org1", companyName: "Bakery", plan: [{ type: "free" }] };
    if (path === "/contacts/lists") return { lists: [{ id: 3, name: "Regulars", uniqueSubscribers: 12 }], count: 1 };
    if (path === "/contacts/lists/3") return { name: "Regulars", uniqueSubscribers: 12 };
    if (path === "/contacts/lists/3/contacts/remove") return { contacts: { success: ["x"], failure: [] } };
    if (path === "/senders") return { senders: [{ name: "Bakery", email: "hello@bakery.example", active: true }] };
    const c = { id: 5, status: "draft", subject: "S", recipients: { lists: [3], exclusionLists: [] }, ...campaign };
    if (path === "/emailCampaigns") return method === "POST" ? { id: 5 } : { campaigns: [c] };
    if (path === "/emailCampaigns/5") return c;
    return {};
  };
}

export function mailerliteApi(campaign: Record<string, unknown> = {}) {
  return ({ method, url }: Sent) => {
    const path = url.pathname.replace("/api", "");
    const c = {
      id: "55",
      account_id: "900",
      status: "draft",
      filter: [[{ operator: "in_any", args: ["groups", ["3"]] }]],
      emails: [{ subject: "S", from: "hello@bakery.example", from_name: "Bakery" }],
      ...campaign,
    };
    if (path === "/groups") return { data: [{ id: "3", name: "Regulars", active_count: 12 }] };
    if (path === "/timezones") return { data: [{ id: "1", name: "Europe/Oslo" }, { id: "2", name: "UTC" }] };
    if (path === "/campaigns") return method === "POST" ? { data: { id: "55" } } : { data: [c] };
    if (path === "/campaigns/55") return { data: c };
    if (path.startsWith("/subscribers/") && method === "GET") return { data: { id: "77", groups: [{ id: "3" }] } };
    return {};
  };
}

export function mailjetApi(campaign: Record<string, unknown> = {}) {
  return ({ method, url }: Sent) => {
    const path = url.pathname.replace("/v3/REST", "");
    const d = {
      ID: 8,
      Status: 0,
      Subject: "S",
      SenderEmail: "hello@bakery.example",
      ContactsListID: 3,
      ...campaign,
    };
    const data = (...rows: unknown[]) => ({ Data: rows });
    if (path === "/user") return data({ ID: 1, Username: "bakery" });
    if (path === "/myprofile") return data({ CompanyName: "Bakery" });
    if (path === "/contactslist") return data({ ID: 3, Name: "Regulars", SubscriberCount: 12 });
    if (path === "/contactslist/3") return data({ ID: 3, Name: "Regulars", SubscriberCount: 12 });
    if (path === "/sender") return data({ Email: "hello@bakery.example", Status: "Active" }, { Email: "*@x.example" });
    if (path === "/campaigndraft") return data(method === "POST" ? { ID: 8 } : d);
    if (path === "/campaigndraft/8") return data(d);
    if (path === "/campaigndraft/8/detailcontent") return data({ "Html-part": "<p>Hi</p>", "Text-part": "Hi" });
    if (path === "/campaigndraft/8/schedule") return data({ Date: "2027-01-08T08:00:00Z" });
    if (path === "/campaignstatistics") return data({ DeliveredCount: 10 });
    return {};
  };
}
