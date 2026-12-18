#!/usr/bin/env node
// Node 24. No account creation, provider credentials, mail APIs or dispatch.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { encryptToken, decryptToken } from '../../apps/web/src/lib/crypto.ts';

const hash = x => createHash('sha256').update(x).digest('hex');
const seal = value => {
  const text = JSON.stringify(value);
  const data = encryptToken(text);
  if (decryptToken(data) !== text) throw Error('Encryption failed');
  return { v: 1, data };
};
const drafts = [
  ['Meeting follow-up', 'maya', 'Hi Maya, thank you for meeting today. Can you confirm the workshop date?'],
  ['Workshop agenda', 'noah', 'Hi Noah, I attached the agenda. Is there anything you would like to add?'],
  ['Earlier venue proposal', 'lina', 'Hi Lina, could we reserve the studio for our workshop?'],
];

export function buildPlan(env) {
  if (!/^[a-f0-9]{64}$/i.test(process.env.ENCRYPTION_KEY ?? '')) throw Error('Missing key');
  const seen = new Set();
  function unique(value, pattern) {
    if (!value || !pattern.test(value) || seen.has(value)) throw Error('Invalid reviewer pairing');
    seen.add(value);
    return value;
  }
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
  return ['apple', 'google'].map(store => {
    const get = key => env[store.toUpperCase() + '_REVIEW_' + key]?.trim().toLowerCase();
    const user = unique(get('USER'), uuid);
    const workspace = unique(get('WORKSPACE'), uuid);
    const email = hash(unique(get('EMAIL'), new RegExp('^review-' + store + '-[0-9a-f]{16}@example[.]com$')));
    // Stable UUID for ciphertext binding and repeat runs. Never adopt an existing unrelated inbox.
    const hex = hash('store-review-v1/' + store + '/' + workspace);
    const inbox = [hex.slice(0, 8), hex.slice(8, 12), '8' + hex.slice(13, 16),
      'a' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
    const rows = drafts.map(([subject, name, body], i) => {
      const to = [name + '@example.invalid'];
      const attachments = i === 1 ? [{ filename: 'Agenda.txt', mime_type: 'text/plain',
        data: Buffer.from('Workshop agenda\n10:00 Introductions\n10:15 Design review\n10:45 Next steps\n').toString('base64') }] : [];
      return {
        slot: i, tag: hash('store-review-v1/' + inbox + '/' + i),
        payload: seal({ inbox_id: inbox, subject, body, to, cc: [], bcc: [], attachments }),
        summary: seal({ subject, to, cc: [], bcc_count: 0, attachment_count: attachments.length }),
      };
    });
    // A random SHA-256-shaped value with no bearer preimage ever generated.
    // Only the internal dispatcher resolves this row by ID.
    const keyHash = randomBytes(32).toString('hex');
    const keyId = hash('store-review-dispatch-v1/' + inbox).slice(0, 32);
    return { user, workspace, email, inbox, store, rows, keyHash, keyId };
  });
}

export function statement(plan, apply) {
  // Only base64, no interpolated SQL literals from operator input. The management
  // API receives ciphertext, UUIDs and hashes, never the key or login address.
  const data = Buffer.from(JSON.stringify(plan)).toString('base64');
  return readFileSync(new URL('./seed.sql', import.meta.url), 'utf8')
    .replace('__PLAN__', data).replace('__APPLY__', apply === true ? 'true' : 'false');
}

async function main() {
  const [mode, ...extra] = process.argv.slice(2);
  if (extra.length || !['--dry-run', '--check', '--apply'].includes(mode)) {
    throw Error('Usage');
  }
  if (mode === '--dry-run') {
    process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
    const env = {};
    for (const store of ['APPLE', 'GOOGLE']) {
      env[store + '_REVIEW_USER'] = randomUUID();
      env[store + '_REVIEW_WORKSPACE'] = randomUUID();
      env[store + '_REVIEW_EMAIL'] = 'review-' + store + '-0123456789abcdef@example.com';
    }
    statement(buildPlan(env), false);
    console.log('Offline plan only. Two isolated inboxes, four pending drafts, two rejected examples, two attachments.');
    return;
  }
  const ref = process.env.SUPABASE_PROJECT_REF;
  if (!/^[a-z]{20}$/.test(ref ?? '')) throw Error('Missing project');
  const query = statement(buildPlan(process.env), mode === '--apply');
  const dir = mkdtempSync(join(tmpdir(), 'store-review-'));
  try {
    const file = join(dir, 'seed.sql');
    writeFileSync(file, query, { flag: 'wx', mode: 0o600 });
    const { PATH, HOME, USER, TMPDIR, SUPABASE_ACCESS_TOKEN } = process.env;
    const result = spawnSync('supabase', ['db', 'query', '--project-ref', ref, '--file', file], {
      env: { PATH, HOME, USER, TMPDIR, SUPABASE_ACCESS_TOKEN }, encoding: 'utf8', timeout: 45000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (result.status !== 0) {
      const reason = result.stderr?.match(/REVIEW_GUARD_[A-Z_]+/)?.[0];
      console.error(reason ?? 'Database command failed. Check auth, schema and project. Verify state before retrying.');
      process.exitCode = 1;
      return;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log(mode === '--apply' ? 'Seed transaction committed.' : 'Validation passed. Rolled back both workspaces.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error('Reviewer seed failed. Check inputs and connection. Verify state before retrying an interrupted apply.');
    process.exitCode = 1;
  });
}
