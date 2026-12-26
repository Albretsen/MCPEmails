import assert from 'node:assert/strict';
import { createDecipheriv } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { alert, seal, testKey } from '../scripts/preview-push.mjs';

// One sealed subject with everything written out, for whoever makes or opens one: apps/web/src/lib/mobile/preview.ts,
// notify-extension/NotifyService.swift and SealedEmail.kt. The format is in docs/mobile/notifications.md.
const vector = {
  key: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8', // 00 to 1f
  nonce: '202122232425262728292a2b',
  review: {
    userId: '11111111-1111-4111-8111-111111111111', workspaceId: '22222222-2222-4222-8222-222222222222',
    id: '33333333-3333-4333-8333-333333333333', createdAt: '2026-12-26T09:00:00.000Z', revision: '2',
  },
  additional: '22222222-2222-4222-8222-222222222222.33333333-3333-4333-8333-333333333333.2',
  text: '{"s":"Invoice for October","t":"anna@example.com","n":2,"a":"Claude","at":"2026-12-28T08:00:00.000Z"}',
  sealed: 'ICEiIyQlJicoKSorqRjVUla6U2BsEyutpDiSlqJpo__z7wGLHtRAMD2oZCsU4ItlzkBNu3mNAvd2anClwAbO4LgGH03sA10nbvFmvK1CqCm6tYTiqVDLFYtvD0zkpR42j6-2JvV_8hAqLLDsMmR0dLW6Pc8VX3aPg_Z8ZUmxdhOf',
};

function open(sealed: string, additional: string) {
  const bytes = Buffer.from(sealed, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(vector.key, 'base64url'), bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(additional));
  decipher.setAuthTag(bytes.subarray(-16));
  return decipher.update(bytes.subarray(12, -16), undefined, 'utf8') + decipher.final('utf8');
}

test('a sealed subject is nonce, ciphertext and tag, bound to one version of one request', () => {
  assert.equal(seal(JSON.parse(vector.text), vector.review, vector.key, Buffer.from(vector.nonce, 'hex')), vector.sealed);
  assert.equal(open(vector.sealed, vector.additional), vector.text);
  assert.throws(() => open(vector.sealed, vector.additional.replace(/2$/, '3')));
  assert.equal(testKey, vector.key);
});

test('the iPhone’s own tests open the same one', () => {
  assert.ok(readFileSync('tests/NotifyServiceTests.swift', 'utf8').includes('"' + vector.sealed + '"'));
});

test('the push to try it with says nothing that can be read, and never seals twice the same way', () => {
  const [first, second] = [1, 2].map(() => alert(vector.review, JSON.parse(vector.text), { badge: 3 }));
  assert.notEqual(first.preview, second.preview);
  assert.equal(open(first.preview, vector.additional), vector.text);
  assert.deepEqual({ ...first, preview: '' }, { preview: '', review: vector.review, aps: {
    alert: { title: 'MCPEmails', 'loc-key': 'An approval is ready for review.' }, sound: 'default',
    category: 'MCP_APPROVAL_REVIEW_V1', 'mutable-content': 1, badge: 3 } });
});
