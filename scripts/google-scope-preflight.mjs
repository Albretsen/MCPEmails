#!/usr/bin/env -S node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON
// Node 24. Run from any folder. No .env, Supabase or Cloud access.
// ./scripts/google-scope-preflight.mjs [--strict] [--web-release=pilot --edge-release=pilot]
// Optional release arguments simulate NEXT_PUBLIC_CALENDAR_CONTACTS_RELEASE
// and CALENDAR_CONTACTS_RELEASE respectively. Use "off" for an unset flag.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { GMAIL_SCOPES, grantedGmailScope } from '../apps/web/src/lib/oauth/gmail-grant.ts';
import { GMAIL_AGENT_SCOPES, GMAIL_AGENT_TOOL_SCOPES } from '../apps/web/src/lib/gmail-agent/constants.ts';
import { cloudAuthorizeUrl, cloudOAuthClient } from '../apps/web/src/lib/cloud-storage/config.ts';
import { googleScopes } from '../apps/web/app/dashboard/calendars/providers.mjs';
import { scope, validGrant } from '../apps/web/app/dashboard/contacts/policy.mjs';
import { oauthToken } from '../supabase/functions/mcp-server/contacts/oauth-core.ts';
import { calendarEnabled, getRollout } from '../supabase/functions/mcp-server/calendar-rollout.ts';

globalThis.fetch = async () => assert.fail('Unexpected network request in offline preflight');
const { values } = parseArgs({ options: {
  strict: { type: 'boolean' }, 'web-release': { type: 'string' }, 'edge-release': { type: 'string' },
} });
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const prefix = 'https://www.googleapis.com/auth/';
const auth = short => prefix + short;
const identity = ['openid', 'email'];
const flags = [false, true];
let combinations = 0;
function check(label, actual, expected) {
  assert.deepEqual([...actual].sort(), [...expected].sort(), label + ' scopes differ from review baseline');
  console.log('PASS', label, actual.map(s => s.replace(prefix, '')).join(' '));
  combinations++;
}

check('Mailbox', GMAIL_SCOPES, [...identity, auth('gmail.modify')]);
assert.equal(grantedGmailScope(GMAIL_SCOPES.join(' ')), GMAIL_SCOPES.join(' '));
assert.throws(() => grantedGmailScope('openid email ' + auth('gmail.readonly') + ' ' + auth('gmail.send')));
const tools = {
  search_threads: auth('gmail.messages.readonly'), list_drafts: auth('gmail.drafts.readonly'),
  create_draft: auth('gmail.drafts.create'), list_labels: auth('gmail.labels.readonly'),
};
assert.deepEqual(GMAIL_AGENT_TOOL_SCOPES, tools);
check('Staging agent', GMAIL_AGENT_SCOPES, [...identity, ...Object.values(tools)]);
const drive = new URL(cloudAuthorizeUrl('google_drive', {
  clientId: 'offline', redirectUri: 'https://example.invalid/callback', state: 'synthetic',
}));
assert.equal(drive.searchParams.get('access_type'), 'offline');
assert.equal(drive.searchParams.getAll('scope').length, 1);
check('Drive', drive.searchParams.get('scope').split(' '), [...identity, auth('drive.file')]);
const pair = { GMAIL_CLIENT_ID: 'mail', GMAIL_CLIENT_SECRET: 'mail-pair' };
assert.equal(cloudOAuthClient('google_drive', pair).clientId, 'mail');
assert.deepEqual(cloudOAuthClient('google_drive', {
  ...pair, CLOUD_STORAGE_GOOGLE_CLIENT_ID: 'drive', CLOUD_STORAGE_GOOGLE_CLIENT_SECRET: 'drive-pair',
}), { clientId: 'drive', clientSecret: 'drive-pair' });

for (const write of flags) {
  const mode = write ? 'write' : 'read';
  check('Calendar ' + mode, googleScopes(write), [
    auth('calendar.calendarlist.readonly'), auth(write ? 'calendar.events' : 'calendar.events.readonly'),
  ]);
  for (const directory of flags) for (const other of flags) {
    const options = { write, directory, other };
    const expected = [auth(write ? 'contacts' : 'contacts.readonly')];
    if (directory) expected.push(auth('directory.readonly'));
    if (other) expected.push(auth('contacts.other.readonly'));
    const requested = scope('google', options).split(' ');
    check('Contacts ' + mode, requested, expected);
    // Exercise both the dashboard grant checker and the edge refresh checker.
    // Remove each required scope individually, including optional modes.
    for (const missing of [null, ...expected]) {
      const token = { access_token: 'fake', refresh_token: 'fake', scope: requested.filter(s => s !== missing).join(' ') };
      assert.equal(validGrant('google', token, options), !missing);
      const refresh = oauthToken('google', { ...options, refresh: 'fake' }, async () => assert.fail('rotation'),
        async (url, init) => {
          assert.equal(url, 'https://oauth2.googleapis.com/token');
          assert.equal(init.body.get('grant_type'), 'refresh_token');
          assert.equal(init.body.has('scope'), false);
          return Response.json(token);
        }, { endpoint: 'https://example.invalid', env: key => pair[key] });
      if (missing) await assert.rejects(refresh, /Missing contact permissions/);
      else assert.equal(await refresh, 'fake');
    }
  }
}
assert.equal(combinations, 13);

// Check the handlers still call the tested builders, without loading Next,
// server credentials or the Edge entrypoint. Source checks are not live tests.
for (const [path, patterns] of [
  ['apps/web/app/auth/gmail/route.ts', [/scope:\s*GMAIL_SCOPES\.join/, /access_type:\s*'offline'/]],
  ['apps/web/src/lib/oauth/gmail-agent.ts', [/scope:\s*GMAIL_AGENT_SCOPES\.join/, /access_type:\s*'online'/,
    /include_granted_scopes:\s*'false'/, /GMAIL_AGENT_STAGING_ENABLED/]],
  ['apps/web/src/lib/cloud-storage/oauth.ts', [/cloudAuthorizeUrl\(/, /if \(isStaging\(\)\)/]],
  ['apps/web/app/dashboard/calendars/actions.js', [/googleScopes\(write\)\.join/, /access_type:\s*'offline'/]],
  ['apps/web/app/dashboard/calendars/store.js', [/googleScopes\(write\)\.every/, /NEXT_PUBLIC_CALENDAR_CONTACTS_RELEASE/]],
  ['apps/web/app/dashboard/contacts/store.js', [/scope:\s*scope\(provider,\s*options\)/, /access_type:\s*'offline'/]],
  ['supabase/functions/mcp-server/index.ts', [/Deno.env.get\("CALENDAR_CONTACTS_RELEASE"\)/, /calendarAvailable && contactTools/, /calendarAvailable && calendarTools/]],
]) {
  const source = read(path);
  for (const pattern of patterns) assert.match(source, pattern, path + ' wiring changed, review ' + pattern);
}

const prod = 'https://mcpemails.com';
assert(calendarEnabled('https://staging.mcpemails.com'));
assert(!calendarEnabled(prod));
assert(calendarEnabled(prod, 'pilot'));
assert(!calendarEnabled('https://example.invalid', 'pilot'));
for (const writes of flags) for (const contact_writes of flags) {
  for (const workspace_ids of [null, [], ['owner']]) {
    const row = { enabled: true, calendar_providers: ['google'], contact_providers: ['google'],
      writes, contact_writes, workspace_ids };
    const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row }) }) }) }) };
    // Production pilot explicitly excludes Google even for named workspaces.
    const pilot = await getRollout(db, 'owner', true);
    assert(!pilot.calendar('google', '') && !pilot.contact('google'));
    assert(!pilot.writes && !pilot.contactWrites);
    const policy = await getRollout(db, 'owner', false);
    const allowed = workspace_ids === null || workspace_ids.includes('owner');
    assert.equal(policy.calendar('google', ''), allowed);
    assert.equal(policy.contact('google'), allowed);
    assert.equal(policy.writes, allowed && writes);
    assert.equal(policy.contactWrites, allowed && contact_writes);
  }
}
console.log('PASS 13 scope sets, grant rejection checks, source wiring and synthetic rollout gates');
console.log('Offline only. Verify Cloud project declarations, deployed flags, workspace rollout and both Drive credentials separately.');
const web = values['web-release'], edge = values['edge-release'];
if (web !== undefined || edge !== undefined) {
  if (![web, edge].every(v => ['pilot', 'off'].includes(v)) || calendarEnabled(prod, web) !== calendarEnabled(prod, edge)) {
    console.error('FAIL Supply matching production --web-release and --edge-release values, each pilot or off.');
    process.exitCode = 1;
  } else console.log('PASS Simulated production release flags agree:', web);
}
const example = read('.env.example').match(/^# Required scopes:\s*(gmail\.[^\n]+)/m)?.[1]?.trim();
if (example !== 'gmail.modify') {
  console.warn('WARN .env.example Gmail scope comment is missing or differs from mailbox consent. Expected gmail.modify only.');
  if (values.strict) process.exitCode = 1;
}
