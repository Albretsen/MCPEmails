import { QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMailApi, setMailApi } from "../api";
import { setLatency } from "../api/mock/latency";
import { MockMailApi } from "../api/mock/mock-mail-api";
import type { MessageRow, SessionInfo, WorkspaceRole } from "../api/types";
import { currentOverlay, getRoute, pushOverlay, resetRouterForTests } from "../app/router";
import { EMPTY_SESSION, useSessionStore } from "../auth/session-store";
import type { ListData } from "../data/cache";
import { keys, listMeta } from "../data/keys";
import { mailActions } from "../data/mail-actions";
import { queryClient } from "../data/query-client";
import { DailyReview } from "../features/assistant/DailyReview";
import { AssistantOverlays } from "../features/assistant/overlays";
import { openRow } from "../features/list/open-row";
import { actionItems } from "../features/palette/items";
import { ReaderPane } from "../features/reader";
import { SHORTCUTS, getShortcut, paletteActions, useGlobalShortcuts } from "../features/shell/shortcuts";
import { SidebarPane } from "../features/sidebar";
import { useAssistantStore } from "./assistant-store";
import { useComposeStore } from "./compose-store";
import {
  MAILBOX_READ_ONLY_DRAFT_NOTE,
  MAILBOX_READ_ONLY_EXPLANATION,
  READ_ONLY_EXPLANATION,
  READ_ONLY_LABEL,
  canSendFrom,
  canWrite,
  guardWrite,
  inboxAccess,
  refuseWrite,
} from "./permissions";
import { useSelectionStore } from "./selection-store";
import { useToastStore } from "./toast-store";
import { useUiStore } from "./ui-store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** `access`: inbox id -> what `/session` says about it (absent = no field). */
function signInAs(role: WorkspaceRole | null, access: Record<string, "read" | "send" | undefined> = {}): void {
  if (role == null) {
    useSessionStore.setState(EMPTY_SESSION);
    return;
  }
  const session = {
    user: { id: "u-1", email: "vera@example.com", display_name: "Vera" },
    workspaces: [{ id: "ws-1", display_name: "Acme", role, plan: "solo", web_client_enabled: true }],
    workspace_id: "ws-1",
    role,
    inboxes: Object.entries(access).map(([inbox_id, a]) => (a ? { inbox_id, access: a } : { inbox_id })),
    allowance: {},
  } as unknown as SessionInfo;
  useSessionStore.setState({ session, status: "ready", fromCache: false, errorCode: null });
}

const toastText = () => useToastStore.getState().toast?.text ?? null;
const settle = (ms = 20) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

const WRITE_IDS = ["archive", "trash", "move", "reply", "reply-all", "forward", "star", "mark-unread", "mark-read", "compose", "send"];

function spyOnActions() {
  return {
    archive: vi.spyOn(mailActions, "archive").mockResolvedValue(),
    trash: vi.spyOn(mailActions, "trash").mockResolvedValue(),
    move: vi.spyOn(mailActions, "move").mockResolvedValue(),
    markRead: vi.spyOn(mailActions, "markRead").mockResolvedValue(),
    star: vi.spyOn(mailActions, "star").mockResolvedValue(),
    send: vi.spyOn(mailActions, "send").mockReturnValue(true),
    schedule: vi.spyOn(mailActions, "schedule").mockResolvedValue(true),
    saveDraft: vi.spyOn(mailActions, "saveDraft").mockResolvedValue(),
    newCompose: vi.spyOn(mailActions, "newCompose").mockImplementation(() => {}),
    startReply: vi.spyOn(mailActions, "startReply").mockImplementation(() => {}),
    openDraft: vi.spyOn(mailActions, "openDraft").mockResolvedValue(),
  };
}

let spies: ReturnType<typeof spyOnActions>;
const calls = () => Object.values(spies).reduce((n, s) => n + s.mock.calls.length, 0);

beforeEach(() => {
  setLatency({ read: [0, 0], write: [0, 0], failWrites: false });
  setMailApi(new MockMailApi("pro"));
  queryClient.clear();
  window.history.replaceState(null, "", "/all/inbox");
  resetRouterForTests();
  useSelectionStore.setState({ scope: "all", folder: { role: "inbox" }, query: "", selectedKey: "a:m1", multiSel: [] });
  useUiStore.setState({ menu: null, viewport: "desktop", settings: { shortcutsEnabled: true, conversationView: true } });
  useComposeStore.setState({ compose: null });
  useToastStore.getState().dismiss();
  signInAs(null);
  spies = spyOnActions();
});

afterEach(() => {
  vi.restoreAllMocks();
  signInAs(null);
  useAssistantStore.setState({ push: null });
});

describe("canWrite", () => {
  it("allows writing with no session (mock mode, or not loaded yet)", () => {
    expect(canWrite()).toBe(true);
  });

  it("allows every role except viewer", () => {
    for (const role of ["owner", "admin", "member", "something-new"]) {
      signInAs(role);
      expect(canWrite()).toBe(true);
    }
    signInAs("viewer");
    expect(canWrite()).toBe(false);
  });

  it("refuseWrite explains once to a viewer and stays silent otherwise", () => {
    expect(refuseWrite()).toBe(false);
    expect(toastText()).toBeNull();
    signInAs("viewer");
    expect(refuseWrite()).toBe(true);
    expect(toastText()).toBe(READ_ONLY_EXPLANATION);
  });

  it("guardWrite passes arguments through when writing is allowed", () => {
    const run = vi.fn();
    guardWrite(run)(1, "two");
    expect(run).toHaveBeenCalledWith(1, "two");
    signInAs("viewer");
    guardWrite(run)(3, "four");
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe("shortcut registry", () => {
  it("marks exactly the actions that change or send mail", () => {
    expect(SHORTCUTS.filter((s) => s.write).map((s) => s.id).sort()).toEqual([...WRITE_IDS].sort());
  });

  it("viewer: no write shortcut reaches a mail action; each shows the explanation", () => {
    signInAs("viewer");
    useComposeStore.setState({ compose: { held: null, streaming: false } as never });
    for (const id of WRITE_IDS) {
      useToastStore.getState().dismiss();
      getShortcut(id)!.run();
      expect(toastText(), id).toBe(READ_ONLY_EXPLANATION);
    }
    expect(calls()).toBe(0);
    expect(useUiStore.getState().menu).toBeNull();
  });

  for (const role of ["member", null] as const) {
    it(`${role ?? "no session"}: write shortcuts call the mail actions as before`, () => {
      signInAs(role);
      for (const id of ["archive", "trash", "reply", "reply-all", "forward", "star", "mark-unread", "mark-read", "compose"]) getShortcut(id)!.run();
      expect(spies.archive).toHaveBeenCalledWith(["a:m1"]);
      expect(spies.trash).toHaveBeenCalledWith(["a:m1"]);
      expect(spies.startReply).toHaveBeenCalledTimes(3);
      expect(spies.star).toHaveBeenCalledTimes(1);
      expect(spies.markRead).toHaveBeenCalledWith(["a:m1"], false);
      expect(spies.markRead).toHaveBeenCalledWith(["a:m1"], true);
      expect(spies.newCompose).toHaveBeenCalledTimes(1);
      getShortcut("move")!.run();
      expect(useUiStore.getState().menu).toBe("move");
      expect(toastText()).toBeNull();
    });
  }

  it("viewer: navigation and the assistant shortcut are untouched", () => {
    signInAs("viewer");
    getShortcut("go-sent")!.run();
    expect(useSelectionStore.getState().folder).toEqual({ role: "sent" });
    getShortcut("help")!.run();
    expect(useUiStore.getState().menu).toBe("help");
    expect(toastText()).toBeNull();
  });
});

describe("command palette actions", () => {
  const item = (id: string) => actionItems(paletteActions(), () => "").find((i) => i.id === `action:${id}`)!;

  it("viewer: running a write item shows the explanation instead of acting", () => {
    signInAs("viewer");
    for (const id of ["archive", "trash", "reply", "star", "mark-unread", "compose"]) item(id).run();
    expect(calls()).toBe(0);
    expect(toastText()).toBe(READ_ONLY_EXPLANATION);
  });

  it("member: the same items act", () => {
    signInAs("member");
    item("archive").run();
    item("compose").run();
    expect(spies.archive).toHaveBeenCalledTimes(1);
    expect(spies.newCompose).toHaveBeenCalledTimes(1);
    expect(toastText()).toBeNull();
  });
});

describe("opening a draft row", () => {
  const draft = { key: "a:d1", folder_role: "drafts" } as unknown as MessageRow;

  it("opens the editor for a member and the reader for a viewer", () => {
    const editor = vi.spyOn(mailActions, "openRow").mockImplementation(() => {});
    signInAs("member");
    openRow(draft);
    expect(editor).toHaveBeenCalledTimes(1);
    signInAs("viewer");
    openRow(draft);
    expect(editor).toHaveBeenCalledTimes(1);
    expect(useSelectionStore.getState().selectedKey).toBe("a:d1");
  });
});

it("only a fresh eligible session shows the review, and opening a draft only fills the reply composer", async () => {
  const api = getMailApi();
  const page = await api.listMessages({ scope: "all", folder: { role: "inbox" }, limit: 1 });
  const row = page.rows[0]!;
  const send = vi.spyOn(api, "replyToMessage");
  const load = vi.fn(async () => ({
    inbox_id: row.inbox_id,
    items: [{ id: row.id, priority: "normal" as const, subject: row.subject, summary: "Summary", draft: "Draft only" }],
  }));
  api.inboxReview = load;
  signInAs("owner", { [row.inbox_id]: "send" });
  const session = { ...useSessionStore.getState().session!, inbox_review: true as const };
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<DailyReview />));
    expect(host.textContent).toBe("");
    await act(async () => useSessionStore.setState({ session, fromCache: true }));
    expect(load).not.toHaveBeenCalled();
    await act(async () => useSessionStore.setState({ fromCache: false }));
    expect(host.textContent).toContain("Summary");
    useUiStore.setState({ viewport: "phone", screen: "list", chatFull: true });
    useSelectionStore.setState({ selectedKey: null });
    pushOverlay("chat");
    const open = [...host.querySelectorAll("button")].find((button) => button.textContent === "Review reply")!;
    const original = api.readMessage.bind(api);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    vi.spyOn(api, "readMessage").mockImplementationOnce(async (...args) => {
      await gate;
      return original(...args);
    });
    await act(async () => open.click());
    expect(open.disabled).toBe(true);
    expect(open.textContent).toContain("Opening reply");
    release();
    await settle();
    const compose = useComposeStore.getState().compose;
    expect(compose?.replyTo).toBe(row.key);
    expect(compose?.body).toBe("Draft only");
    expect(useUiStore.getState().chatFull).toBe(false);
    expect(useUiStore.getState().screen).toBe("reader");
    expect(useSelectionStore.getState().selectedKey).toBe(row.key);
    expect(getRoute().messageKey).toBe(row.key);
    expect(currentOverlay()).toBeNull();
    expect(send).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
  }
});

it("staging review requires an explicit available mailbox and can clear an empty review", async () => {
  const api = getMailApi();
  const load = vi.fn(async (setting?: { inbox_id: string | null }) => ({
    inbox_id: setting?.inbox_id ?? null, items: [],
  }));
  api.inboxReview = load;
  signInAs("owner", { a: "send", b: "send", c: "read" });
  const session = useSessionStore.getState().session!;
  const inboxes = session.inboxes.map((i) => ({ ...i, email_address: i.inbox_id + "@example.invalid", status: "ok" as const }));
  const update = (rows: typeof inboxes) => useSessionStore.setState({ session: { ...session, inbox_review: true, inboxes: rows } });
  update(inboxes);
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<DailyReview preview />));
    expect(host.textContent).toContain("No mail goes to an AI provider");
    expect(host.textContent).not.toContain("OpenAI");
    const select = host.querySelector("select")!;
    const enable = host.querySelector("button")!;
    expect(enable.disabled).toBe(true);
    expect([...select.options].map((o) => o.value)).toEqual(["", "a", "b"]);
    const choose = (value: string) => act(async () => {
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await choose("a");
    await act(async () => update(inboxes.slice(1)));
    expect(enable.disabled).toBe(true);
    await choose("b");
    await act(async () => enable.click());
    expect(load).toHaveBeenLastCalledWith({ inbox_id: "b" });
    expect(host.textContent).toContain("No new unread");
    await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Turn off"))!.click());
    expect(load).toHaveBeenLastCalledWith({ inbox_id: null });
    await act(async () => update([]));
    expect(host.textContent).toContain("Connect an inbox");
  } finally {
    await act(async () => root.unmount());
  }
});

describe("rendered controls", () => {
  let host: HTMLDivElement;
  let root: Root;

  function Keys() {
    useGlobalShortcuts();
    return null;
  }

  async function mount(): Promise<void> {
    const page = await getMailApi().listMessages({ scope: "all", folder: { role: "inbox" }, limit: 50 });
    const unread = page.rows.find((m) => !m.is_read) ?? page.rows[0]!;
    // The list the row was opened from.
    queryClient.setQueryData<ListData>(keys.messages(listMeta("all", { role: "inbox" })), { pages: [page], pageParams: [null] });
    useSelectionStore.setState({ selectedKey: unread.key });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <Keys />
          <SidebarPane />
          <ReaderPane />
          <AssistantOverlays />
        </QueryClientProvider>,
      );
    });
    await settle(60);
  }

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  const button = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const toolbar = () => [...host.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')];
  const press = (key: string) =>
    act(async () => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });

  it("viewer: write controls are disabled and say why; opening does not mark read", async () => {
    signInAs("viewer");
    useAssistantStore.setState({ push: { approval_id: "ap-1", text: "Send to Dana", draft: {} as never } });
    await mount();

    const compose = button("Compose")!;
    expect(compose.disabled).toBe(true);
    expect(compose.title).toBe(READ_ONLY_EXPLANATION);

    const badge = host.querySelector<HTMLElement>("[data-read-only]")!;
    expect(badge.textContent).toContain(READ_ONLY_LABEL);
    expect(badge.title).toBe(READ_ONLY_EXPLANATION);

    const tools = toolbar();
    expect(tools.length).toBe(7);
    for (const t of tools) {
      expect(t.disabled, t.textContent ?? "").toBe(true);
      expect(t.title).toBe(READ_ONLY_EXPLANATION);
    }

    const approve = [...host.querySelectorAll("button")].find((b) => b.textContent === "Approve")!;
    expect(approve.disabled).toBe(true);
    expect(approve.title).toBe(READ_ONLY_EXPLANATION);
    const review = [...host.querySelectorAll("button")].find((b) => b.textContent === "Review")!;
    expect(review.disabled).toBe(false);

    expect(spies.markRead).not.toHaveBeenCalled();

    // Real key events through the global handler.
    for (const key of ["e", "#", "r", "s", "u", "c"]) await press(key);
    expect(calls()).toBe(0);
    expect(toastText()).toBe(READ_ONLY_EXPLANATION);
  });

  it("member: the same controls are enabled, and opening marks read", async () => {
    signInAs("member");
    useAssistantStore.setState({ push: { approval_id: "ap-1", text: "Send to Dana", draft: {} as never } });
    await mount();

    expect(button("Compose")!.disabled).toBe(false);
    expect(host.querySelector("[data-read-only]")).toBeNull();
    const tools = toolbar();
    expect(tools.length).toBe(7);
    for (const t of tools) expect(t.disabled).toBe(false);
    expect([...host.querySelectorAll("button")].find((b) => b.textContent === "Approve")!.disabled).toBe(false);

    const key = useSelectionStore.getState().selectedKey;
    expect(spies.markRead).toHaveBeenCalledWith([key], true, { silent: true });

    await press("e");
    expect(spies.archive).toHaveBeenCalledWith([key]);
    expect(toastText()).toBeNull();
  });

  it("no session (mock mode): nothing is disabled", async () => {
    await mount();
    expect(button("Compose")!.disabled).toBe(false);
    expect(host.querySelector("[data-read-only]")).toBeNull();
    for (const t of toolbar()) expect(t.disabled).toBe(false);
  });
});

describe("per-mailbox access", () => {
  it("reads access per inbox; a missing field (older server) is send", () => {
    signInAs("member", { a: "read", b: "send", c: undefined });
    expect(inboxAccess("a")).toBe("read");
    expect(inboxAccess("a:m1")).toBe("read");
    expect(inboxAccess("b")).toBe("send");
    expect(inboxAccess("c")).toBe("send");
    expect(inboxAccess("unknown")).toBe("send");
  });

  it("a target is allowed only when every inbox in it is", () => {
    signInAs("member", { a: "read", b: "send" });
    expect(canSendFrom("b")).toBe(true);
    expect(canSendFrom(["b:m1", "b:m2"])).toBe(true);
    expect(canSendFrom("a")).toBe(false);
    expect(canSendFrom(["b:m1", "a:m2"])).toBe(false);
    // No target: the workspace check, which drafts use.
    expect(canWrite()).toBe(true);
  });

  it("refuseWrite says the mailbox is read only; a viewer still gets the workspace line", () => {
    signInAs("member", { a: "read" });
    expect(refuseWrite("a:m1")).toBe(true);
    expect(toastText()).toBe(MAILBOX_READ_ONLY_EXPLANATION);
    signInAs("viewer", { a: "send" });
    expect(refuseWrite("a")).toBe(true);
    expect(toastText()).toBe(READ_ONLY_EXPLANATION);
  });

  it("mail actions on a read inbox never reach the API; drafts still save", async () => {
    vi.restoreAllMocks();
    signInAs("member", { a: "read", b: "send" });
    const api = getMailApi();
    const flags = vi.spyOn(api, "setFlags");
    const moves = vi.spyOn(api, "archiveMessages");
    const sends = vi.spyOn(api, "sendMessage");
    const drafts = vi.spyOn(api, "createDraft").mockResolvedValue({ inbox_id: "a", draft_id: "d1" });
    await mailActions.archive(["a:m1"]);
    await mailActions.star(["a:m1", "b:m1"], true);
    await mailActions.markRead(["a:m1"], true, { silent: true });
    expect(mailActions.send({ inbox_id: "a", to: "x@example.com" } as never)).toBe(false);
    mailActions.startReply("a:m1", "reply");
    expect(useComposeStore.getState().compose).toBeNull();
    expect(flags).not.toHaveBeenCalled();
    expect(moves).not.toHaveBeenCalled();
    expect(sends).not.toHaveBeenCalled();
    expect(toastText()).toBe(MAILBOX_READ_ONLY_EXPLANATION);

    mailActions.newCompose({ inbox_id: "a", to: "x@example.com", body: "hi" });
    expect(useComposeStore.getState().compose?.inbox_id).toBe("a");
    await mailActions.saveDraft({ silent: true });
    expect(drafts).toHaveBeenCalledTimes(1);
  });

  it("shortcuts act on the selected rows' mailbox", () => {
    signInAs("member", { a: "read", b: "send" });
    useSelectionStore.setState({ selectedKey: "a:m1" });
    getShortcut("archive")!.run();
    getShortcut("reply")!.run();
    expect(calls()).toBe(0);
    expect(toastText()).toBe(MAILBOX_READ_ONLY_EXPLANATION);
    useSelectionStore.setState({ selectedKey: "b:m1" });
    getShortcut("archive")!.run();
    expect(spies.archive).toHaveBeenCalledWith(["b:m1"]);
    // Compose is a draft: allowed with a read inbox in the workspace.
    getShortcut("compose")!.run();
    expect(spies.newCompose).toHaveBeenCalledTimes(1);
  });
});

describe("per-mailbox rendered controls", () => {
  let host: HTMLDivElement;
  let root: Root;

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  async function render(node: React.ReactNode): Promise<void> {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root.render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>);
    });
    await settle(60);
  }

  it("a read inbox: reader tools disabled with the mailbox line and a Read only label; sidebar marks it; no mark-read", async () => {
    const page = await getMailApi().listMessages({ scope: "all", folder: { role: "inbox" }, limit: 50 });
    const unread = page.rows.find((m) => !m.is_read) ?? page.rows[0]!;
    const inboxes = await getMailApi().listInboxes();
    signInAs("member", Object.fromEntries(inboxes.map((i) => [i.inbox_id, i.inbox_id === unread.inbox_id ? "read" : "send"])));
    queryClient.setQueryData<ListData>(keys.messages(listMeta("all", { role: "inbox" })), { pages: [page], pageParams: [null] });
    useSelectionStore.setState({ selectedKey: unread.key });
    await render(
      <>
        <SidebarPane />
        <ReaderPane />
      </>,
    );

    // Compose stays: drafts are allowed.
    expect(host.querySelector<HTMLButtonElement>('button[aria-label="Compose"]')!.disabled).toBe(false);
    // The workspace badge is for the retired viewer role only.
    expect(host.querySelector("[data-read-only]")).toBeNull();
    const tags = host.querySelectorAll("[data-mailbox-read-only]");
    // One in the sidebar row, one in the reader toolbar.
    expect(tags.length).toBe(2);
    for (const t of tags) expect(t.textContent).toBe(READ_ONLY_LABEL);
    const tools = [...host.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')];
    expect(tools.length).toBe(7);
    for (const t of tools) {
      expect(t.disabled).toBe(true);
      expect(t.title).toBe(MAILBOX_READ_ONLY_EXPLANATION);
    }
    expect(spies.markRead).not.toHaveBeenCalled();
  });

  it("compose from a read inbox: the Send row is one line, the draft still saves", async () => {
    // jsdom has no matchMedia (the composer asks for reduced motion).
    window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    const { ComposeCard } = await import("../features/compose/ComposeCard");
    const inboxes = await getMailApi().listInboxes();
    const id = inboxes[0]!.inbox_id;
    signInAs("member", { [id]: "read" });
    useComposeStore.getState().open({ inbox_id: id, mode: "new" });
    await render(<ComposeCard />);
    expect([...host.querySelectorAll("button")].some((b) => b.textContent?.startsWith("Send"))).toBe(false);
    expect(host.querySelector('button[aria-label="Schedule send"]')).toBeNull();
    expect(host.querySelector("[data-read-only-note]")?.textContent).toBe(MAILBOX_READ_ONLY_DRAFT_NOTE);
    expect(host.querySelector('button[aria-label="Discard draft"]')).not.toBeNull();
  });
});
