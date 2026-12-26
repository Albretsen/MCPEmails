/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validateDraft } from '../src/approval/fixture.ts';
import { practiceCard, practiceDraft, practiceReceipt } from '../src/onboarding/practice.ts';
import { undo } from '../src/ui/undo.ts';

const settled = () => new Promise(done => setImmediate(done));

test('an answer to the practice request gets the card of a real decision, and Undo opens the request again', async () => {
  for (const [decision, message] of [['approved', 'Approved'], ['rejected', 'Rejected']] as const) {
    let again = 0;
    practiceCard.show(decision, () => { again++; });
    const card = undo.get();
    assert.deepEqual([card?.title, card?.message, card?.phase], ['Friday’s design review', message, 'open']);
    assert.ok(undo.undo(card!.id));
    await settled();
    assert.equal(again, 1);
    assert.equal(undo.get(), undefined);
  }
});

test('the practice card leaves with its page and never says that something was sent', async () => {
  practiceCard.show('approved', () => assert.fail('nobody tapped Undo'));
  practiceCard.leave();
  await settled();
  assert.equal(undo.get(), undefined);
  assert.equal(undo.busy(), false);
  // Leaving twice, or a page without a card, does no harm to another card.
  const other = undo.offer({ message: 'Discarded', commit: async () => {}, undo: () => {} });
  practiceCard.leave();
  assert.equal(undo.get()?.id, other);
  undo.dismiss(other);
});

test('both answers say that it was practice, and the draft is one that could be sent', () => {
  for (const decision of ['approved', 'rejected'] as const) assert.match(practiceReceipt(decision), /practice, so no email was sent/);
  assert.equal(validateDraft(practiceDraft), null);
  assert.match(practiceDraft.mailbox + ' ' + practiceDraft.recipient, /^\S+@example\.com \S+@example\.com$/);
});

test('nothing in the practice can reach the server, the list of requests, the rating or the vibration of a real decision', () => {
  for (const file of ['practice.ts', 'PracticeReview.tsx']) {
    const source = readFileSync(new URL('../src/onboarding/' + file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /auth\/|useSettings|transport|rating|haptic|success|recordStep/, file);
  }
});
