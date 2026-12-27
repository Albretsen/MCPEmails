/**
 * "We never read the people on a list" is a promise in our code: no platform
 * has a permission that gives list names and sizes without the contacts. This
 * holds the code to it, in two ways: what the source may mention, and what the
 * clients actually call.
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import { brevoApi, draft, fake, mailchimpApi, mailerliteApi, MAILCHIMP_SECRET, mailjetApi } from "./platforms/fake.test.ts";
import { openPlatform } from "./platforms/index.ts";

const PLATFORMS = new URL("./platforms/", import.meta.url);

interface Rule {
  /** Exact source text, allowed exactly once: the one call that takes a person off a list. */
  allowed: string[];
  forbidden: RegExp[];
}

const RULES: Record<string, Rule> = {
  "mailchimp.ts": {
    allowed: ["`/lists/${id(listId)}/members/${md5(email.trim().toLowerCase())}?fields=status`"],
    forbidden: [
      /\/members/, // GET /lists/{id}/members and segment members return people
      /\/actions\/send\b/, // sends at once
      /\/batches|\/batch-subscribe|\/lists\/\$\{[^}]*\}`,\s*\{\s*json/, // adds contacts in bulk
      /\/search-members/, // finds people
      /\/exports/, // exports the audience
      /\/sent-to|\/open-details|\/email-activity|\/unsubscribed/, // reports that list people
      /["']DELETE["']/, // deletes
    ],
  },
  "brevo.ts": {
    allowed: ["`/contacts/lists/${id(listId)}/contacts/remove`"],
    forbidden: [
      /\/contacts(?!\/lists)/, // every /contacts call except lists returns or changes people
      /\/contacts\/lists\/[^`"']*\/contacts/, // the people on a list, or adding them
      /\/sendNow/, // sends at once
      /\/exportRecipients|\/export\b|\/import\b/, // exports or imports contacts
      /["']DELETE["']/, // deletes
    ],
  },
  "mailerlite.ts": {
    allowed: ["`/subscribers/${encodeURIComponent(email)}`", "`/subscribers/${id(String(found.id))}`"],
    forbidden: [
      /\/subscribers/, // returns or adds people
      /subscriber-activity/, // the report that lists people
      /["']instant["']/, // sends at once
      /\/import/, // adds contacts
      /["']DELETE["']/, // deletes
    ],
  },
  "mailjet.ts": {
    // The DELETE takes a send time off a newsletter. Nothing is removed.
    allowed: [
      "`/contactslist/${id(listId)}/managecontact`",
      "\"DELETE\", `/campaigndraft/${id(campaignId)}/schedule`",
    ],
    forbidden: [
      /\/contact\b(?!slist)/, // the people
      /\/contactdata/, // what is stored about them
      /\/listrecipient/, // who is on which list
      /managecontact|managemanycontacts|csvimport/, // adds contacts
      /\/send\b|\/send[`"'?]/, // sends at once
      /["']DELETE["']/, // deletes
    ],
  },
};

/** The helper's list of methods names DELETE; it calls nothing itself. */
const METHODS = '"PATCH" | "DELETE";';

/** Files that call no platform resource of their own are held to every rule. */
const SHARED = ["http.ts", "index.ts", "info.ts", "md5.ts", "oauth.ts"];
/** Talks to nobody. */
const PRETEND = "practice.ts";

const noComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");

Deno.test("no platform file mentions an endpoint that reads, adds, sends at once or deletes", async () => {
  const seen: string[] = [];
  for await (const entry of Deno.readDir(PLATFORMS)) {
    const name = entry.name;
    if (name.endsWith(".test.ts") || name.endsWith("-fake.ts") || name === PRETEND) continue;
    seen.push(name);
    assert(name in RULES || SHARED.includes(name), `${name}: a new platform file needs its own rule here`);
    let source = noComments(await Deno.readTextFile(new URL(name, PLATFORMS)));
    const rule = RULES[name];
    if (name === "http.ts") source = source.replace(METHODS, "");
    for (const allowed of rule?.allowed ?? []) {
      assertEquals(source.split(allowed).length, 2, `${name}: expected exactly once: ${allowed}`);
      source = source.replace(allowed, "");
    }
    // Shared files, sign-in included, are held to all of them.
    for (const forbidden of rule?.forbidden ?? Object.values(RULES).flatMap((r) => r.forbidden)) {
      assert(!forbidden.test(source), `${name} mentions ${forbidden}`);
    }
  }
  assertEquals(seen.sort(), [...Object.keys(RULES), ...SHARED].sort());
});

const CALLS: Record<string, string[]> = {
  mailchimp: [
    "GET /3.0/",
    "GET /3.0/campaigns",
    "GET /3.0/campaigns/{id}",
    "GET /3.0/campaigns/{id}/content",
    "GET /3.0/lists",
    "GET /3.0/lists/{id}",
    "GET /3.0/lists/{id}/segments",
    "GET /3.0/lists/{id}/segments/{id}",
    "GET /3.0/reports/{id}",
    "GET /3.0/reports/{id}/click-details",
    "GET /3.0/verified-domains",
    "PATCH /3.0/campaigns/{id}",
    "PATCH /3.0/lists/{id}/members/{id}",
    "POST /3.0/campaigns",
    "POST /3.0/campaigns/{id}/actions/schedule",
    "POST /3.0/campaigns/{id}/actions/test",
    "POST /3.0/campaigns/{id}/actions/unschedule",
    "POST /3.0/file-manager/files",
    "PUT /3.0/campaigns/{id}/content",
  ],
  brevo: [
    "GET /v3/account",
    "GET /v3/contacts/lists",
    "GET /v3/contacts/lists/{id}",
    "GET /v3/emailCampaigns",
    "GET /v3/emailCampaigns/{id}",
    "GET /v3/senders",
    "POST /v3/contacts/lists/{id}/contacts/remove",
    "POST /v3/emailCampaigns",
    "POST /v3/emailCampaigns/{id}/sendTest",
    "PUT /v3/emailCampaigns/{id}",
    "PUT /v3/emailCampaigns/{id}/status",
  ],
  mailerlite: [
    "GET /api/campaigns",
    "GET /api/campaigns/{id}",
    "GET /api/groups",
    "GET /api/subscribers/{email}",
    "GET /api/timezones",
    "POST /api/campaigns",
    "POST /api/campaigns/{id}/cancel",
    "POST /api/campaigns/{id}/schedule",
    "PUT /api/campaigns/{id}",
    "PUT /api/subscribers/{id}",
  ],
  mailjet: [
    "DELETE /v3/REST/campaigndraft/{id}/schedule",
    "GET /v3/REST/campaigndraft",
    "GET /v3/REST/campaigndraft/{id}",
    "GET /v3/REST/campaigndraft/{id}/detailcontent",
    "GET /v3/REST/campaignstatistics",
    "GET /v3/REST/contactslist",
    "GET /v3/REST/contactslist/{id}",
    "GET /v3/REST/myprofile",
    "GET /v3/REST/sender",
    "GET /v3/REST/user",
    "POST /v3/REST/campaigndraft",
    "POST /v3/REST/campaigndraft/{id}/detailcontent",
    "POST /v3/REST/campaigndraft/{id}/schedule",
    "POST /v3/REST/campaigndraft/{id}/test",
    "POST /v3/REST/contactslist/{id}/managecontact",
    "PUT /v3/REST/campaigndraft/{id}",
  ],
};

const DRIVE = [
  { platform: "mailchimp", api: mailchimpApi, secret: MAILCHIMP_SECRET, list: "L1", part: "7", campaign: "c1" },
  { platform: "brevo", api: brevoApi, secret: { kind: "key", key: "k" }, list: "3", part: null, campaign: "5" },
  { platform: "mailerlite", api: mailerliteApi, secret: { kind: "key", key: "k" }, list: "3", part: null, campaign: "55" },
  { platform: "mailjet", api: mailjetApi, secret: { kind: "key", key: "k", secret: "s" }, list: "3", part: null, campaign: "8" },
] as const;

/** `/lists/L1/segments/7` -> `/lists/{id}/segments/{id}` */
const shape = (path: string) =>
  path.replace(/[^/]+(@|%40)[^/]+/g, "{email}").replace(/\/(L1|c1|\d+|[0-9a-f]{32})(?=\/|$)/g, "/{id}");

Deno.test("every method of every client calls only what is on the list", async () => {
  for (const d of DRIVE) {
    // Each state-dependent method needs a campaign in the state that lets it run.
    const calls = new Set<string>();
    const run = async (campaign: Record<string, unknown>, use: (c: ReturnType<typeof openPlatform>) => Promise<unknown>) => {
      const world = fake(d.api(campaign));
      await use(openPlatform(d.platform, d.secret, world.deps)).catch((error) => {
        if (error.detail !== "no_test") throw error;
      });
      for (const call of world.calls) calls.add(`${call.method} ${shape(call.url.pathname)}`);
    };
    const sent = d.platform === "mailjet" ? { Status: 2 } : { status: "sent", stats: {}, statistics: {} };
    await run({}, async (c) => {
      await c.account();
      await c.lists();
      await c.count({ listId: d.list, partId: d.part });
      await c.senders();
      await c.createDraft(draft(d.list, d.part), async () => {});
      await c.updateDraft(d.campaign, draft(d.list, d.part));
      await c.read(d.campaign, { content: true });
      await c.recent(10);
      await c.schedule(d.campaign, new Date("2027-01-08T08:00:00Z"));
      await c.unschedule(d.campaign);
      await c.unsubscribe(d.list, "a@b.example");
      await c.uploadPicture?.({ name: "a.png", type: "image/png", bytes: new Uint8Array([1]) });
      await c.sendTest(d.campaign, "a@b.example");
    });
    await run(sent, (c) => c.results(d.campaign));
    assertEquals([...calls].sort(), CALLS[d.platform], d.platform);
  }
});
