import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { errorText, type HostBridge } from "../bridge";
import type { NewsletterData, NewsletterStatus } from "../contract";
import { claimDraft, onDraftSignal, signalTag } from "../draft-signal";
import { formatWhen } from "../format";
import { newsletterData } from "../plain-result";
import { REPLAY_AGE_MS } from "../store";
import { Btn, Line, Notice, TextLink } from "./ui";

// ---------------------------------------------------------------------------
// The newsletter card: one newsletter, or one request to take people off a
// list. It mounts on the newsletter tools' plain answer and never approves
// anything: "Review and approve" opens the page where an owner or admin does.
// The server decides which buttons exist (`can`).
//
// An answer older than REPLAY_AGE_MS is a re-mounted card: it re-reads before
// it offers anything. After that it re-reads on focus and on becoming visible,
// never on a timer and never twice within READ_GAP_MS ("Check again" is the
// person asking, and is only held back while a call is running).
//
// Older cards for the same newsletter fold, over the draft card's channel
// (draft-signal.ts): each card claims with the time of the answer it was
// mounted with, and the older one of two folds.
// ---------------------------------------------------------------------------

export const READ_GAP_MS = 10_000;

const TONE: Partial<Record<NewsletterStatus, string>> = {
  waiting_for_approval: "warning",
  scheduled: "info",
  sending: "info",
  sent: "success",
  done: "success",
  rejected: "danger",
  unknown: "danger",
};

const count = (n: number) => n.toLocaleString("en-US");
const people = (n: number) => `${count(n)} ${n === 1 ? "person" : "people"}`;
const were = (n: number) => (n === 1 ? "was" : "were");

/** It was stopped on its way out: some people may already have it. */
const stopped = (d: NewsletterData) =>
  d.kind === "newsletter" && d.status === "unknown" && d.problemCodes.includes("stopped");

function statusWords(d: NewsletterData): string {
  const unsub = d.kind === "unsubscribe";
  switch (d.status) {
    case "draft":
      return "Draft. Not scheduled";
    case "waiting_for_approval":
      return "Waiting for your approval";
    case "scheduled":
      return "Scheduled. Not sent yet";
    case "sending":
      return `${d.platform} is sending`;
    case "sent":
      return d.sentAt ? `Sent ${d.sentAt}` : "Sent";
    case "done":
      return d.removed ? "Taken off the list" : d.removedCount === 0 ? "Nobody removed" : "Not confirmed";
    case "rejected":
      if (!unsub) return "Rejected. No list send";
      return d.removedCount ? `Rejected. ${people(d.removedCount)} removed` : "Rejected. Nobody removed";
    case "expired":
      if (!unsub) return "Approval expired. No list send";
      // After a stop halfway it was approved once, so "not approved" would be wrong.
      return d.removedCount ? `Closed. ${people(d.removedCount)} removed` : "Not approved in time. Nobody removed";
    case "cancelled":
      return "List send cancelled. Draft saved";
    case "gone":
      return `No longer in ${d.platform}`;
    default:
      if (unsub) return "Not finished yet";
      return stopped(d) ? "Stopped while sending" : "Status unknown";
  }
}

/** The one or two sentences under the fields that depend on the state. */
function notes(d: NewsletterData): string[] {
  const out: (string | false)[] = [];
  if (d.kind === "unsubscribe") {
    const n = d.removedCount ?? 0;
    const absent = !!d.notFoundCount && `${people(d.notFoundCount)} ${were(d.notFoundCount)} not on the list.`;
    if (d.status === "waiting_for_approval") {
      out.push(
        n > 0 && `${people(n)} ${were(n)} removed so far.`,
        absent,
        `Nobody ${n > 0 ? "else " : ""}is removed until an owner or admin approves.`,
      );
    } else if (d.removedCount === null && (d.status === "unknown" || (d.status === "done" && !d.removed))) {
      out.push(d.say);
    } else if (d.status === "unknown") {
      out.push(n > 0 ? `${people(n)} removed so far.` : "Nobody is removed so far.", absent);
    } else {
      const partly = d.status === "rejected" || d.status === "expired";
      out.push(
        n > 0 && `${people(n)} ${were(n)} removed.${partly ? " The others are still on the list." : ""}`,
        absent,
      );
    }
  } else if (stopped(d)) {
    out.push(`Some people may already have it. ${d.platform} shows who got it.`);
  } else if (d.status === "unknown") {
    out.push(d.say);
  } else if (d.status === "draft") {
    out.push(
      d.requestWithdrawn && "Editing withdrew the old request.",
      `Saved in ${d.platform}. Nothing went to the list.`,
    );
  } else if (d.status === "waiting_for_approval") {
    out.push(
      !!d.expires && `Approve by ${d.expires}.`,
      "An owner or admin must approve in the browser.",
    );
  } else if (d.status === "scheduled") {
    out.push(
      !!d.sendAt && `${d.platform} sends it ${d.sendAt}.`,
      !!d.decided && `Approved ${d.decided}.`,
      !!d.cancelUntil && `Cancel until ${d.cancelUntil}.`,
    );
  } else if (d.status === "rejected") {
    out.push(!!d.note && `Note: ${d.note}`);
  } else if (d.status === "expired") {
    out.push("Nobody approved before the send time. The draft stays. Ask for a new time.");
  }
  if (d.kind === "newsletter" && d.test) {
    out.push(
      `${d.platform} accepted the last test for ${d.test.to}${d.test.at && `, ${d.test.at}`}.`,
      !d.test.current && "The newsletter changed after that test.",
    );
  }
  if (d.kind === "newsletter" && d.can.edit !== null) out.push(editNote(d));
  return out.filter((x): x is string => !!x);
}

function editNote(d: NewsletterData): string {
  if (d.can.edit) return d.status === "waiting_for_approval"
    ? "Editing in chat withdraws this request."
    : "You can edit this draft in chat.";
  switch (d.editBlockedBy) {
    case "external": return `Created in ${d.platform}. Read-only here.`;
    case "platform_edit": return `Review edits in ${d.platform} first.`;
    case "unknown":
    case "busy": return "Editability unconfirmed.";
    case "plan": return "Editing requires a different plan.";
    default: return "Read-only in chat.";
  }
}

/** A fact line for the model after a change: status only, no instructions. */
function contextLine(d: NewsletterData): string {
  const what = d.kind === "unsubscribe" ? "unsubscribe request" : "newsletter";
  const removed = d.removedCount ?? (d.status === "unknown" ? "not known" : d.removed ? "yes" : "no");
  return (
    `MCPEmails newsletter card: ${what} ${d.id} has status ${d.status}.` +
    (d.kind === "unsubscribe"
      ? ` People removed${d.status === "unknown" ? " so far" : ""}: ${removed}.`
      : stopped(d)
      ? " It was stopped on its way out. Some people may already have it."
      : ` Sent to the list: ${d.sentToList ? "yes" : d.status === "unknown" ? "not known" : "no"}.` +
        (d.test ? " Test accepted." : "") +
        (d.can.edit === null ? "" : ` Editable in chat: ${d.can.edit ? "yes" : "no"}.`))
  );
}

export function Newsletter(props: { seed: NewsletterData; bridge: HostBridge }) {
  const { bridge, seed } = props;
  const [d, setData] = useState(seed);
  const stale = !seed.checkedAt || Date.now() - seed.checkedAt > REPLAY_AGE_MS;
  // "old": a re-mounted answer not yet re-read. "failed": the last read failed.
  const [read, setRead] = useState<"ok" | "old" | "failed">(stale ? "old" : "ok");
  const [folded, setFolded] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Refs: listeners set up once must see the current values.
  const shown = useRef(seed);
  const busy = useRef(false);
  const lastRead = useRef(stale ? 0 : Date.now());
  const foldedNow = useRef(false);

  /** Take a tool answer about this same thing; false when it is not one. */
  const adopt = (sc: unknown): boolean => {
    const next = newsletterData(sc);
    if (!next || next.id !== shown.current.id || next.kind !== shown.current.kind) return false;
    const prev = shown.current;
    shown.current = next;
    setData(next);
    setRead("ok");
    if (next.status !== prev.status || next.can.edit !== prev.can.edit || next.removedCount !== prev.removedCount || next.test?.at !== prev.test?.at) {
      void bridge.updateModelContext(contextLine(next));
    }
    return true;
  };

  const reread = (asked = false) => {
    if (busy.current || foldedNow.current || (!asked && Date.now() - lastRead.current < READ_GAP_MS)) return;
    busy.current = true;
    lastRead.current = Date.now();
    const { kind, id } = shown.current;
    bridge
      .callServerTool("newsletter_read", kind === "unsubscribe" ? { request_id: id } : { newsletter_id: id })
      .then((r) => {
        if (r.isError || !adopt(r.structuredContent)) setRead("failed");
      }, () => setRead("failed"))
      .finally(() => (busy.current = false));
  };

  const test = () => {
    if (busy.current) return;
    busy.current = true;
    setTesting(true);
    setError(null);
    bridge
      .callServerTool("newsletter_test", { newsletter_id: shown.current.id })
      .then((r) => {
        // Its answer may be shorter than a read's; the read below settles it.
        if (!r.isError && adopt(r.structuredContent)) return;
        const text = r.content?.find((c) => c?.type === "text")?.text;
        setError((r.isError && text?.slice(0, 300)) || "Could not send a test.");
      }, (e) => setError(errorText(e)))
      .finally(() => {
        busy.current = false;
        setTesting(false);
      });
  };

  const open = (url: string) => {
    setError(null);
    bridge.openLink(url).then(
      (opened) => opened || setError("Could not open the page."),
      (e) => setError(errorText(e)),
    );
  };

  useEffect(() => {
    const at = seed.checkedAt;
    const tag = `newsletter:${seed.id}`;
    const claim = () => at && claimDraft({ ids: [tag], mounted: at });
    const off = onDraftSignal((sig) => {
      if (sig.kind !== "claim" || !at || sig.mounted === null || !sig.ids.includes(signalTag(tag)!)) return;
      if (sig.mounted > at) {
        foldedNow.current = true;
        setFolded(true);
      } else if (sig.mounted < at) {
        // An older card that mounted after this one: answer it. It folds and
        // says nothing more, so this cannot loop.
        claim();
      }
    });
    claim();
    const onVisible = () => {
      if (document.visibilityState === "visible") reread();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    // A chat can scroll the frame back on screen without giving it focus.
    const observer = window.IntersectionObserver && new window.IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) onVisible();
    });
    observer?.observe(document.documentElement);
    if (stale) reread();
    return () => {
      observer?.disconnect();
      off();
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  if (folded) {
    return (
      <div class="hdr">
        <div class="hdr-l">
          <span class="dot" data-tone="neutral" aria-hidden="true" />
          <b>Newer version below</b>
          <span class="muted">{d.subject || d.list}</span>
        </div>
        <div class="hdr-r">
          <TextLink
            onClick={() => {
              foldedNow.current = false;
              setFolded(false);
              setRead("old");
              reread(true);
            }}
          >
            Open here
          </TextLink>
        </div>
      </div>
    );
  }

  const unsub = d.kind === "unsubscribe";
  const n = d.persons.length + d.morePersons;
  const results = !unsub && d.status === "sent";
  // `people` holds only who is left, so it counts the request only before anyone was handled, or while it waits.
  const counted = n > 0 && (d.status === "waiting_for_approval" || (!d.removedCount && !d.notFoundCount));
  const tone = stopped(d) ? "warning" : unsub && d.status === "unknown" ? "info" : TONE[d.status] ?? "neutral";
  const fresh = read === "ok";

  const button = (label: string, url: string, primary?: boolean) =>
    url ? (
      <Btn variant={primary ? "primary" : "default"} onClick={() => open(url)}>
        {label}
        {primary && <span aria-hidden="true"> ↗</span>}
      </Btn>
    ) : null;
  const platformBtn = () => button(`Open in ${d.platform}`, d.editUrl);
  const testBtn = () =>
    d.can.test ? (
      <Btn soft busy={testing} onClick={test}>
        {testing ? "Sending a test…" : "Send me a test"}
      </Btn>
    ) : null;
  const checkBtn = <Btn onClick={() => reread(true)}>Check again</Btn>;

  // Two at most, primary first. None until a re-mounted card has re-read.
  let actions: ComponentChildren[] = [];
  if (read === "failed") actions = [checkBtn];
  else if (!fresh) actions = [];
  else if (d.can.approve && d.reviewUrl && d.status === "waiting_for_approval") {
    actions = [button("Review and approve", d.reviewUrl, true), unsub ? null : testBtn()];
  } else if (unsub) actions = d.status === "unknown" ? [checkBtn] : [];
  else if (d.status === "draft" || d.status === "waiting_for_approval") actions = [testBtn(), platformBtn()];
  else if (d.status === "scheduled") actions = [d.can.cancel ? button("Cancel or change", d.viewUrl) : platformBtn()];
  else if (d.status === "sending") actions = [button("See status", d.viewUrl)];
  else if (d.status === "sent") actions = [button("See results", d.viewUrl)];
  else if (d.status === "unknown" && !stopped(d)) actions = [checkBtn, platformBtn()];
  else actions = [platformBtn()];

  const check = d.facts.concat(d.hosts.map(({ host, n }) => `${n} ${n === 1 ? "link" : "links"} to ${host}`));
  // Passed, the words, the words when it failed, the problem that says it.
  const checks: Array<[boolean | null, string, string, string]> = d.checks
    ? [
      [d.checks.unsubscribe, "Unsubscribe link", "No unsubscribe link", "missing_unsubscribe"],
      [d.checks.address, "postal address", "No postal address", "missing_address"],
      [d.checks.sender, "verified sender", "Sender is not verified", "unverified_sender"],
    ]
    : [];
  const passed = checks.filter((c) => c[0]).map((c) => c[1]).join(", ");

  return (
    <div class="nl">
      <div class="hdr">
        <div class="hdr-l">
          <span class="dot" data-tone={fresh ? tone : "neutral"} aria-hidden="true" />
          {unsub
            ? <b>Take {counted ? people(n) : "people"} off the list</b>
            : <b>Newsletter</b>}
          <span class="muted">{[d.platform, unsub ? d.list : d.account].filter(Boolean).join(" · ")}</span>
        </div>
        <div class="hdr-r">
          <span class="muted" role="status">
            {fresh ? statusWords(d) : read === "old" ? "Checking latest status…" : "Not checked"}
          </span>
        </div>
      </div>

      {!unsub && (
        <div class="nl-preview">
          <b dir="auto">{d.from || "Sender not set"}</b>
          <div dir="auto">{d.subject || "(no subject)"}</div>
          {d.previewText && <p class="line" dir="auto">{d.previewText}</p>}
        </div>
      )}
      {results ? (
        d.totals?.nums.length ? (
          <>
            <dl class="nl-nums">
              {d.totals.nums.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{count(value)}</dd>
                </div>
              ))}
            </dl>
            <Line>As of {d.totals.asOf}</Line>
          </>
        ) : <Line>No numbers from {d.platform} yet.</Line>
      ) : unsub ? (
        <>
          {d.persons.length > 0 && (
            <ul class="nl-people">
              {d.persons.map((p, i) => (
                <li key={i}>
                  <span dir="auto">{[p.name, p.email].filter(Boolean).join(" · ")}</span>
                  {p.quote && <p class="nl-quote" dir="auto">{p.quote}</p>}
                </li>
              ))}
            </ul>
          )}
          {d.morePersons > 0 && <Line>and {d.morePersons} more on the review page</Line>}
        </>
      ) : (
        <>
          <dl class="fields">
            <dt>To</dt>
            <dd dir="auto">
              <b>{d.audienceUnknown ? "Audience unknown" : [d.list, d.part].filter(Boolean).join(", ") || "Not set"}</b>
              {!d.audienceUnknown && d.people !== null && <span class="muted"> · {people(d.people)}</span>}
              {d.asked !== null && d.asked !== d.people && <span class="muted"> ({count(d.asked)} when asked)</span>}
            </dd>
            <dt>Send</dt>
            <dd>{d.status === "cancelled" ? "Not scheduled" : d.sendAt || "Not set"}</dd>
          </dl>
          {d.excerpt && <p class="nl-excerpt" dir="auto">{d.excerpt}</p>}
          {check.length > 0 && (
            <Line>
              {check.slice(0, 4).join(" · ")}
              {check.length > 4 && ` and ${check.length - 4} more on the review page`}
            </Line>
          )}
          {passed && <p class="line"><span class="nl-ok" aria-hidden="true">✓ </span>{passed[0].toUpperCase() + passed.slice(1)}</p>}
          {checks.filter((c) => c[0] === false && !d.problemCodes.includes(c[3])).map((c) => <Notice key={c[2]} tone="warning">{c[2]}</Notice>)}
          {d.problems.map((text, i) =>
            // "stopped" is what the status words and the line under the fields already say.
            !text || (stopped(d) && d.problemCodes[i] === "stopped") ? null : <Notice key={i} tone="danger">{text}</Notice>
          )}
          {(d.status === "draft" || d.status === "waiting_for_approval") &&
            d.warnings.map((text) => <Notice key={text} tone="warning">{text}</Notice>)}
        </>
      )}

      {fresh && notes(d).map((text) => <Line key={text}>{text}</Line>)}
      {!!d.checkedAt && !unsub && <Line>Last checked {formatWhen(new Date(d.checkedAt).toISOString())}</Line>}
      {read === "failed" && (
        <Notice tone="warning">Could not check this {unsub ? "request" : "newsletter"}.</Notice>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      {actions.some(Boolean) && <div class="acts nl-acts">{actions}</div>}
    </div>
  );
}
