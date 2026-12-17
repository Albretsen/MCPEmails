import { useEffect, useState } from "react";
import { getMailApi, type Inbox, type InboxReview, makeKey } from "../../api";
import { useSessionStore } from "../../auth/session-store";
import { keys } from "../../data/keys";
import { startReply } from "../../data/mail-actions";
import { queryClient } from "../../data/query-client";
import { useComposeStore } from "../../state/compose-store";
import { Button } from "../../ui";
import s from "./Assistant.module.css";

export function DailyReview() {
  const session = useSessionStore((state) => state.fromCache ? null : state.session);
  if (!session?.inbox_review) return null;
  return <Review key={session.user.id + session.workspace_id} inboxes={session.inboxes} />;
}

function Review({ inboxes }: { inboxes: Inbox[] }) {
  const [review, setReview] = useState<InboxReview>();
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const composing = useComposeStore((state) => !!state.compose);
  const api = getMailApi();
  useEffect(() => {
    let active = true;
    const refresh = () => {
      api.inboxReview?.().then((result) => {
        if (active) setReview(result);
      }).catch(() => { if (active) setReview(undefined); });
    };
    refresh();
    const timer = window.setInterval(refresh, 300000);
    return () => { active = false; window.clearInterval(timer); };
  }, [api]);
  if (!review) return null;
  const id = review.inbox_id;
  const eligible = inboxes.filter((i) => i.access === "send" && i.status === "ok");
  const selected = eligible.find((inbox) => inbox.inbox_id === choice)?.inbox_id ?? eligible[0]?.inbox_id;
  async function act(work: () => Promise<void>) {
    setBusy(true);
    setError(false);
    try { await work(); } catch { setError(true); } finally { setBusy(false); }
  }
  return (
    <details className={s.review}>
      <summary>Daily inbox review · {id ? review.items ? review.items.length + " reviewed" : "On" : "Off"}</summary>
      {id ? <>
        <p>{inboxes.find((i) => i.inbox_id === id)?.email_address} · Daily from 07:00 UTC</p>
        <Button size="sm" disabled={busy} onClick={() => void act(async () => setReview(await api.inboxReview!({ inbox_id: null })))}>
          Turn off and clear review
        </Button>
        <p>{review.published_at ? new Date(review.published_at).toLocaleString() : "Waiting for the first review."}</p>
        {review.items?.map((item) => (
          <article key={item.id}>
            <strong>{item.priority.toUpperCase()} · {item.subject}</strong>
            <p>{item.summary}</p>
            {item.draft && <>
              <p>{item.draft}</p>
              <Button size="sm" disabled={busy || composing} onClick={() => void act(async () => {
                const detail = await api.readMessage(id, item.id, { include_html: false });
                const key = makeKey(id, item.id);
                if (detail.key !== key || detail.subject.slice(0, 180) !== item.subject ||
                    getMailApi() !== api || useComposeStore.getState().compose) throw new Error();
                queryClient.setQueryData(keys.message(key), detail);
                startReply(key, "reply", item.draft ?? "");
              })}>Review reply</Button>
            </>}
          </article>
        ))}
      </> : <>
        <p>Daily from 07:00 UTC, share the subjects and up to 3,000 text characters each from the three newest unread emails received in the past day with OpenAI. Summaries and suggested replies stay encrypted here for up to 48 hours. Nothing sends automatically.</p>
        <select aria-label="Inbox for daily review" value={selected ?? ""} onChange={(e) => setChoice(e.target.value)}>
          {eligible.map((i) => <option key={i.inbox_id} value={i.inbox_id}>{i.email_address}</option>)}
        </select>{" "}
        <Button size="sm" disabled={busy || !selected} onClick={() => void act(async () => setReview(await api.inboxReview!({ inbox_id: selected! })))}>
          Turn on
        </Button>
      </>}
      {error && <p role="alert">Could not complete that action. Try again.</p>}
    </details>
  );
}
