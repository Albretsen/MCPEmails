/**
 * A pretend platform for staging and tests: a made-up bakery whose newsletters
 * follow the clock and go to nobody. Its whole memory is one JSON document.
 *
 * The key rehearses trouble: with "expired" in it every call asks to reconnect,
 * "freeplan" cannot schedule, "busy" is rate limited when scheduling, "unclear"
 * schedules and then gives no clear answer, "silent" gives none and does
 * nothing, and "twolists" reads every newsletter as going to an audience that
 * cannot be named.
 */
import {
  PlatformError, type Audience, type Campaign, type CampaignState, type CampaignSummary, type DraftInput,
  type PlatformClient, type PlatformSecret, type Totals,
} from "../contract.ts";
import type { PlatformDeps } from "./index.ts";
import { onQuarter } from "./http.ts";

const SENDING_MS = 2 * 60_000;
const DAY = 86_400_000;
const PICTURE = "https://staging.mcpemails.com/icon.png";
const SHOP = "https://harbourlane.example/shop";
const SENDER = { name: "Harbour Lane Bakery", email: "hello@harbourlane.example" };

const LISTS = [
  {
    id: "regulars", name: "Regular customers", people: 1842,
    parts: [
      { id: "lunch", kind: "segment" as const, name: "Lunch club", people: 214 },
      { id: "oslo", kind: "tag" as const, name: "Oslo", people: 903 },
    ],
  },
  { id: "classes", name: "Class sign-ups", people: 214, parts: [] },
  { id: "wholesale", name: "Wholesale", people: 36, parts: [] },
];

interface Stored extends DraftInput {
  id: string;
  /** Sending and sent are not stored: they follow from the time. */
  sendAt: string | null;
  delivered?: number;
  clicked?: number;
}

interface Memory {
  next: number;
  campaigns: Stored[];
  tests: { id: string; email: string; at: string }[];
  off: { listId: string; email: string }[];
}

function start(now: Date): Memory {
  const past = (number: number, subject: string, daysAgo: number, delivered: number, clicked: number, words: string[]): Stored => {
    const sendAt = new Date(now.getTime() - daysAgo * DAY);
    sendAt.setUTCHours(8, 0, 0, 0);
    return {
      id: `p${number}`, title: subject, subject, previewText: words[0], html: [subject, ...words].map((w) => `<p>${w}</p>`).join(""),
      text: [subject, ...words].join("\n\n"),
      audience: { listId: "regulars", partId: null },
      fromName: SENDER.name, fromEmail: SENDER.email, replyTo: SENDER.email,
      sendAt: sendAt.toISOString(), delivered, clicked,
    };
  };
  return {
    next: 5,
    campaigns: [
      past(1, "Cinnamon buns are back on Saturdays", 50, 1764, 203, [
        "They are ready at 8 and usually gone by noon.",
        "We bake them with the same dough as last winter. Tell us before Friday if you want a whole tray.",
      ]),
      past(2, "Autumn bread and new opening hours", 36, 1772, 176, [
        "A loaf with pumpkin seeds, and an earlier start on weekdays.",
        "The pumpkin seed loaf is on the shelf all autumn.",
        "We now open at 7 on weekdays and at 8 on Saturdays. On Sundays we are closed.",
      ]),
      past(3, "Order your Christmas bread", 22, 1786, 391, [
        "Order in the shop or online, and pick it up before the holidays.",
        "This year we bake three kinds: rye with orange, saffron buns and a white loaf for the table.",
        "Order here: https://harbourlane.example/christmas",
      ]),
      past(4, "Thank you for this year", 8, 1797, 148, [
        "A few words from all of us at the bakery.",
        "You bought more rye bread than ever, and forty of you baked with us in the classes.",
        "Thank you. We hope to see you again in the new year.",
      ]),
    ],
    tests: [],
    off: [],
  };
}

export function practice(secret: PlatformSecret, deps: PlatformDeps): PlatformClient {
  const key = secret.kind === "key" ? secret.key : "";
  const store = deps.practice;
  const fail = (kind: PlatformError["kind"], detail: string | null = null) => new PlatformError("practice", kind, detail);
  const freePlan = key.includes("freeplan");
  const unnamed = key.includes("twolists");

  /** Every call goes through here, so an expired key fails everything. */
  async function open(): Promise<Memory> {
    if (!store || !key || key.includes("expired")) throw fail("reconnect");
    let memory = await store.read(key) as Memory | null;
    if (!memory?.campaigns) await store.write(key, memory = start(deps.now()));
    return memory;
  }
  const save = (memory: Memory) => store!.write(key, memory);

  function find(memory: Memory, id: string): Stored {
    const found = memory.campaigns.find((c) => c.id === id);
    if (!found) throw fail("not_found");
    return found;
  }

  function stateOf(c: Stored): CampaignState {
    if (!c.sendAt) return "draft";
    const since = deps.now().getTime() - Date.parse(c.sendAt);
    return since < 0 ? "scheduled" : since < SENDING_MS ? "sending" : "sent";
  }

  function lookUp({ listId, partId }: Audience) {
    const list = LISTS.find((l) => l.id === listId);
    const part = partId ? list?.parts.find((p) => p.id === partId) : null;
    if (!list || part === undefined) throw fail("not_found");
    return { listName: list.name, partName: part?.name ?? null, people: part?.people ?? list.people };
  }

  function summary(c: Stored): CampaignSummary {
    const state = stateOf(c);
    const { listName, partName, people } = lookUp(c.audience);
    return {
      id: c.id,
      state,
      subject: c.subject,
      audienceName: unnamed ? null : partName ? `${listName}: ${partName}` : listName,
      sendAt: state === "scheduled" ? c.sendAt : null,
      sentAt: state === "sent" ? c.sendAt : null,
      people,
      editUrl: null,
    };
  }

  function view(c: Stored, content?: boolean): Campaign {
    return {
      ...summary(c),
      previewText: c.previewText,
      html: content ? c.html : null,
      text: content ? c.text : null,
      audience: unnamed ? null : c.audience,
      fromName: c.fromName,
      fromEmail: c.fromEmail,
      replyTo: c.replyTo,
    };
  }

  return {
    async account() {
      await open();
      return {
        id: `practice:${key}`,
        name: "Harbour Lane Bakery",
        timeZone: "Europe/Oslo",
        postalAddress: "12 Harbour Lane, 0123 Exampletown",
        canSchedule: !freePlan,
        planName: freePlan ? "Free" : "Standard",
      };
    },

    async lists() {
      await open();
      return LISTS.map((l) => ({
        ...l,
        parts: l.parts.map((p) => ({ ...p })),
        reason: "You get this email because you signed up in our shop.",
        defaultFrom: { ...SENDER },
        partsCut: false,
      }));
    },

    async count(audience) {
      await open();
      return lookUp(audience);
    },

    async senders() {
      await open();
      return [
        { ...SENDER, verified: true },
        { name: "Harbour Lane news", email: "news@harbourlane.example", verified: false },
      ];
    },

    async createDraft(draft, made) {
      const memory = await open();
      lookUp(draft.audience);
      const stored: Stored = { ...draft, id: `p${memory.next++}`, sendAt: null };
      memory.campaigns.push(stored);
      await save(memory);
      await made(stored.id);
    },

    async updateDraft(id, draft) {
      const memory = await open();
      const c = find(memory, id);
      if (c.sendAt) throw fail("too_late");
      lookUp(draft.audience);
      Object.assign(c, draft);
      await save(memory);
    },

    async read(id, options) {
      return view(find(await open(), id), options?.content);
    },

    async recent(limit) {
      return (await open()).campaigns.slice(-limit).reverse().map(summary);
    },

    async sendTest(id, email) {
      const memory = await open();
      find(memory, id);
      memory.tests.push({ id, email, at: deps.now().toISOString() });
      await save(memory);
    },

    async schedule(id, at) {
      const memory = await open();
      const c = find(memory, id);
      if (freePlan) throw fail("plan", "Scheduling is not part of the free plan.");
      if (key.includes("busy")) throw fail("busy");
      if (key.includes("silent")) throw fail("unknown_outcome");
      if (["sending", "sent"].includes(stateOf(c))) throw fail("too_late");
      onQuarter("practice", at);
      if (at.getTime() <= deps.now().getTime()) throw fail("refused", "The time has passed.");
      c.sendAt = at.toISOString();
      await save(memory);
      if (key.includes("unclear")) throw fail("unknown_outcome");
    },

    async unschedule(id) {
      const memory = await open();
      const c = find(memory, id);
      if (["sending", "sent"].includes(stateOf(c))) throw fail("too_late");
      c.sendAt = null;
      await save(memory);
    },

    async results(id): Promise<Totals> {
      const c = find(await open(), id);
      const asOf = deps.now().toISOString();
      if (stateOf(c) !== "sent") return { asOf };
      const { people } = lookUp(c.audience);
      const delivered = c.delivered ?? Math.round(people * 0.983);
      const clicked = c.clicked ?? Math.round(delivered * 0.117);
      return {
        recipients: people,
        delivered,
        clicked,
        unsubscribed: Math.round(delivered * 0.003),
        bounced: people - delivered,
        complaints: 0,
        links: [{ url: SHOP, clicked }],
        asOf,
      };
    },

    async unsubscribe(listId, email) {
      const memory = await open();
      lookUp({ listId, partId: null });
      memory.off.push({ listId, email });
      await save(memory);
    },

    async uploadPicture() {
      await open();
      return PICTURE;
    },
  };
}
