import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import {
  DEFAULT_STAGING_ENV,
  readEnvFile,
  STAGING_SUPABASE_REF,
  DEFAULT_PERSONA_PATTERN,
} from '../../../../scripts/staging-lib.mjs';
import { encryptToken } from '../../../web/src/lib/crypto.ts';
const env = readEnvFile(DEFAULT_STAGING_ENV);
assert(env.SUPABASE_PROJECT_REF === STAGING_SUPABASE_REF);
process.env.ENCRYPTION_KEY = env.ENCRYPTION_KEY;
const url = new URL(env.STAGING_DB_URL);
assert(url.username === 'postgres.' + STAGING_SUPABASE_REF && url.hostname.endsWith('.pooler.supabase.com'));
const sql = (q) =>
  execFileSync('psql', ['-XAtq', '-v', 'ON_ERROR_STOP=1'], {
    input: q,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      PGHOST: url.hostname,
      PGUSER: url.username,
      PGDATABASE: 'postgres',
      PGPASSWORD: decodeURIComponent(url.password),
      PGPORT: url.port || '5432',
      PGSSLMODE: 'require',
      PGCONNECT_TIMEOUT: '10',
    },
    stdio: ['pipe', 'pipe', 'ignore'],
  }).trim();
const [op, subject, mode] = process.argv.slice(2);
const uuid = /^[a-f0-9-]{36}$/;
const { QA_USER_ID: user, QA_INBOX_ID: box } = process.env;
assert(uuid.test(user) && uuid.test(box));
const scope = "requested_by='" + user + "' and inbox_id='" + box + "' and dispatch_scheduled_send_id is null";
function preflight() {
  const target = sql(
    "select d.workspace,k.id from mobile_push_private.device d join api_keys k on k.workspace_id=d.workspace and k.created_by=d.owner_id and k.deleted_at is null join inboxes i on i.workspace_id=d.workspace where d.platform='ios' and d.owner_id='" +
      user +
      "' and i.status='active' and i.id='" +
      box +
      "' and i.send_review_mode='dashboard' and (select count(*) from inboxes where workspace_id=d.workspace and status='active')=1 and not exists(select from send_approvals where workspace_id=d.workspace and status='pending')",
  );
  const values = target.split('|');
  assert(
    values.length === 2 && values.every((v) => uuid.test(v)),
    'Check staging registration, mailbox, key and empty queue',
  );
  const state = sql(
    "select enabled,payload_mode,quiet_start,quiet_end from push_preferences where user_id='" +
      user +
      "' and inbox_id='" +
      box +
      "'",
  );
  assert(!state || state === 't|rich||', 'Restore enabled, rich and no quiet hours');
  return values;
}
if (op === 'preflight') preflight();
else if (op === 'seed') {
  assert(/^UX-[0-9A-F-]{36}$/.test(subject));
  const [ws, key] = preflight(),
    id = randomUUID();
  const details = { to: [DEFAULT_PERSONA_PATTERN.replace('a+<tier>@', 'b@')], cc: [], subject };
  const enc = (o) => JSON.stringify({ v: 1, data: encryptToken(JSON.stringify(o)) }).replaceAll("'", "''");
  const payload = enc({ ...details, body: 'Staging review only', inbox_id: box, include_signature: false });
  const summary = enc({ ...details, bcc_count: 0, attachment_count: 0 });
  writeFileSync('pending', id, { mode: 0o600, flag: 'wx' });
  assert(
    sql(
      "insert into send_approvals(id,workspace_id,inbox_id,requested_by,api_key_id,operation,payload_encrypted,payload,summary,send_at,expires_at) values ('" +
        id +
        "','" +
        ws +
        "','" +
        box +
        "','" +
        user +
        "','" +
        key +
        "','email_send',true,'" +
        payload +
        "','" +
        summary +
        "'," +
        (mode === 'schedule' ? "now()+interval '2 days'" : 'null') +
        ",now()+interval '25 minutes') returning status",
    ) === 'pending',
  );
} else {
  const id = readFileSync('pending', 'utf8');
  assert(uuid.test(id));
  const where = scope + " and id='" + id + "'";
  if (op === 'peer') assert(!sql("select id from send_approvals where id='" + id + "'"));
  else if (op !== 'cleanup')
    assert(
      sql('select status from send_approvals where ' + where) ===
        (op === 'foreground' ? 'rejected' : 'pending'),
    );
  sql('delete from send_approvals where ' + where + " and status='pending' and revision=1");
  assert(!sql("select id from send_approvals where id='" + id + "' and status<>'rejected'"));
  if (op !== 'withdraw') unlinkSync('pending');
  if (op !== 'cleanup') preflight();
}
