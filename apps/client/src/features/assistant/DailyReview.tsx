import { useEffect, useRef, useState } from "react";
import { ApiError, getMailApi, type Inbox, type InboxReview, makeKey } from "../../api";
import { useSessionStore } from "../../auth/session-store";
import { keys } from "../../data/keys";
import { startReply } from "../../data/mail-actions";
import { queryClient } from "../../data/query-client";
import { useComposeStore } from "../../state/compose-store";
import { useSelectionStore } from "../../state/selection-store";
import { useUiStore } from "../../state/ui-store";
import { Button } from "../../ui";
import s from "./Assistant.module.css";

export function DailyReview({ preview = false }: { preview?: boolean }) {
  const session = useSessionStore((state) => state.fromCache ? null : state.session);
  if (!session?.inbox_review) return null;
  return <Review key={session.user.id + session.workspace_id} inboxes={session.inboxes} preview={preview} />;
}

function Review({ inboxes, preview }: { inboxes: Inbox[]; preview: boolean }) {
  const [review, setReview] = useState<InboxReview>();
  const [choice, setChoice] = useState("");
  const [action, setAction] = useState<"save" | "refresh" | { reply: string } | null>(null);
  const busy = action !== null;
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [denied, setDenied] = useState(false);
  const version = useRef(0);
  const pending = useRef(false);
  const composing = useComposeStore((state) => !!state.compose);
  const api = getMailApi();

  useEffect(() => {
    if (denied) return;
    const refresh = async () => {
      if (pending.current) return;
      const request = ++version.current;
      try {
        const result = await api.inboxReview?.();
        if (request === version.current) {
          setAction(null);
          setReview(result);
          setError("");
        }
      } catch (e) {
        if (request !== version.current) return;
        setAction(null);
        setReview(undefined);
        if (e instanceof ApiError && [401, 403, 404].includes(e.status)) setDenied(true);
        else setError("Could not load the review.");
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 300000);
    return () => { version.current++; window.clearInterval(timer); };
  }, [api, denied, reload]);

  function reloadReview() {
    setError("");
    setAction("refresh");
    setReload((n) => n + 1);
  }

  if (denied) return null;
  if (!review) return (
    <div className={s.review} role="status">
      {error || "Loading review…"} {error && <Button onClick={reloadReview}>Retry</Button>}
    </div>
  );

  const id = review.inbox_id;
  const eligible = inboxes.filter((i) => i.access === "send" && i.status === "ok");
  const selected = eligible.find((i) => i.inbox_id === choice)?.inbox_id ?? "";
  const inbox = inboxes.find((i) => i.inbox_id === id);
  const rank = { urgent: 0, normal: 1, fyi: 2 };
  const items = review.items?.slice().sort((a, b) => rank[a.priority] - rank[b.priority]);

  async function save(target: string | null) {
    pending.current = true;
    version.current++;
    setAction("save");
    setError("");
    try {
      setReview(await api.inboxReview!({ inbox_id: target }));
      setChoice("");
    } catch {
      setError("Could not save your settings. Try again.");
    } finally { pending.current = false; setAction(null); }
  }

  async function openReply(inboxId: string, item: NonNullable<InboxReview["items"]>[number]) {
    pending.current = true;
    version.current++;
    setAction({ reply: item.id });
    setError("");
    try {
      const request = version.current;
      const detail = await api.readMessage(inboxId, item.id, { include_html: false });
      const key = makeKey(inboxId, item.id);
      if (version.current !== request || detail.key !== key || detail.subject.slice(0, 180) !== item.subject ||
          getMailApi() !== api || useComposeStore.getState().compose) throw new Error();
      queryClient.setQueryData(keys.message(key), detail);
      startReply(key, "reply", item.draft ?? "");
      if (useComposeStore.getState().compose?.replyTo !== key) throw new Error();
      useUiStore.getState().setChatFull(false);
      useSelectionStore.getState().select(key);
    } catch {
      setError("Could not open this message. It may have moved.");
    } finally { pending.current = false; setAction(null); }
  }

  return (
    <details className={preview ? s.preview : s.review} open={preview || undefined}>
      <summary>Daily inbox review · {id ? items ? items.length + " reviewed" : "On" : "Off"}</summary>
      {preview && <p className={s.previewNote}>Staging uses local excerpts and sample replies. No mail goes to an AI provider.</p>}
      {id ? <>
        <p>{inbox?.email_address ?? "Inbox unavailable"} · Daily from 07:00 UTC</p>
        <div className={s.reviewActions}>
          <Button disabled={busy} onClick={reloadReview}>{action === "refresh" ? "Refreshing…" : "Refresh"}</Button>
          <Button variant="ghost" disabled={busy} onClick={() => void save(null)}>{action === "save" ? "Clearing…" : "Turn off and clear review"}</Button>
        </div>
        <p role="status">{review.published_at ? "Last reviewed " + new Date(review.published_at).toLocaleString() : "Waiting for the first review."}</p>
        {items?.length === 0 && <p>No new unread messages to review.</p>}
        {composing && items?.some((item) => item.draft) && <p role="status">Finish your open draft before reviewing another reply.</p>}
        {items?.map((item) => (
          <article key={item.id}>
            <strong>{item.priority.toUpperCase()} · {item.subject || "(no subject)"}</strong>
            <p>{item.summary}</p>
            {item.draft && <>
              <div className={s.draft}><strong>Suggested reply</strong><p>{item.draft}</p></div>
              <Button variant="primary" disabled={busy || composing} onClick={() => void openReply(id, item)}>
                <span aria-live="polite">{action && typeof action === "object" && action.reply === item.id ? "Opening reply…" : "Review reply"}</span>
              </Button>
            </>}
          </article>
        ))}
      </> : <>
        <p>Starting at 07:00 UTC each day, review up to three unread emails from the past day. Nothing sends automatically.</p>
        {!preview && <p>OpenAI receives each subject and up to 3,000 characters of message text.</p>}
        <p>Summaries and suggested replies stay encrypted here for up to 48 hours.</p>
        {eligible.length ? <>
          <label>Inbox for daily review
            <select value={selected} disabled={busy} onChange={(e) => setChoice(e.target.value)}>
              <option value="">Choose an inbox</option>
              {eligible.map((i) => <option key={i.inbox_id} value={i.inbox_id}>{i.email_address}</option>)}
            </select>
          </label>
          <Button variant="primary" disabled={busy || !selected} onClick={() => void save(selected)}>{action === "save" ? "Turning on…" : "Turn on"}</Button>
        </> : <p role="status">Connect an inbox you can send from to turn on reviews.</p>}
      </>}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
