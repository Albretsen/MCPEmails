import { A, B, mcp } from './managed.mjs';
import assert from 'node:assert/strict';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function find(inbox, subject, from) {
  const result = await mcp('email_search', { inbox, subject, include_folders: ['INBOX'] });
  assert(!result.has_more);
  return result.messages.filter(
    (m) => m.subject.includes(subject) && m.from.email === from && m.to.some((t) => t.email === inbox),
  );
}
async function single(inbox, subject, from, seconds = 160) {
  const end = Date.now() + seconds * 1000;
  do {
    const messages = await find(inbox, subject, from);
    if (messages.length) {
      assert(messages.length === 1);
      return mcp('email_read', { inbox, message_id: messages[0].id, include_attachments: true });
    }
    await wait(8000);
  } while (Date.now() < end);
  throw Error('Delivery timeout ' + subject);
}
export async function proof(tag, scheduledAt, cancelledAt) {
  assert(/^UX-[a-f0-9]{8}$/.test(tag));
  const incoming = await single(B, tag + '-edit', A);
  assert(incoming.subject === tag + '-edit' && incoming.body_text.includes('Revised ' + tag));
  assert(
    incoming.from.email === A &&
      (!incoming.reply_to || incoming.reply_to.email === A || incoming.reply_to.length === 0),
  );
  assert(
    incoming.attachments.length === 1 &&
      Buffer.from(incoming.attachments[0].data, 'base64').toString() === tag,
  );
  console.log('PASS received edited body, recipient and bytes');
  const args = {
    inbox: B,
    message_id: incoming.id,
    body: 'Reply ' + tag,
    reply_all: false,
    include_signature: false,
    idempotency_key: tag + '-reply',
  };
  for (let i = 0; i < 2; i++) {
    const sent = await mcp('email_reply', args);
    assert(i === 0 ? !sent.idempotent_replay : sent.idempotent_replay === true);
  }
  const reply = await single(A, tag + '-edit', B);
  assert(
    reply.body_text.includes(args.body) &&
      incoming.rfc_message_id &&
      reply.in_reply_to === incoming.rfc_message_id,
  );
  console.log('PASS reply links to original');
  await single(B, tag + '-schedule', A, 240);
  console.log('PASS scheduled delivery');
  await wait(Math.max(9000, Date.parse(cancelledAt) + 10000 - Date.now()));
  const [scheduled] = await find(B, tag + '-schedule', A);
  assert(Date.parse(scheduled.date) >= Date.parse(scheduledAt) - 1000);
  for (const [inbox, from, suffix, total] of [
    [A, B, 'edit', 1],
    [B, A, 'edit', 1],
    [B, A, 'schedule', 1],
    [B, A, 'cancel', 0],
    [A, A, 'edit', 0],
    [B, A, 'reject', 0],
    [B, A, 'conflict', 0],
  ]) {
    assert((await find(inbox, tag + '-' + suffix, from)).length === total);
  }
  console.log('PASS counts');
}
export async function retryProof(tag) {
  assert(/^UX-[a-f0-9]{8}$/.test(tag));
  const message = await single(B, tag + '-retry', A);
  assert(message.body_text.includes('Staging delivery rehearsal ' + tag + '-retry'));
  await wait(9000);
  assert((await find(B, tag + '-retry', A)).length === 1);
  assert((await find(B, tag + '-uncertain', A)).length === 0);
  console.log('PASS one retry received, uncertain absent');
}

export async function tidy(tag) {
  assert(/^UX-[a-f0-9]{8}$/.test(tag) && !process.env.DELIVERY_TIER);
  for (const inbox of [A, B]) {
    const eligible = async () => {
      const list = await mcp('email_search', { inbox, subject: tag, include_folders: ['INBOX', 'Sent'] });
      assert(!list.has_more);
      return list.messages.filter((m) => {
        const from = m.folder === 'INBOX' ? (inbox === A ? B : A) : inbox;
        const to = from === A ? B : A;
        return (
          ['INBOX', 'Sent'].includes(m.folder) &&
          m.from.email === from &&
          m.to.length === 1 &&
          m.to[0].email === to &&
          (from === A
            ? ['-edit', '-schedule', '-retry'].some((s) => m.subject === tag + s)
            : m.subject === 'Re: ' + tag + '-edit')
        );
      });
    };
    for (const m of await eligible()) {
      await mcp('email_delete', { inbox, action: 'delete', message_id: m.id, permanent: false });
    }
    assert((await eligible()).length === 0);
  }
  console.log('PASS moved matching Inbox and Sent copies to Trash');
}
