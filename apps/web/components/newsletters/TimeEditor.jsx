'use client';

import { useState } from 'react';
import { earliestSendTime, fromWallClock, zonedIso } from '../../../../supabase/functions/mcp-server/newsletters/schedule-time.ts';
import { fill } from './copy.mjs';
import { when, zoneName } from './format.mjs';
import { Button } from './parts';

const QUARTERS = Array.from({ length: 96 }, (_, i) =>
  `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`);

/** Where the picker starts when no time was chosen: the first possible quarter hour may be in the middle of the night. */
function tomorrowAtNine(now, zone) {
  return fromWallClock(zonedIso(new Date(now + 24 * 3_600_000), zone).slice(0, 10), '09:00', zone);
}

/**
 * A date and a list of quarter hours, both read in the newsletter's own time
 * zone. Nothing is rounded: an hour the clocks skip, or a time that is too
 * soon, is refused with words.
 */
export function TimeEditor({ value, zone, now, platform, t, onPick, onClose }) {
  const earliest = earliestSendTime(new Date(now));
  const start = zonedIso(value ? new Date(value) : tomorrowAtNine(now, zone) ?? earliest, zone);
  const [date, setDate] = useState(start.slice(0, 10));
  const [time, setTime] = useState(start.slice(11, 16));
  const [error, setError] = useState(null);
  const at = (d) => when(d, zone, t.dateLocale, t.zoneTime);

  const use = () => {
    if (!date || !time) return setError(t.time.missing);
    const picked = fromWallClock(date, time, zone);
    if (!picked) return setError(t.time.doesNotExist);
    const limit = earliestSendTime(new Date());
    if (picked < limit) return setError(fill(t.time.tooSoon, { when: at(limit) }));
    setError(null);
    return onPick(zonedIso(picked, zone));
  };

  return (
    <div className="nlp-time" role="group" aria-label={t.time.change}>
      <div className="nlp-time-fields">
        <label className="nlp-field">
          <span>{t.time.date}</span>
          <input className="input" type="date" autoFocus value={date} min={zonedIso(earliest, zone).slice(0, 10)} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="nlp-field">
          <span>{t.time.clock}</span>
          <select className="input" value={time} onChange={(e) => setTime(e.target.value)}>
            {QUARTERS.map((q) => <option key={q} value={q}>{q}</option>)}
          </select>
        </label>
      </div>
      <p className="nlp-note">
        {fill(t.time.zoneNote, { zone: zoneName(zone, t.zoneTime), iana: zone })}{' '}
        {fill(t.time.earliest, { when: at(earliest), platform })}
      </p>
      {error ? <p className="nlp-error" role="alert">{error}</p> : null}
      <div className="nlp-row">
        <Button variant="primary" onClick={use}>{t.time.use}</Button>
        <Button onClick={onClose}>{t.time.keep}</Button>
      </div>
    </div>
  );
}
