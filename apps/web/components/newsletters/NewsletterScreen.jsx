'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useLocale } from 'next-intl';
import { Icon } from '../Primitives';
import { CANCEL_BEFORE_MS, listChanged } from '../../../../supabase/functions/mcp-server/newsletters/contract.ts';
import { copyFor, fill } from './copy.mjs';
import { clock, day, number, when, zoneName } from './format.mjs';
import { Banner, Button, Shell } from './parts';
import { Preview } from './Preview';
import { TimeEditor } from './TimeEditor';
import { useAction, useClock, useFocus, useRequestClosed } from './useAction';

/**
 * One newsletter, as its platform holds it now: /approvals/<request id> and
 * /newsletters/<newsletter id>. Everything from the newsletter is shown as text
 * or inside the sandboxed frame. Only an owner or admin gets buttons; the
 * server checks that again on every POST.
 *
 * Nothing says "Scheduled" or "Sent" unless the view from the server says so.
 */

/** States a person can still approve from. All but the first by picking a time themselves. */
const OPEN = ['waiting_for_approval', 'draft', 'rejected', 'expired', 'cancelled'];
/** Problems that mean there is no approve button at all, with the reason on top. */
const NO_BUTTON = ['reconnect', 'platform_plan', 'drafts_only', 'list_unclear', 'list_gone'];

function peopleText(t, count) {
  if (count === null || count === undefined) return t.envelope.peopleUnknown;
  return count === 1 ? t.envelope.person : fill(t.envelope.people, { count: number(count, t.dateLocale) });
}

/** A link as words plus its whole address. Only web and mail addresses become links. */
function LinkRow({ link, platform, t }) {
  const safe = /^(https?:|mailto:|tel:)/i.test(link.url);
  const merge = !safe && /[*{%[]/.test(link.url);
  return (
    <li>
      <span className="nlp-link-words">
        {link.label || t.check.noWords}
        {link.button ? <span className="nlp-tag">{t.check.button}</span> : null}
      </span>
      {merge ? (
        <span className="nlp-address">{fill(t.check.added, { platform })}</span>
      ) : safe ? (
        <a className="nlp-address" href={link.url} target="_blank" rel="noopener noreferrer nofollow">
          {link.url}<span className="nlp-sr"> ({t.check.newTab})</span>
        </a>
      ) : (
        <span className="nlp-address">{link.url}</span>
      )}
    </li>
  );
}

function Results({ view, t }) {
  const { totals, timeZone, platform } = view;
  const keys = ['recipients', 'delivered', 'clicked', 'unsubscribed', 'bounced', 'complaints'];
  const shown = keys.filter((key) => typeof totals?.[key] === 'number');
  return (
    <section className="card nlp-card nlp-section" aria-labelledby="nlp-results">
      <h2 id="nlp-results">{t.results.heading}</h2>
      {shown.length === 0 ? <p className="nlp-note">{fill(t.results.none, { platform: platform.name })}</p> : (
        <dl className="nlp-results">
          {shown.map((key) => (
            <div key={key}><dt>{t.results[key]}</dt><dd>{number(totals[key], t.dateLocale)}</dd></div>
          ))}
        </dl>
      )}
      {totals?.asOf ? <p className="nlp-note">{fill(t.results.asOf, { time: when(totals.asOf, timeZone, t.dateLocale, t.zoneTime) })}</p> : null}
    </section>
  );
}

export function NewsletterScreen({ view: firstView, preview: firstPreview, csrfToken, canManage, planAllows, serverNow, approvalId, review = false }) {
  const locale = useLocale();
  const t = copyFor(locale);
  const { view, preview, busy, run } = useAction({ view: firstView, preview: firstPreview, csrfToken });
  const now = useClock(serverNow);
  const { ref, focus } = useFocus();

  const [freshReview, setFreshReview] = useState(review && !approvalId && firstView.status === 'cancelled');
  const [picked, setPicked] = useState(null);
  const [editing, setEditing] = useState(false);
  const [ticked, setTicked] = useState(false);
  const [tickError, setTickError] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState('');
  const [message, setMessage] = useState(null);
  const [announce, setAnnounce] = useState('');
  // A cancel took our question back, but the platform could not be asked.
  const [withdrawn, setWithdrawn] = useState(false);

  const zone = view.timeZone;
  const platform = view.platform.name;
  const at = (iso) => when(iso, zone, t.dateLocale, t.zoneTime);
  const short = (iso) => `${day(iso, zone, t.dateLocale)}, ${clock(iso, zone, t.dateLocale)}`;

  const waiting = view.status === 'waiting_for_approval';
  // A tab left open past the closing time: nothing can be approved from it.
  const closed = waiting && view.decideBy !== null && now >= Date.parse(view.decideBy);
  const status = closed ? 'expired' : view.status;
  // Made in the platform: to read, nothing to decide.
  const external = view.id.startsWith('ext-');
  // A request URL must never become a shortcut to approve a later request or a saved draft.
  const superseded = approvalId && (approvalId !== view.requestId || status === 'draft');
  const saved = status === 'cancelled';
  const ended = (approvalId && !waiting) || (saved && !freshReview);
  const open = OPEN.includes(status) && !ended && !closed && !external;

  const usable = (iso) => iso && Date.parse(iso) > now;
  const previousTime = !saved && (usable(view.sendAt) || !open) ? view.sendAt : null;
  const sendAt = open ? picked ?? previousTime : previousTime;

  // Stopped on its way out: it has its own heading, so it is not listed again below.
  const stopped = status === 'unknown' && view.problems.some((p) => p.code === 'stopped');
  const head = withdrawn ? 'withdrawn' : stopped ? 'stopped' : waiting && !closed && !canManage ? 'waiting_others' : status;
  const blockers = view.problems.filter((p) => p.blocks && p.code !== 'stopped');
  const warnings = view.problems.filter((p) => !p.blocks);
  const listMoved = listChanged(view.list.asked, view.list.people);
  const unclear = blockers.some((p) => p.code === 'list_unclear');
  const explained = blockers.some((p) => NO_BUTTON.includes(p.code)) || !view.content || planAllows === false;
  const noButton = explained || !view.can.schedule;
  // After an approve or a cancel. A test changes nothing about the newsletter.
  const unknown = message?.code === 'unknown_outcome' && message.action !== 'test';
  const closedElsewhere = useRequestClosed(waiting ? view.requestId : null, !closed && !superseded && !busy && !unknown);
  const canDecide = canManage && open && !unknown;
  const cancelUntil = view.cancelUntil;
  const canCancel = canManage && status === 'scheduled' && view.can.cancel && (!cancelUntil || now < Date.parse(cancelUntil));

  const who = view.asked?.app ?? view.asked?.person ?? t.yourAiApp;
  const listName = view.list.name || fill(unclear ? t.envelope.unclear : t.envelope.unknown, { platform });
  const listLabel = view.list.partName ? fill(t.envelope.part, { list: listName, part: view.list.partName }) : listName;
  // With recipients we cannot name, a count would claim more than we know.
  const toLine = view.list.audienceUnknown && view.list.name
    ? `${listLabel} · ${fill(t.envelope.unknown, { platform })}`
    : !view.list.name && view.list.people === null ? listLabel : `${listLabel}, ${peopleText(t, view.list.people)}`;

  const sub = (() => {
    if (head === 'stopped' || head === 'withdrawn') return fill(t.sub[head], { platform });
    if (external) return fill(t.sub.external, { platform });
    if (status === 'scheduled') {
      return fill(view.list.people === null ? t.sub.scheduledNoCount : t.sub.scheduled, { platform, when: at(view.sendAt), people: peopleText(t, view.list.people) });
    }
    if (status === 'sent') return fill(view.sentAt ? t.sub.sent : t.sub.sentNoTime, { platform, when: at(view.sentAt) });
    return fill(t.sub[head], { platform, who });
  })();

  /** What a problem is about, as words: its detail is a date or a number for two of them. */
  const detailOf = ({ code, detail }) => (
    code === 'repeat' && detail ? at(detail) : code === 'missing_pictures' ? view.picturesToAdd.filter(Boolean).join(', ') : detail
  );

  const refusal = (answer, action) => fill(t[`${action}Errors`]?.[answer.code] ?? t.errors[answer.code] ?? t.errors.generic, {
    platform,
    detail: answer.detail ?? '',
    shown: answer.people ? peopleText(t, answer.people.shown) : '',
    now: answer.people ? peopleText(t, answer.people.now) : '',
  });

  const fail = (answer, action) => {
    setMessage({ code: answer.code, action, text: refusal(answer, action) });
    focus('message');
  };

  const approve = async () => {
    if (busy || !canDecide || noButton || superseded) return;
    setMessage(null);
    if (blockers.length > 0) {
      setMessage({ code: 'fix_first', text: t.decision.fixFirst });
      focus('message');
      return;
    }
    if (!sendAt) {
      setEditing(true);
      setMessage({ code: 'pick', text: t.time.missing });
      return;
    }
    if (view.tickNeeded && !ticked) {
      setTickError(true);
      focus('tick');
      return;
    }
    setAnnounce(fill(t.decision.announceApproving, { platform }));
    const answer = await run('approve', view.id, {
      ...(waiting ? { request_id: view.requestId } : {}),
      hash: view.content.hash,
      people: view.list.people,
      sendAt,
      listConfirmed: ticked,
    });
    if (!answer) return;
    if (!answer.ok) {
      if (['changed', 'list_changed', 'being_changed'].includes(answer.code)) setTicked(false);
      if (answer.code === 'tick_needed') setTickError(true);
      setAnnounce('');
      fail(answer);
      return;
    }
    setFreshReview(false);
    setPicked(null);
    setAnnounce(answer.view?.status === 'scheduled' ? `${t.title.scheduled}. ${at(answer.view.sendAt)}` : '');
    focus('title');
  };

  const reject = async () => {
    if (busy) return;
    setMessage(null);
    const answer = await run('reject', view.id, { request_id: view.requestId, note: note.trim() });
    if (!answer) return;
    if (!answer.ok) { fail(answer); return; }
    setRejecting(false);
    setAnnounce(t.title.rejected);
    focus('title');
  };

  const cancel = async () => {
    if (busy) return;
    setMessage(null);
    const answer = await run('cancel', view.id, {});
    if (!answer) return;
    setConfirming(false);
    if (!answer.ok) { fail(answer, 'cancel'); return; }
    setPicked(null);
    setTicked(false);
    setFreshReview(false);
    const unsure = answer.checked === false;
    setWithdrawn(unsure);
    setAnnounce(unsure ? `${t.title.withdrawn}. ${fill(t.sub.withdrawn, { platform })}` : t.title.cancelled);
    focus('title');
  };

  const test = async () => {
    if (busy) return;
    setMessage(null);
    const answer = await run('test', view.id, {});
    if (!answer) return;
    if (!answer.ok) { fail(answer, 'test'); return; }
    setAnnounce(fill(t.test.done, { to: answer.view?.test?.to ?? '' }));
  };

  if (superseded || closedElsewhere) return (
    <Shell alt={t.brandAlt}>
      <header className="review-head" role="status"><h1>{t.after.closed}</h1></header>
      {/* The current URL may already be the newsletter. Load a fresh view even then. */}
      <a className="nlp-link" href={`/newsletters/${view.id}`}>{t.after.latest}</a>
    </Shell>
  );

  const facts = view.facts;
  const passed = Object.keys(t.checks).filter((key) => view.checks[key]);
  const showCheck = open && (view.changed.length > 0 || listMoved || facts.length > 0 || warnings.length > 0 || Boolean(view.content));
  const stopAt = sendAt ? new Date(Date.parse(sendAt) - CANCEL_BEFORE_MS).toISOString() : null;
  const changedLine = view.changed.length > 0 ? fill(t.check.changed, { what: view.changed.map((c) => t.check.fields[c]).join(', ') }) : null;
  const platformLink = view.editUrl ? (
    <a className="nlp-link" href={view.editUrl} target="_blank" rel="noopener noreferrer nofollow">{fill(t.open, { platform })}</a>
  ) : null;

  return (
    <Shell alt={t.brandAlt}>
      <p className="nlp-sr" role="status">{announce}</p>

      <header className="review-head">
        <div className="review-kicker">{t.kicker[head]}</div>
        <h1 tabIndex={-1} ref={ref('title')}>{saved && open ? t.after.review : saved && approvalId ? t.after.cancelled : fill(t.title[head], { platform })}</h1>
        <p className="sub">{saved && open ? t.after.fresh : sub}</p>
        {/* Always reload from the platform, even after cancelling again on the same review URL. */}
        {ended && canManage && !noButton && !unknown && !external ? (
          <p><a className="btn btn-secondary nlp-btn" href={`/newsletters/${view.id}?review=1`}>{t.after.again}</a></p>
        ) : null}
      </header>

      {message ? (
        <Banner tone="warn" alert innerRef={ref('message')}>
          <p>{message.text}</p>
          {message.code === 'changed' && changedLine ? <p>{changedLine}</p> : null}
          {['csrf', 'network', 'generic', 'being_changed'].includes(message.code) ? (
            <p><Button onClick={() => window.location.reload()}>{t.reload}</Button></p>
          ) : null}
          {unknown ? (
            <p className="nlp-row">
              <Button onClick={() => window.location.reload()}>{t.checkAgain}</Button>
              {platformLink}
            </p>
          ) : null}
        </Banner>
      ) : null}

      {closed ? (
        <Banner tone="warn" alert>
          <p>{t.closed}</p>
          <p><Button onClick={() => window.location.reload()}>{t.reload}</Button></p>
        </Banner>
      ) : null}

      {stopped && platformLink ? <p className="nlp-row">{platformLink}</p> : null}
      {status === 'unknown' && !stopped && !unknown ? (
        <p className="nlp-row">
          <Button onClick={() => window.location.reload()}>{t.checkAgain}</Button>
          {platformLink}
        </p>
      ) : null}

      {status === 'scheduled' && !external ? (
        <section className="card nlp-card nlp-section">
          <p className="nlp-strong">{t.after.scheduledHint}</p>
          {view.decided?.by ? <p className="nlp-note">{fill(t.after.approvedBy, { by: view.decided.by, when: at(view.decided.at) })}</p> : null}
          {cancelUntil && canCancel ? <p className="nlp-note">{fill(t.after.cancelUntil, { time: clock(cancelUntil, zone, t.dateLocale), day: day(cancelUntil, zone, t.dateLocale) })}</p> : null}
          {cancelUntil && now >= Date.parse(cancelUntil) ? <p className="nlp-note">{fill(t.after.cancelLate, { platform })}</p> : null}
          {canCancel && !confirming ? (
            <div className="nlp-row">
              <Button innerRef={ref('cancel')} onClick={() => { setConfirming(true); focus('question'); }}>{t.after.cancel}</Button>
              <Link className="nlp-link" href="/dashboard/newsletters">{t.after.overview}</Link>
            </div>
          ) : null}
          {canCancel && confirming ? (
            <div role="group" aria-labelledby="nlp-question">
              <p id="nlp-question" className="nlp-strong" tabIndex={-1} ref={ref('question')}>{t.after.confirmCancel}</p>
              <div className="nlp-row">
                <Button onClick={() => { setConfirming(false); focus('cancel'); }}>{t.after.keep}</Button>
                <Button variant="destructive" busy={busy === 'cancel'} onClick={cancel}>{busy === 'cancel' ? t.after.cancelling : t.after.cancel}</Button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {status === 'rejected' && view.decided ? (
        <section className="card nlp-card nlp-section">
          {view.decided.by ? <p className="nlp-strong">{fill(t.after.rejectedBy, { by: view.decided.by, when: at(view.decided.at) })}</p> : null}
          {view.decided.note ? <p className="nlp-wrapany">{fill(t.after.note, { note: view.decided.note })}</p> : null}
          {view.decided.note ? <p className="nlp-note">{t.after.askAgain}</p> : null}
        </section>
      ) : null}

      {status === 'sent' ? <Results view={view} t={t} /> : null}

      <section className="card nlp-card nlp-section" aria-labelledby="nlp-who">
        <h2 id="nlp-who" className="nlp-sr">{t.envelope.label}</h2>
        <dl className="nlp-envelope">
          <div>
            <dt>{t.envelope.list}</dt>
            <dd>
              <strong>{toLine}</strong>
              {view.list.countedAt && view.list.people !== null ? <span className="nlp-muted nlp-block">{fill(t.envelope.counted, { time: short(view.list.countedAt) })}</span> : null}
            </dd>
          </div>
          <div>
            <dt>{t.envelope.from}</dt>
            <dd>
              <strong>{view.from.name}</strong> <span className="nlp-muted">{view.from.email}</span>
              {view.from.replyTo && view.from.replyTo !== view.from.email ? (
                <span className="nlp-muted nlp-block">{t.envelope.replyTo} {view.from.replyTo}</span>
              ) : null}
            </dd>
          </div>
          <div>
            <dt>{stopped ? t.envelope.planned : status === 'sent' ? t.kicker.sent : t.envelope.send}</dt>
            <dd>
              <strong>{sendAt ? at(sendAt) : t.envelope.notPicked}</strong>
              {!saved && picked && view.sendAt && picked !== view.sendAt ? <span className="nlp-muted nlp-block">{fill(t.time.asked, { when: at(view.sendAt) })}</span> : null}
              {canDecide && !noButton ? (
                <button type="button" className="nlp-linkbtn" ref={ref('change-time')} aria-expanded={editing} onClick={() => setEditing((v) => !v)}>
                  {sendAt ? t.time.change : t.time.pick}
                </button>
              ) : null}
            </dd>
          </div>
          {waiting && view.decideBy ? (
            <div><dt>{t.envelope.decideBy}</dt><dd>{at(view.decideBy)}</dd></div>
          ) : null}
          <div><dt>{t.envelope.account}</dt><dd>{view.accountName} ({platform})</dd></div>
        </dl>
        {view.test ? (
          <p className="nlp-note nlp-wrapany">{fill(view.test.current ? t.test.to : t.test.old, { to: view.test.to, time: at(view.test.at) })}</p>
        ) : null}
        {editing && canDecide ? (
          <TimeEditor
            value={sendAt} zone={zone} now={now} platform={platform} t={t}
            onPick={(iso) => {
              setPicked(iso);
              setEditing(false);
              setMessage(null);
              setAnnounce(fill(t.time.picked, { when: at(iso) }));
              focus('change-time');
            }}
            onClose={() => { setEditing(false); focus('change-time'); }}
          />
        ) : null}
        <div className="nlp-subject">
          <p><strong>{view.from.name || view.from.email}</strong></p>
          <p className="nlp-subject-line">{view.subject}</p>
          <p className="nlp-muted">{view.previewText || t.envelope.noPreview}</p>
        </div>
        {canDecide && (!noButton || waiting) ? <a className="nlp-link" href="#nlp-decide">{waiting && view.requestId ? t.decision.jump : t.decision.jumpApprove}</a> : null}
      </section>

      {blockers.length > 0 && (open || ended || status === 'unknown') ? (
        <section className="nlp-section" aria-labelledby="nlp-blockers">
          <h2 id="nlp-blockers">{t.blockers}</h2>
          {blockers.map((problem) => (
            <Banner key={`${problem.code}:${problem.detail}`} tone="warn" title={fill(t.problems[problem.code].title, { platform })}>
              {detailOf(problem) ? <p className="nlp-wrapany">{detailOf(problem)}</p> : null}
              <p>{fill(t.problems[problem.code].fix, { platform })}</p>
              {['reconnect', 'missing_address', 'drafts_only'].includes(problem.code) ? (
                <p><Link className="nlp-link" href="/dashboard/newsletters">{problem.code === 'reconnect' ? t.reconnect : t.after.overview}</Link></p>
              ) : null}
              {platformLink && problem.code !== 'reconnect' ? <p>{platformLink}</p> : null}
            </Banner>
          ))}
        </section>
      ) : null}

      {showCheck ? (
        <section className="card nlp-card nlp-section" aria-labelledby="nlp-check">
          <h2 id="nlp-check">{t.check.heading}</h2>
          {changedLine ? <p className="nlp-strong">{changedLine}</p> : null}
          {listMoved ? <p className="nlp-strong">{fill(t.check.listChanged, { before: peopleText(t, view.list.asked), now: peopleText(t, view.list.people) })}</p> : null}
          {warnings.length > 0 ? (
            <ul className="nlp-warnings">
              {warnings.map((problem) => (
                <li key={`${problem.code}:${problem.detail}`}>
                  <Icon name="shield" size={16} />
                  <span>
                    <strong>{fill(t.problems[problem.code].title, { platform })}</strong>
                    {detailOf(problem) ? <span className="nlp-block nlp-wrapany">{detailOf(problem)}</span> : null}
                    <span className="nlp-block nlp-muted">{fill(t.problems[problem.code].fix, { platform })}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {facts.length > 0 ? (
            <>
              <h3>{t.check.facts}</h3>
              <ul className="nlp-facts">
                {facts.map((fact, i) => (
                  <li key={`${fact.text}:${i}`}>
                    {fill(t.check.values[fact.kind], { value: fact.text })}
                    {fact.context && fact.context !== fact.text ? ` ${fill(t.check.context, { context: fact.context })}` : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <h3>{fill(t.check.links, { count: view.links.length })}</h3>
          {view.links.length === 0 ? <p className="nlp-note">{t.check.noLinks}</p> : (
            <ul className="nlp-links">
              {view.links.map((link, i) => <LinkRow key={`${link.url}:${i}`} link={link} platform={platform} t={t} />)}
            </ul>
          )}
        </section>
      ) : null}

      <section className="card nlp-card nlp-section" aria-labelledby="nlp-preview">
        <h2 id="nlp-preview">{t.preview.heading}</h2>
        <Preview view={view} preview={preview} t={t} />
        {view.picturesToAdd.length > 0 ? (
          <>
            <h3>{t.preview.pictures}</h3>
            <ul className="nlp-facts">{view.picturesToAdd.map((picture, i) => <li key={`${picture}:${i}`}>{picture}</li>)}</ul>
          </>
        ) : null}
        <div className="nlp-foot">
          {passed.length > 0 ? (
            <ul className="nlp-passed">
              {passed.map((key) => <li key={key}><Icon name="check" size={16} />{t.checks[key]}</li>)}
            </ul>
          ) : null}
          <div className="nlp-test">
            {!ended && canManage && view.can.test && planAllows !== false ? (
              <Button busy={busy === 'test'} onClick={test}>{busy === 'test' ? t.test.busy : t.test.button}</Button>
            ) : null}
          </div>
        </div>
      </section>

      {open ? (
        <section id="nlp-decide" className="nlp-section" aria-labelledby="nlp-decide-title">
          <h2 id="nlp-decide-title" className="nlp-sr">{t.decision.heading}</h2>
          {!canManage ? <Banner><p>{t.decision.readOnly}</p></Banner> : null}
          {canDecide ? (
            <>
              {planAllows === false ? (
                <Banner><p>{t.decision.plan}</p><p><Link className="nlp-link" href="/dashboard/billing">{t.decision.upgrade}</Link></p></Banner>
              ) : null}
              {noButton && !explained ? <Banner><p>{t.decision.notNow}</p></Banner> : null}
              {!noButton && !rejecting && view.tickNeeded ? (
                <div className={`card nlp-tick${tickError ? ' has-error' : ''}`}>
                  <label>
                    <input
                      type="checkbox" checked={ticked} ref={ref('tick')}
                      aria-invalid={tickError || undefined} aria-describedby={tickError ? 'nlp-tick-error' : undefined}
                      onChange={(e) => { setTicked(e.target.checked); setTickError(false); }}
                    />
                    <span><strong>{t.decision.tick}</strong> <span className="nlp-muted">{t.decision.tickNote}</span></span>
                  </label>
                  {tickError ? <p id="nlp-tick-error" className="nlp-error" role="alert">{t.decision.tickError}</p> : null}
                </div>
              ) : null}
              {!noButton && !rejecting ? (
                <p className="nlp-recap">{fill(t.decision.recap, { list: listLabel, people: peopleText(t, view.list.people), when: sendAt ? at(sendAt) : t.envelope.notPicked })}</p>
              ) : null}
              {rejecting ? (
                <div className="card nlp-card">
                  <label className="nlp-field">
                    <span>{t.decision.noteLabel}</span>
                    <textarea className="input nlp-textarea" rows={3} maxLength={500} autoFocus value={note} aria-describedby="nlp-note-help" onChange={(e) => setNote(e.target.value)} />
                  </label>
                  <p id="nlp-note-help" className="nlp-note">{t.decision.noteHelp}</p>
                  <div className="nlp-actions">
                    <Button onClick={() => { setRejecting(false); focus('reject'); }}>{t.decision.back}</Button>
                    <Button variant="destructive" busy={busy === 'reject'} onClick={reject}>{busy === 'reject' ? t.decision.rejecting : t.decision.rejectConfirm}</Button>
                  </div>
                </div>
              ) : (
                <div className="nlp-actions">
                  {waiting && view.requestId ? (
                    <Button innerRef={ref('reject')} busy={busy !== null} onClick={() => { if (!busy) setRejecting(true); }}>{t.decision.reject}</Button>
                  ) : null}
                  {!noButton ? (
                    <Button variant="primary" busy={busy !== null} onClick={approve}>
                      {busy === 'approve' ? null : <Icon name="check" size={16} />}
                      {busy === 'approve' ? t.decision.approving : t.decision.approve}
                    </Button>
                  ) : null}
                </div>
              )}
              {!noButton && !rejecting && stopAt ? (
                <p className="review-note">
                  {fill(t.decision.cancelUntil, { time: clock(stopAt, zone, t.dateLocale), day: day(stopAt, zone, t.dateLocale), zone: zoneName(zone, t.zoneTime) })}
                </p>
              ) : null}
            </>
          ) : null}
        </section>
      ) : (
        <p className="review-note"><Link className="nlp-link" href="/dashboard/newsletters">{t.after.overview}</Link></p>
      )}
    </Shell>
  );
}
