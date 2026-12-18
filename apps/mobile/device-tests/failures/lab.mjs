// Run instead of the staging helper, on an isolated development simulator only.
// Synthetic state only. No hosted requests, credentials or mail delivery.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
const path = process.argv[2];
if (!path) throw Error('Supply the path to a local scenario file.');
const id = n => 'cccccccc-bbbb-4ddd-8111-' + String(n).padStart(12, '0');
const grants = new Set();
let state, mode, start;
function reset() {
  start = new Date().toISOString();
  const mailbox = (n, status) => ({ id: id(n), email: 'lab' + n + '@fixture.invalid', provider: 'imap', status,
    policy: 'dashboard', canEdit: true,
    notifications: { enabled: true, payloadMode: 'private', quietStart: null, quietEnd: null, quietTimezone: null } });
  const recipients = ['review@fixture.invalid'];
  const request = (n, box, kind, subject) => ({ id: id(n), mailboxId: id(box), kind, subject, createdAt: start, revision: 0, recipients: kind === "disconnected" ? [] : recipients });
  const review = request(3, 1, 'approval', 'Inspect contract');
  review.draft = { to: recipients, cc: [], bcc: [], body: 'Please review this mock document.', subject: review.subject, sendAt: null, editable: true };
  const failed = request(4, 2, 'failed', 'Delivery failed');
  const send = (item, status) => ({ ...item, kind: 'send', status, version: 'first', updatedAt: start,
    body: 'Local delivery test only', sendAt: new Date(Date.now() + (status === "failed" ? -60000 : 86400000)).toISOString(), canManage: true });
  state = { user: { id: id(9), email: 'mobile@fixture.invalid' }, workspaceId: id(8),
    mailboxes: [mailbox(1, 'active'), mailbox(2, 'disconnected')],
    attention: [review, failed, request(2, 2, 'disconnected', 'Reconnect lab mailbox')],
    activity: [{ ...send(failed, 'failed'), canRetry: false, reason: 'Mailbox disconnected' },
      send(request(5, 1, 'send', 'Tomorrow reminder'), 'scheduled')],
    noDelivery: true, canWrite: true, chatEnabled: true, recipientDomain: 'fixture.invalid' };
}
reset();
function scenario() {
  const next = readFileSync(path, 'utf8').trim();
  if (next === mode) return;
  mode = next;
  console.log('Mode', mode);
  if (mode === 'expire') grants.clear();
  if (mode === 'reset') reset();
  if (mode === 'peer') state.attention = state.attention.filter(x => x.kind !== 'approval');
  if (mode === 'readonly') state.canWrite = false;
  if (mode === 'stale') {
    const row = state.attention.find(r => r.kind === 'approval');
    if (row) { row.revision++; row.draft.body = 'Changed by another device'; }
  }
  if (mode === 'sending') state.activity[1].status = 'sending';
  if (mode === 'empty') { state.attention = []; state.activity = []; state.mailboxes = []; }
}
function patch(url, command) {
  const box = state.mailboxes.find(row => row.id === command.mailboxId);
  if (!box || !state.canWrite) return false;
  if (url === '/settings/notifications') box.notifications = command.preferences;
  else if (url === '/settings/policy') box.policy = command.policy;
  else if (url === '/settings/approval') {
    const row = state.attention.find(x => x.kind === 'approval' && x.id === command.id && x.revision === command.revision);
    if (!row) return false;
    if (command.action === 'edit') {
      row.revision++; row.draft = command.draft;
      row.subject = row.draft.subject; row.recipients = row.draft.to;
    } else state.attention = state.attention.filter(x => x !== row);
  } else if (url === '/settings' && command.action === 'reconnect') {
    box.status = 'active';
    state.activity[0].canRetry = true;
    state.attention = state.attention.filter(row => row.id !== box.id);
  } else if (url === '/settings') {
    const row = state.activity.find(x => x.id === command.id && x.version === command.version);
    if (!row || row.status === 'sending' || box.status !== 'active') return false;
    row.version += 'x';
    row.status = command.action === 'cancel' ? 'cancelled' : 'scheduled';
    if (command.action === 'retry') {
      delete row.reason;
      delete row.canRetry;
      row.sendAt = new Date(Date.now() + 60000).toISOString();
    }
    if (command.sendAt) row.sendAt = command.sendAt;
    state.attention = state.attention.filter(x => x.id !== row.id);
  } else return false;
  return true;
}
createServer(async (req, res) => {
  const reply = (code, data = {}) => {
    res.writeHead(code, { 'Content-Type': 'application/json', 'X-MCPEmails-Fixture': 'v1', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  };
  try {
    if (req.headers.origin || req.headers['x-mcpemails-fixture'] !== 'v1') return reply(403);
    scenario();
    const { method, url } = req;
    if (mode === 'offline') return reply(503);
    if (method === 'POST' && url === '/session') {
      const capability = randomBytes(32).toString('base64url');
      grants.add('Bearer ' + capability);
      console.log('Opened synthetic session');
      return reply(200, { capability, userId: id(9), expiresAt: Date.now() + 3600000 });
    }
    if (!grants.has(req.headers.authorization)) return reply(401);
    if (method === 'DELETE' && url === '/session') { grants.delete(req.headers.authorization); return reply(200); }
    if (!url.startsWith('/settings')) return reply(404);
    if (method === 'PATCH') {
      let body = '';
      for await (const chunk of req) { body += chunk; if (body.length > 65536) return reply(413); }
      const cmd = JSON.parse(body);
      console.log('PATCH', url, cmd.action ?? "save", mode);
      if (mode === 'fail') return reply(503);
      if (mode === 'conflict') return reply(409);
      if (mode === 'slow') await new Promise(r => setTimeout(r, 8000));
      if (!patch(url, cmd)) return reply(409);
      console.log('Applied', url, cmd.action ?? "save");
      if (mode === 'lost') return reply(503);
    }
    return reply(200, mode === 'invalid' ? { invalid: true } : state);
  } catch { return reply(400); }
}).listen(55473, '127.0.0.1');
