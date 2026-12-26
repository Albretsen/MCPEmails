// Prints a push with a sealed subject, as the server makes them, to try the notification on an iPhone simulator.
// How, and what the app has to know first: docs/mobile/notifications.md, "Trying it".
//   node scripts/preview-push.mjs --subject 'Invoice for October' --to anna@example.com --others 2 --assistant Claude > push.json
//   node scripts/preview-push.mjs --count 1 > push.json       only the count, without an alert
//   xcrun simctl push booted com.mcpemails.staging push.json
import { createCipheriv, randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

// Bytes 0 to 31. For tests only: a phone makes its own.
export const testKey = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8';

/** nonce || ciphertext || tag, bound to this version of this request. */
export function seal(email, { workspaceId, id, revision }, key = testKey, nonce = randomBytes(12)) {
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), nonce);
  cipher.setAAD(Buffer.from([workspaceId, id, revision].join('.')));
  return Buffer.concat([nonce, cipher.update(JSON.stringify(email), 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64url');
}

export function alert(review, email, { key, badge } = {}) {
  return {
    aps: { alert: { title: 'MCPEmails', 'loc-key': 'An approval is ready for review.' }, sound: 'default',
      category: 'MCP_APPROVAL_REVIEW_V1', 'mutable-content': 1, ...(badge === undefined ? {} : { badge }) },
    review, preview: seal(email, review, key),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const text = { type: 'string' };
  const { values } = parseArgs({ options: { key: text, review: text, subject: text, to: text, others: text, assistant: text, at: text, badge: text, count: text } });
  const number = value => value === undefined ? undefined : Number(value);
  // The five fields of a request that waits. This one doesn't exist: the notification shows, and there is nothing to open.
  const review = values.review ? JSON.parse(values.review) : {
    userId: '11111111-1111-4111-8111-111111111111', workspaceId: '22222222-2222-4222-8222-222222222222',
    id: '33333333-3333-4333-8333-333333333333', createdAt: '2026-12-26T09:00:00.000Z', revision: '2',
  };
  const email = { s: values.subject ?? 'Invoice for October', t: values.to ?? 'anna@example.com', n: number(values.others) ?? 0,
    a: values.assistant, at: values.at };
  console.log(JSON.stringify(values.count === undefined ? alert(review, email, { key: values.key, badge: number(values.badge) })
    : { aps: { badge: number(values.count), 'content-available': 1 } }, null, 2));
}
