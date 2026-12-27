// deno-lint-ignore-file no-explicit-any
/** A small in-memory stand-in for the newsletter tables, for tests. It knows the unique rules and the two claim functions. */
import type { Deps, Person } from "./core.ts";
import { connectAccount } from "./core.ts";
import type { NewsletterPolicy } from "./rollout.ts";

type Row = Record<string, any>;
type Test = (row: Row) => boolean;

const OPEN = ["waiting", "scheduling", "unknown"];
const DEFAULTS: Record<string, Row> = {
  newsletter_connections: { status: "active", new_apps: true, reason: null, logo_url: null, brand_color: null },
  newsletters: {
    send_at: null, sent_at: null, totals: null, totals_at: null, test_to: null, test_at: null, test_hash: null, next_check_at: null,
  },
  newsletter_requests: {
    status: "waiting", asked: {}, payload: null, note: null, failure: null, decided_by: null, decided_at: null, app_name: null, asked_by: null,
    asked_notice_at: null, reminder_notice_at: null, ended_notice_at: null, newsletter_id: null, part_id: null, part_name: null, send_at: null,
    asked_hash: null, approved_hash: null, removed: 0, not_found: 0, dropped_at: null, dropped_notice_at: null,
  },
};

export class FakeDatabase {
  tables: Record<string, Row[]> = {};
  /** Runs before every write, for tests about two people at once. */
  beforeWrite: ((table: string, kind: string) => Promise<void> | void) | null = null;
  private clock = 0;
  constructor(readonly now: () => Date) {}

  rows(table: string): Row[] {
    return this.tables[table] ??= [];
  }

  from(table: string): any {
    return new Query(this, table);
  }

  add(table: string, values: Row): Row | string {
    // Never two rows with the same created_at: "the newest" must be one row.
    const stamp = new Date(this.now().getTime() + this.clock++).toISOString();
    const row: Row = { id: crypto.randomUUID(), created_at: stamp, updated_at: stamp, ...DEFAULTS[table], ...values };
    if (table === "newsletter_requests" && row.newsletter_id && OPEN.includes(row.status) &&
      this.rows(table).some((r) => r.newsletter_id === row.newsletter_id && OPEN.includes(r.status))) return "23505";
    this.rows(table).push(row);
    return row;
  }

  rpc(name: string, _args?: unknown): any {
    const now = this.now().getTime();
    const found: Row[] = [];
    if (name === "claim_newsletter_notices") {
      for (const r of this.rows("newsletter_requests")) {
        if (r.kind === "unsubscribe" && r.status === "scheduling" && Date.parse(r.updated_at) < now - 600_000) {
          Object.assign(r, { status: "waiting", decided_by: null, decided_at: null });
        }
        if (r.status === "waiting" && Date.parse(r.expires_at) <= now) {
          Object.assign(r, { status: "expired", payload: null });
          for (const n of this.rows("newsletters")) if (n.id === r.newsletter_id && n.status === "waiting") Object.assign(n, { status: "draft", send_at: null });
        }
        const claim = (notice: string, column: string) => {
          r[column] = new Date(now).toISOString();
          found.push({ request_id: r.id, workspace_id: r.workspace_id, notice });
        };
        if (r.status === "waiting" && !r.asked_notice_at) claim("asked", "asked_notice_at");
        else if (r.kind === "send" && r.dropped_at && !r.dropped_notice_at) claim("dropped", "dropped_notice_at");
        else if (["expired", "scheduled"].includes(r.status) && r.kind === "send" && !r.dropped_at && !r.ended_notice_at) claim(r.status, "ended_notice_at");
      }
    } else if (name === "claim_newsletter_checks") {
      for (const n of this.rows("newsletters")) {
        if (!n.next_check_at || Date.parse(n.next_check_at) > now) continue;
        n.next_check_at = new Date(now + 600_000).toISOString();
        found.push({ newsletter_id: n.id });
      }
    }
    return Promise.resolve({ data: found, error: null });
  }
}

class Query {
  private tests: Test[] = [];
  private kind: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private values: any = null;
  private keys: string[] = [];
  private sort: { column: string; up: boolean } | null = null;
  private most = 1000;
  private only: "one" | "maybe" | null = null;
  constructor(private db: FakeDatabase, private table: string) {}

  select(_columns?: string) { return this; }
  insert(values: any) { return this.with("insert", values); }
  update(values: any) { return this.with("update", values); }
  delete() { return this.with("delete", null); }
  upsert(values: any, options?: { onConflict?: string }) {
    this.keys = (options?.onConflict ?? "account_id").split(",");
    return this.with("upsert", values);
  }
  private with(kind: Query["kind"], values: any) {
    this.kind = kind;
    this.values = structuredClone(values);
    return this;
  }
  private where(test: Test) {
    this.tests.push(test);
    return this;
  }
  eq(column: string, value: unknown) { return this.where((r) => r[column] === value); }
  neq(column: string, value: unknown) { return this.where((r) => r[column] !== value); }
  in(column: string, values: unknown[]) { return this.where((r) => values.includes(r[column])); }
  is(column: string, value: unknown) { return this.where((r) => (r[column] ?? null) === value); }
  not(column: string, _is: "is", value: null) { return this.where((r) => (r[column] ?? null) !== value); }
  gt(column: string, value: string) { return this.where((r) => r[column] != null && Date.parse(r[column]) > Date.parse(value)); }
  order(column: string, options?: { ascending?: boolean }) {
    this.sort = { column, up: options?.ascending !== false };
    return this;
  }
  limit(most: number) {
    this.most = most;
    return this;
  }
  single() {
    this.only = "one";
    return this;
  }
  maybeSingle() {
    this.only = "maybe";
    return this;
  }

  private async run(): Promise<{ data: any; error: { code: string } | null }> {
    if (this.kind !== "select") await this.db.beforeWrite?.(this.table, this.kind);
    const rows = this.db.rows(this.table);
    let found = rows.filter((r) => this.tests.every((t) => t(r)));
    if (this.kind === "insert") {
      const added = this.db.add(this.table, this.values);
      if (typeof added === "string") return { data: null, error: { code: added } };
      found = [added];
    } else if (this.kind === "update") {
      const { account_id } = this.values;
      if (this.table === "newsletter_connections" && account_id && rows.some((r) => !found.includes(r) && r.account_id === account_id)) {
        return { data: null, error: { code: "23505" } };
      }
      for (const row of found) Object.assign(row, this.values);
    } else if (this.kind === "upsert") {
      const old = rows.find((r) => this.keys.every((k) => r[k] === this.values[k]));
      found = [old ? Object.assign(old, this.values) : this.db.add(this.table, this.values) as Row];
    } else if (this.kind === "delete") {
      this.db.tables[this.table] = rows.filter((r) => !found.includes(r));
    }
    if (this.sort) {
      const { column, up } = this.sort;
      found = [...found].sort((a, b) => (a[column] < b[column] ? -1 : a[column] > b[column] ? 1 : 0) * (up ? 1 : -1));
    }
    const data = structuredClone(found.slice(0, this.most));
    if (!this.only) return { data, error: null };
    if (data.length > 1 || (!data.length && this.only === "one")) return { data: null, error: { code: "PGRST116" } };
    return { data: data[0] ?? null, error: null };
  }
  then(done: (value: any) => unknown, failed?: (error: unknown) => unknown) {
    return this.run().then(done, failed);
  }
}

export const POLICY: NewsletterPolicy = { enabled: true, platforms: ["practice"], scheduling: true, removals: true, chatgpt: false };
export const WORKSPACE = "11111111-1111-4111-8111-111111111111";
export const OWNER: Person = { workspaceId: WORKSPACE, userId: "22222222-2222-4222-8222-222222222222", role: "owner" };

/** A workspace with a connected practice account, a clock that can be moved, and nothing else. */
export async function world(key = "bakery") {
  let time = Date.parse("2027-01-04T10:00:00Z");
  const now = () => new Date(time);
  const db = new FakeDatabase(now);
  db.rows("newsletter_rollout").push({ id: true, workspace_ids: null, blocked_workspace_ids: [], ...POLICY });
  db.rows("users").push({ id: OWNER.userId, display_name: "Maria Example", email: "maria@example.test" });
  db.rows("workspace_members").push({ workspace_id: WORKSPACE, user_id: OWNER.userId, role: "owner" });
  const deps: Deps = {
    db, now, appUrl: "https://staging.mcpemails.com", env: () => undefined,
    encrypt: (text) => Promise.resolve("sealed:" + btoa(encodeURIComponent(text))),
    decrypt: (text) => Promise.resolve(decodeURIComponent(atob(text.slice(7)))),
    fetch: () => Promise.reject(new Error("no network in tests")), wait: () => Promise.resolve(),
  };
  const connected = await connectAccount(deps, POLICY, OWNER, { platform: "practice", secret: { kind: "key", key }, canSchedule: true });
  if (!connected.ok) throw new Error(`could not connect: ${connected.code}`);
  return {
    db, deps, connection: connected.id, access: [connected.id],
    app: { workspaceId: WORKSPACE, userId: OWNER.userId, app: { keyId: "33333333-3333-4333-8333-333333333333", name: "Claude" } },
    pass: (minutes: number) => { time += minutes * 60_000; },
    /** What the pretend platform holds. */
    platform: () => db.rows("newsletter_practice")[0].data as { campaigns: Row[]; tests: Row[]; off: Row[] },
  };
}
