import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { describeGmailOperation as describe } from './capabilities.ts';

// Read sources as text. Importing the edge server would initialize live dependencies.
const server = new URL('../../../../../supabase/functions/mcp-server/', import.meta.url);
const source = readFileSync(new URL('index.ts', server), 'utf8');
const specs = source.split('const CONSOLIDATED_SPECS:')[1].split('\n};')[0];
const registry = source.split('const TOOL_REGISTRY:')[1].split('\n];')[0];
const operations = new Set([
  ...Array.from(specs.matchAll(/legacy: "([^"]+)"/g), match => match[1]),
  ...Array.from(registry.matchAll(/LEGACY_BY_NAME\.get\("([^"]+)"\)/g), match => match[1]),
]);
for (const file of ['mcp-app-drafts.ts', 'subscription-cleanup.ts']) {
  const text = readFileSync(new URL(file, server), 'utf8');
  for (const match of text.matchAll(/name: "((?:draft_|subscriptions_)[a-z_]+)"/g)) operations.add(match[1]);
}

test('every normalized core operation has a reviewed, disabled classification', () => {
  assert.ok(operations.size >= 60);
  for (const operation of operations) {
    const info = describe(operation);
    assert.notEqual(info.coverage, 'unknown', operation);
    assert.equal(info.enabled, false);
    assert.ok(info.limit.length > 0);
    assert.ok(Object.isFrozen(info) && Object.isFrozen(info.candidates) && Object.isFrozen(info.sources));
    if (info.candidates.length === 0) {
      assert.equal(info.requirements, null);
      continue;
    }
    assert.ok(info.coverage === 'candidate' || info.coverage === 'partial');
    assert.notEqual(info.review, 'none');
    assert.ok(Object.isFrozen(info.requirements));
    assert.equal(info.requirements?.plannedMailboxScopes, 'review-per-tool');
    assert.deepEqual(info.requirements?.stagingTrialScopes, [
      'openid', 'email',
      'https://www.googleapis.com/auth/gmail.messages.readonly',
      'https://www.googleapis.com/auth/gmail.drafts.readonly',
      'https://www.googleapis.com/auth/gmail.drafts.create',
      'https://www.googleapis.com/auth/gmail.labels.readonly',
    ]);
    assert.equal(info.requirements?.onInputRequired, 'stop-for-human');
    assert.equal(info.requirements?.screenPromptAndResponse, true);
    assert.equal(info.requirements?.restFallback, false);
    assert.deepEqual(info.sources, info.candidates.map(name =>
      'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/' + name));
  }
});

test('bad selectors, unnormalized actions and provider tool names grant nothing', () => {
  for (const input of [undefined, null, 0, ['email_send'], { action: 'send' }, 'toString', '__proto__',
    'constructor', 'email_compose', 'send_message', 'email_send ', 'EMAIL_SEND', 'email_read.search']) {
    assert.equal(describe(input).coverage, 'unknown');
    assert.equal(describe(input).enabled, false);
    assert.deepEqual(describe(input).candidates, []);
  }
});

test('thread search never substitutes for draft listing, attachment bytes or an exhaustive sweep', () => {
  assert.deepEqual(describe('email_search').candidates, ['search_threads', 'get_thread']);
  assert.deepEqual(describe('email_thread').candidates, ['get_message', 'get_thread']);
  assert.deepEqual(describe('draft_list').candidates, ['list_drafts']);
  assert.equal(describe('email_original').coverage, 'partial');
  for (const operation of ['email_attachment', 'email_extract', 'email_save_to_cloud', 'email_search_and_delete',
    'email_search_and_move', 'draft_delete', 'folder_delete', 'schedule_create', 'automation_enable']) {
    assert.equal(describe(operation).coverage, 'gap', operation);
    assert.deepEqual(describe(operation).candidates, []);
  }
});

test('single-message semantics, draft changes and actual sends remain distinct', () => {
  assert.deepEqual(describe('email_delete_batch').candidates, ['trash_message']);
  assert.match(describe('email_delete').limit, /permanent/);
  assert.deepEqual(describe('email_move').candidates, ['update_message_labels']);
  assert.equal(describe('reminder_cancel').review, 'write');
  assert.equal(describe('draft_reply').review, 'write');
  assert.deepEqual(describe('draft_reply').candidates, ['create_draft']);
  assert.equal(describe('draft_update').coverage, 'partial');
  assert.deepEqual(describe('draft_send').candidates, ['get_draft', 'send_message']);
  for (const operation of ['email_send', 'email_reply', 'email_forward', 'draft_send']) {
    assert.equal(describe(operation).review, 'send');
    assert.equal(describe(operation).coverage, 'partial');
  }
});
