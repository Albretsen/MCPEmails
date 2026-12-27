'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useLocale } from 'next-intl';
import { copyFor, fill } from './copy.mjs';
import { number, when } from './format.mjs';
import { Banner, Button, Shell } from './parts';
import { useAction, useClock, useFocus } from './useAction';

/** Who asked to leave which list, in their own words. Approve or reject. */
export function RemovalScreen({ view: firstView, csrfToken, canManage, serverNow, timeZone }) {
  const t = copyFor(useLocale());
  const { view, busy, run } = useAction({ view: firstView, preview: null, csrfToken });
  const now = useClock(serverNow);
  const { ref, focus } = useFocus();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const [message, setMessage] = useState(null);
  const [announce, setAnnounce] = useState('');
  // The counts the platform answered an approve with.
  const [result, setResult] = useState(null);

  const platform = view.platform.name;
  const at = (iso) => when(iso, timeZone ?? 'UTC', t.dateLocale, t.zoneTime);
  const closed = view.status === 'waiting_for_approval' && now >= Date.parse(view.decideBy);
  const status = closed ? 'expired' : view.status;
  const key = status in t.removal.title ? status : 'other';
  const open = status === 'waiting_for_approval';
  const who = view.asked?.app ?? view.asked?.person ?? t.yourAiApp;
  const people = (count) => (count === 1 ? t.envelope.person : fill(t.envelope.people, { count: number(count, t.dateLocale) }));

  // Taken off over every attempt, also when the request was closed afterwards.
  const taken = view.removed ?? 0;
  const already = taken > 0 ? fill(t.removal.already, { removed: people(taken) }) : '';
  const heading = taken > 0 && t.removal.titleAfter[key]
    ? fill(t.removal.titleAfter[key], { removed: people(taken) })
    : fill(t.removal.title[key], { list: view.listName, platform });
  const closedText = (count) => (count > 0 ? fill(t.removal.errors.expiredAfter, { removed: people(count) }) : t.removal.errors.expired);

  const doneText = (() => {
    const counts = result ?? { removed: taken, notFound: view.notFound ?? 0 };
    if (!counts.removed && !counts.notFound) return fill(t.removal.decidedDone, { platform });
    if (!counts.removed) return t.removal.noneThere;
    const missed = counts.notFound > 0 ? ` ${fill(t.removal.notFound, { count: number(counts.notFound, t.dateLocale) })}` : '';
    return `${fill(t.removal.doneMessage, { platform, removed: people(counts.removed) })}${missed}`;
  })();

  const fail = (answer) => {
    const text = answer.code === 'expired'
      ? closedText(answer.view?.removed ?? taken)
      : t.removal.errors[answer.code] ?? t.errors[answer.code] ?? t.errors.generic;
    // A platform that stopped half way says how far it got: "2/5".
    const part = /^(\d+)\/(\d+)$/.exec(answer.detail ?? '');
    const halfway = part ? ` ${fill(t.removal.halfway, { done: part[1], all: part[2] })}` : '';
    setMessage(`${fill(text, { platform, detail: part ? '' : answer.detail ?? '' })}${halfway}`);
    focus('message');
  };

  const approve = async () => {
    if (busy) return;
    setMessage(null);
    const answer = await run('approve', view.requestId, { request_id: view.requestId });
    if (!answer) return;
    if (!answer.ok) { fail(answer); return; }
    setResult({ removed: answer.removed ?? 0, notFound: answer.notFound ?? 0 });
    focus('title');
  };

  const reject = async () => {
    if (busy) return;
    setMessage(null);
    const answer = await run('reject', view.requestId, { request_id: view.requestId, note: note.trim() });
    if (!answer) return;
    if (!answer.ok) { fail(answer); return; }
    const count = answer.view?.removed ?? taken;
    setAnnounce(count > 0 ? fill(t.removal.titleAfter.rejected, { removed: people(count) }) : t.removal.title.rejected);
    focus('title');
  };

  return (
    <Shell alt={t.brandAlt}>
      <p className="nlp-sr" role="status">{result ? doneText : announce}</p>
      <header className="review-head">
        <div className="review-kicker">{t.removal.kicker[open && !canManage ? 'waiting_others' : key]}</div>
        <h1 tabIndex={-1} ref={ref('title')}>{heading}</h1>
        {open ? <p className="sub">{fill(canManage ? t.removal.sub : t.removal.subOthers, { who, platform })}</p> : null}
        {status === 'unknown' ? <p className="sub">{fill(t.removal.subUnknown, { platform })}</p> : null}
        {status === 'done' ? <p className="sub">{doneText}</p> : null}
        {(open || status === 'unknown' || key === 'other') && already ? <p className="sub">{already}</p> : null}
      </header>

      {message ? <Banner tone="warn" alert innerRef={ref('message')}><p>{message}</p></Banner> : null}
      {closed ? <Banner tone="warn" alert><p>{closedText(taken)}</p></Banner> : null}
      {status === 'unknown' ? <p className="nlp-row"><Button onClick={() => window.location.reload()}>{t.checkAgain}</Button></p> : null}

      <section className="card nlp-card nlp-section">
        <dl className="nlp-envelope">
          <div><dt>{t.removal.list}</dt><dd><strong>{view.listName}</strong></dd></div>
          <div><dt>{t.removal.count}</dt><dd>{number(view.count, t.dateLocale)}</dd></div>
          <div><dt>{t.envelope.account}</dt><dd>{view.accountName} ({platform})</dd></div>
          {open ? <div><dt>{t.removal.closes}</dt><dd>{at(view.decideBy)}</dd></div> : null}
        </dl>
      </section>

      <section className="card nlp-card nlp-section" aria-labelledby="nlp-people">
        <h2 id="nlp-people">{t.removal.who}</h2>
        {view.people.length === 0 ? <p className="nlp-note">{t.removal.emptied}</p> : (
          <ul className="nlp-people">
            {view.people.map((person) => (
              <li key={person.email}>
                <strong>{person.name || person.email}</strong>
                {person.name ? <span className="nlp-muted"> {person.email}</span> : null}
                {person.quote ? <blockquote>{t.removal.wrote} {person.quote}</blockquote> : null}
              </li>
            ))}
          </ul>
        )}
        {view.decided?.by ? <p className="nlp-note">{fill(t.after[status === 'rejected' ? 'rejectedBy' : 'approvedBy'], { by: view.decided.by, when: at(view.decided.at) })}</p> : null}
        {view.decided?.note ? <p className="nlp-wrapany">{fill(t.after.note, { note: view.decided.note })}</p> : null}
      </section>

      {open && !canManage ? <Banner><p>{t.decision.readOnly}</p></Banner> : null}
      {open && canManage && rejecting ? (
        <div className="card nlp-card">
          <label className="nlp-field">
            <span>{t.decision.noteLabel}</span>
            <textarea className="input nlp-textarea" rows={3} maxLength={500} autoFocus value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="nlp-actions">
            <Button onClick={() => { setRejecting(false); focus('reject'); }}>{t.decision.back}</Button>
            <Button variant="destructive" busy={busy === 'reject'} onClick={reject}>{busy === 'reject' ? t.decision.rejecting : t.removal.rejectConfirm}</Button>
          </div>
        </div>
      ) : null}
      {open && canManage && !rejecting ? (
        <div className="nlp-actions">
          <Button innerRef={ref('reject')} busy={busy !== null} onClick={() => { if (!busy) setRejecting(true); }}>{t.removal.reject}</Button>
          <Button variant="primary" busy={busy !== null} onClick={approve}>{busy === 'approve' ? t.removal.approving : t.removal.approve}</Button>
        </div>
      ) : null}
      {!open ? <p className="review-note"><Link className="nlp-link" href="/dashboard/newsletters">{t.after.overview}</Link></p> : null}
    </Shell>
  );
}
