'use client';
import {BusyLabel} from '../AccessFeedback';
import { useFormStatus } from 'react-dom';
import { changeScope } from '../../../../../supabase/functions/mcp-server/calendar/change-scope.ts';
import { manage } from './actions';
import { reviewCopy, formatReviewTime } from './review-copy.mjs';

function Submit({action, children}) {
  const {pending} = useFormStatus();
  return <button className={action === 'approve' ? 'btn btn-primary' : 'btn btn-secondary'} type="submit"  name="action" value={action} disabled={pending} aria-busy={pending}><BusyLabel busy={pending}>{children}</BusyLabel></button>;
}

function Details({data, locale, fields, scope, zone}) {
  function display(key, value) {
    if (typeof value === 'boolean') return value ? '✓' : '–';
    if (key === 'start' || key === 'end') {
      const localDate = data.all_day && data.all_day_dates?.[key];
      return formatReviewTime(localDate || value, zone, locale);
    }
    if (Array.isArray(value)) return value.join('\n') || fields.empty;
    if (typeof value === 'object') return JSON.stringify(value, null, 2);
    if (['frequency', 'response', 'conference'].includes(key) && Object.hasOwn(fields, value)) return fields[value];
    return value || fields.empty;
  }
  return <dl>{Object.keys(fields).filter(key => Object.hasOwn(data, key) && data[key] != null).map(key =>
    <div key={key}><dt>{fields[key]}</dt><dd>{key === 'recurrence'
      ? <details><summary>{scope.details}</summary>
        <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{typeof data[key]==='string'?data[key]:JSON.stringify(data[key],null,2)}</pre></details>
      : <bdi>{display(key, data[key])}</bdi>}</dd></div>
  )}</dl>;
}

export default function Review({target, review, t, locale, keyLabel}) {
  const copy = reviewCopy[locale] ?? reviewCopy.en;
  const fields = {...t.fields, ...copy.fields};
  const scope = changeScope(review.plan.args, review.plan.before);
  // Graph returns the original in UTC. Compare both instants in the requested
  // zone, keeping each instant's own offset across daylight saving changes.
  const zone = review.plan.args.time_zone ?? review.plan.before?.time_zone ?? 'UTC';
  const conflicts = review.plan.conflicts;
  return <form action={manage}>
      <input type="hidden" name="id" value={target.id}/><input type="hidden" name="review" value={review.id}/>
      <h2>{t.review} · {t[review.plan.action]}</h2>
      <bdi>{target.account} / {review.plan.calendar} · {keyLabel}</bdi>
      {scope !== 'event' && <strong data-change-scope={scope}>{copy.scope[scope]}</strong>}
      {review.plan.before && <><strong>{t.current}</strong><Details zone={zone} data={review.plan.before} fields={fields} scope={copy.scope} locale={locale}/></>}
      {(review.plan.action !== 'cancel' || review.plan.args.occurrence_id) &&
        <><strong>{t.changes}</strong><Details zone={zone} data={review.plan.args} fields={fields} scope={copy.scope} locale={locale}/></>}
      {review.plan.affected && <strong>{copy.affected} · {review.plan.affected}</strong>}
      {conflicts && <div role="status">
        <strong>{conflicts.count ? copy.overlap + ' · ' + conflicts.count : copy.clear}</strong>
        <p>{copy.checked} · {conflicts.calendar_count}</p>
        {conflicts.partial && <strong>{copy.partial}</strong>}
      </div>}
      <p>{target.provider==='google' && !review.plan.args.attendees?.length &&
        !review.plan.before?.attendees?.length && !review.plan.before?.invitation
        ? t.guestFreeReview : t.warning}</p>
      <div className="calendar-actions"><Submit action="approve">{t.approve}</Submit><Submit action="reject">{t.reject}</Submit></div>
    </form>;
}
