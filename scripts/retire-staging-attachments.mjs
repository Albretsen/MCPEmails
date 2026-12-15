// One-shot hosted staging retirement. Keep writes disabled throughout: Storage
// removes by name, not by generation. No filesystem manifest or raw CLI output.
// Dry run: node scripts/retire-staging-attachments.mjs
// After independent approval only: append --apply <reviewed SHA-256>.
// Stop on any drift or partial result. Never auto-retry an interrupted delete.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import {
  DEFAULT_STAGING_ENV, readEnvFile, seedAllowlist, STAGING_APP_ORIGIN, STAGING_SUPABASE_REF,
} from './staging-lib.mjs';

const host = 'https://' + STAGING_SUPABASE_REF + '.supabase.co';
const downloads = 'attachment-downloads';
const uploads = 'attachment-uploads';
const reviewed = 'd4c62f76da58d2ba0cd732b137e96bdc288fabac4c016f011be043e83385ec18';
const pathPattern = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const sha = value => createHash('sha256').update(value).digest('hex');
function check(condition) {
  if (!condition) throw new Error('Staging retention guard failed');
}

// Limit the projection to metadata. Ineligible objects cause a hard stop,
// including additional objects, signature assets and unconfirmed ownership.
const query = `
select public._app_base_url() = '${STAGING_APP_ORIGIN}'
  and public._functions_base_url() = '${host}/functions/v1'
  and (select count(*) from storage.buckets where id in
       ('attachment-downloads','attachment-uploads','signature-assets') and public is false) = 3
  and not exists (select from public.attachment_uploads)
  and not exists (select from pg_policies where schemaname = 'storage' and tablename = 'objects'
                  and cmd in ('ALL','UPDATE','INSERT'))
  and not exists (select from cron.job where jobname = 'dispatch-inbox-watch' and active)
  as safe,
  coalesce(json_agg(json_build_object(
    'bucket', o.bucket_id, 'id', o.id, 'path', o.name, 'version', o.version,
    'created', extract(epoch from o.created_at)::text,
    'updated', extract(epoch from o.updated_at)::text,
    'owner', w.owner_id, 'email', lower(u.email),
    'eligible', o.owner_id is null and o.owner is null
      and w.deleted_at is null and u.deleted_at is null
      and greatest(o.created_at,o.updated_at,o.last_accessed_at) < now() - interval '48 hours'
    ) order by o.id), '[]'::json) as objects
from storage.objects o
left join public.workspaces w on w.id::text = split_part(o.name,'/',1)
left join auth.users u on w.owner_id = u.id
where o.bucket_id in ('attachment-downloads','attachment-uploads','signature-assets')`;

function snapshot() {
  const raw = execFileSync('supabase', ['db','query','--linked','--project-ref',
    STAGING_SUPABASE_REF,'--output','json',query],
  { stdio: ['ignore','pipe','ignore'], timeout: 30000, encoding: 'utf8' });
  const { rows } = JSON.parse(raw);
  check(rows.length === 1);
  return rows[0];
}

export function manifest({ safe, objects }) {
  check(safe === true && Array.isArray(objects));
  const allow = seedAllowlist();
  const lines = objects.map(({ bucket, id, path, version, created, updated, owner, email, eligible }) => {
    check(eligible === true && [downloads, uploads].includes(bucket) && pathPattern.test(path)
      && id && version && created && updated && owner && allow.includes(email));
    return [bucket,id,path,version,created,updated,owner,email].join(':');
  });
  check(new Set(objects.map(o => o.id)).size === objects.length);
  check(new Set(objects.map(o => o.path)).size === objects.length);
  return sha(lines.join(','));
}

async function remove(bucket, paths) {
  const { SUPABASE_PROJECT_REF: ref, SUPABASE_SERVICE_ROLE_KEY: key } = readEnvFile(DEFAULT_STAGING_ENV);
  const claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url'));
  check(ref === STAGING_SUPABASE_REF && claims.ref === ref && claims.role === 'service_role');
  const response = await fetch(host + '/storage/v1/object/' + bucket, {
    method: 'DELETE', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: paths }),
  });
  check(response.ok);
  return response.json();
}

export async function retire(args, read, erase, approval) {
  check(args.length === 0 || (args.length === 2 && args[0] === '--apply' && args[1] === approval));
  const initial = read();
  const digest = manifest(initial);
  const batches = [downloads, uploads].map(bucket => initial.objects.filter(o => o.bucket === bucket));
  check(digest === approval && batches[0].length === 26 && batches[1].length === 3);
  if (!args.length) return { dryRun: true, downloads: 26, uploads: 3, digest };

  let remaining = initial.objects;
  for (const batch of batches) {
    check(manifest(read()) === manifest({ safe: true, objects: remaining }));
    const removed = await erase(batch[0].bucket, batch.map(o => o.path));
    check(Array.isArray(removed) && removed.length === batch.length &&
      batch.every(o => removed.some(r => r.name === o.path && r.id === o.id)));
    remaining = remaining.filter(o => o.bucket !== batch[0].bucket);
  }
  check(manifest(read()) === sha(''));
  return { removed: 29, remaining: 0, digest };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  retire(process.argv.slice(2), snapshot, remove, reviewed).then(console.log).catch(() => {
    console.error('Stopped. Recheck staging storage counts before any further action.');
    process.exitCode = 1;
  });
}
