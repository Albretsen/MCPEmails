import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewCopy, formatReviewTime} from './review-copy.mjs';
test('calendar reviews preserve exclusive all-day dates and show local time on DST boundaries', () => {
  assert.equal(formatReviewTime('2027-03-28','America/Los_Angeles','en'),'2027-03-28');
  assert.match(formatReviewTime('2027-03-28T09:00:00Z','Europe/Oslo','en'), /11:00:00/);
});
test('every review locale labels conflict coverage, affected count, rule and exceptions', () => {
  for(const k of ['en','nb','es','de','fr','zh']){
    const c=reviewCopy[k];
    assert.ok(c.affected && c.partial && c.checked && c.clear && c.overlap);
    for(const name of ['all_day','weekdays','until','future','exclude_dates','exclude_norwegian_holidays'])assert.ok(c.fields[name]);
  }
});

import {changeScope} from '../../../../../supabase/functions/mcp-server/calendar/change-scope.ts';
test('review distinguishes Google and Graph instances, masters and CalDAV suffixes',()=>{
  assert.equal(changeScope({}), 'event');
  assert.equal(changeScope({frequency:'daily'}), 'series');
  for(const recurrence of [{series_id:'master',type:'exception'},{series_id:'google'}])
    assert.equal(changeScope({}, {recurrence}), 'occurrence');
  for(const recurrence of [{pattern:{type:'weekly'}},['RRULE:FREQ=DAILY'],true])
    assert.equal(changeScope({}, {recurrence}), 'series');
  assert.equal(changeScope({occurrence_id:'date'}),'occurrence');
  assert.equal(changeScope({occurrence_id:'date',future:true}),'following');
  for(const c of Object.values(reviewCopy))assert.equal(new Set(Object.values(c.scope)).size,4);
});
