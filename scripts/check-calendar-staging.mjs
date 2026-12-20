// Staging operator check. Never select provider credentials or event content.
import { DEFAULT_STAGING_ENV, STAGING_SUPABASE_REF, readEnvFile } from './staging-lib.mjs';
import { pathToFileURL } from 'node:url';

const app = 'https://staging.mcpemails.com';
const db = 'https://' + STAGING_SUPABASE_REF + '.supabase.co';
const names = ['calendar_list','calendar_events','calendar_availability','calendar_find_times',
  'calendar_prepare','calendar_from_email','calendar_create','calendar_update','calendar_reschedule',
  'calendar_rsvp','calendar_cancel','calendar_confirm','contact_search',
  'address_book_list','contact_create','contact_update','contact_delete','contact_confirm'];

export async function check(env, request = fetch) {
  if (env.NEXT_PUBLIC_APP_URL !== app || env.NEXT_PUBLIC_SUPABASE_URL !== db ||
      env.SUPABASE_PROJECT_REF !== STAGING_SUPABASE_REF || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw Error('Invalid staging target or credentials');
  }
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  async function read(path, method = 'GET') {
    const res = await request(db + '/rest/v1/' + path, {
      redirect: 'error', method, signal: AbortSignal.timeout(12000),
      headers: { apikey:key, authorization:'Bearer '+key, Prefer:'count=exact' },
    });
    if (!res.ok) throw Error('Staging read failed');
    if (method === 'GET') return res.json();
    const total = res.headers.get('content-range')?.split('/')[1];
    if (!/^\d+$/.test(total)) throw Error('Incomplete review count');
    return Number(total);
  }
  const ago = minutes => encodeURIComponent(new Date(Date.now()-minutes*60000).toISOString());
  const [policy, overdue, contactOverdue, activity] = await Promise.all([
    read('calendar_rollout?select=enabled,writes,contact_writes,contact_imports,calendar_providers,contact_providers&id=eq.true'),
    read('calendar_reviews?select=id&expires_at=lte.'+ago(10),'HEAD'),
    read('contact_reviews?select=id&expires_at=lte.'+ago(10),'HEAD'),
    read('activity_log?select=tool_name,status,duration_ms,error_code&created_at=gte.'+ago(60)+
      '&tool_name=in.('+names.join(',')+')&order=created_at.desc&limit=1000'),
  ]);
  if (policy.length !== 1 || !Array.isArray(activity)) throw Error('Incomplete health data');
  const p = policy[0];
  const tools = {};
  for (const name of names) {
    const calls = activity.filter(a => a.tool_name === name);
    if (!calls.length) continue;
    const durations = calls.map(a=>a.duration_ms).filter(Number.isFinite).sort((a,b)=>a-b);
    const reasons = {};
    for (const call of calls.filter(a => a.status !== 'success')) {
      const code = /^(?:calendar|contacts)_(?:approval|expired|access|conflict|provider|unknown_outcome|limit|invalid)$/.test(call.error_code)
        ? call.error_code : 'other';
      reasons[code] = (reasons[code] ?? 0) + 1;
    }
    tools[name] = {reasons,calls:calls.length, unsuccessful:calls.filter(a=>a.status!=='success').length,
      p95ms:durations[Math.ceil(durations.length*.95)-1] ?? null};
  }
  return {enabled:p.enabled===true,writes:p.enabled===true && p.writes===true,
    calendarProviders:p.calendar_providers.length,contactProviders:p.contact_providers.length,
    contactWrites:p.enabled===true && p.contact_writes===true,
    imports:p.enabled===true && p.contact_imports===true,
    overdue, contactOverdue, windowMinutes:60, sampleLimit:1000, tools};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.error('Hosted Supabase only. For a separate EU deployment run /usr/local/libexec/eu-direct-reviews health on the staging host.');
    const result = await check(readEnvFile(DEFAULT_STAGING_ENV));
    console.log(JSON.stringify(result,null,2));
    if (result.overdue || result.contactOverdue) process.exitCode=1;
  } catch {
    console.error('Calendar staging check failed. Verify staging credentials, schema and network.');
    process.exitCode=1;
  }
}
