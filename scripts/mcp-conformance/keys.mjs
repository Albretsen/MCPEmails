#!/usr/bin/env node
/**
 * Temporary STAGING API keys for the conformance suite.
 *
 *   node scripts/mcp-conformance/keys.mjs create --out <file outside the repo>
 *   node scripts/mcp-conformance/keys.mjs revoke --file <that file>
 *   node scripts/mcp-conformance/keys.mjs revoke --all
 *   node scripts/mcp-conformance/keys.mjs list
 *
 * Creates two keys on the staging "pro" persona: one with every scope (so
 * tools/list shows the whole surface) and one with read:email only (for the
 * insufficient_scope check). Both are limited to the two Migadu test inboxes
 * (staging-a@ and staging-b@) and expire after 24 hours. Raw keys go only into
 * the --out file (chmod 600), never to stdout.
 *
 * Reads ~/.config/mcpemails-staging/staging.env (override with --env-file) and
 * refuses any Supabase project but staging.
 */

import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  API_KEY_SCOPES,
  DEFAULT_STAGING_ENV,
  SEED_TEST_MAILBOXES,
  assertStagingSupabase,
  readEnvFile,
  seedEmail,
} from '../staging-lib.mjs';

const KEY_PREFIX_NAME = 'mcp-conformance-tmp';
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export function stagingRest(envFile = DEFAULT_STAGING_ENV) {
  const env = readEnvFile(envFile);
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  assertStagingSupabase(url);
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) throw new Error('SUPABASE_SERVICE_ROLE_KEY is not set in the staging env file.');
  return async function rest(path, init = {}) {
    const response = await fetch(`${url}/${path.startsWith('auth/') ? '' : 'rest/v1/'}${path}`, {
      ...init,
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${path.split('?')[0]} -> ${response.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  };
}

async function personaWorkspace(rest) {
  const email = seedEmail('pro');
  let user = null;
  for (let page = 1; !user; page++) {
    const body = await rest(`auth/v1/admin/users?page=${page}&per_page=1000`);
    user = (body.users ?? []).find((u) => u.email?.toLowerCase() === email) ?? null;
    if ((body.users ?? []).length < 1000) break;
  }
  if (!user) throw new Error('The staging pro persona is missing: run node scripts/seed-staging.mjs (dry run, then --apply).');
  const [workspace] = await rest(`workspaces?owner_id=eq.${user.id}&deleted_at=is.null&select=id&order=created_at.asc&limit=1`);
  if (!workspace) throw new Error('The staging pro persona has no workspace.');
  const inboxes = await rest(
    `inboxes?workspace_id=eq.${workspace.id}&deleted_at=is.null&provider=eq.imap&status=eq.active&select=id,email_address`,
  );
  const testInboxes = inboxes.filter((i) => SEED_TEST_MAILBOXES.includes(i.email_address?.toLowerCase()));
  if (!testInboxes.length) throw new Error('The staging test inboxes are not connected: see scripts/seed-staging.mjs.');
  return { userId: user.id, workspaceId: workspace.id, inboxIds: testInboxes.map((i) => i.id) };
}

export async function createKeys({ envFile } = {}) {
  const rest = stagingRest(envFile);
  const { userId, workspaceId, inboxIds } = await personaWorkspace(rest);
  const stamp = `${Date.now()}-${randomBytes(3).toString('hex')}`;

  const mint = async (label, scopes) => {
    const suffix = randomBytes(32).toString('hex');
    const raw = `mcpe_${suffix}`;
    const [row] = await rest('api_keys?select=id', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        workspace_id: workspaceId,
        created_by: userId,
        name: `${KEY_PREFIX_NAME} ${label} ${stamp}`,
        key_prefix: suffix.slice(0, 8),
        key_hash: createHash('sha256').update(raw, 'utf8').digest('hex'),
        scopes,
        inbox_ids: inboxIds,
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    });
    return { raw, id: row.id };
  };

  const full = await mint('full', [...API_KEY_SCOPES]);
  const narrow = await mint('read-only', ['read:email']);
  return { key: full.raw, keyId: full.id, narrowKey: narrow.raw, narrowKeyId: narrow.id };
}

export async function revokeKeys(ids, { envFile } = {}) {
  const rest = stagingRest(envFile);
  const filter = ids ? `id=in.(${ids.join(',')})` : `name=like.${KEY_PREFIX_NAME}*`;
  const rows = await rest(`api_keys?${filter}&deleted_at=is.null&select=id`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ deleted_at: new Date().toISOString() }),
  });
  return rows.length;
}

async function main() {
  const [command, ...argv] = process.argv.slice(2);
  const option = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
  const envFile = option('--env-file');

  if (command === 'create') {
    const out = option('--out');
    if (!out) throw new Error('create needs --out <file>.');
    const path = resolve(out);
    if (path === REPO_ROOT || path.startsWith(REPO_ROOT + sep)) {
      throw new Error('Refusing to write keys inside the repository.');
    }
    const keys = await createKeys({ envFile });
    writeFileSync(path, `${JSON.stringify(keys)}\n`, { mode: 0o600, flag: 'wx' });
    console.log(`Created two staging keys (expire in 24 h), written to ${path}`);
  } else if (command === 'revoke') {
    const file = option('--file');
    if (!file && !argv.includes('--all')) throw new Error('revoke needs --file <file> or --all.');
    let ids = null;
    if (file) {
      const keys = JSON.parse(readFileSync(file, 'utf8'));
      ids = [keys.keyId, keys.narrowKeyId];
    }
    console.log(`Revoked ${await revokeKeys(ids, { envFile })} key(s).`);
    if (file) rmSync(file);
  } else if (command === 'list') {
    const rows = await stagingRest(envFile)(
      `api_keys?name=like.${KEY_PREFIX_NAME}*&deleted_at=is.null&select=id,name,expires_at`,
    );
    for (const row of rows) console.log(`${row.id}  ${row.name}  expires ${row.expires_at}`);
    console.log(`${rows.length} live temporary key(s).`);
  } else {
    console.log('Usage: keys.mjs create --out <file> | revoke --file <file> | revoke --all | list');
    process.exitCode = 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
