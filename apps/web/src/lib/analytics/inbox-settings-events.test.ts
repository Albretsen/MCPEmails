import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  INBOX_SETTINGS_DAILY_CAP,
  INBOX_SETTINGS_LOADS,
  INBOX_SETTINGS_SETTINGS,
  INBOX_SETTINGS_TABS,
  handleInboxSettingsEventRequest,
  parseInboxSettingsEvent,
} from './inbox-settings-events.ts';

test('each event takes only the fields it allows', () => {
  assert.deepEqual(parseInboxSettingsEvent({ event: 'panel_opened', setting: 'folders' }), { event: 'panel_opened', setting: null, outcome: 'success' });
  assert.deepEqual(parseInboxSettingsEvent({ event: 'tab_viewed', setting: 'review' }), { event: 'tab_viewed', setting: 'review', outcome: 'success' });
  assert.equal(parseInboxSettingsEvent({ event: 'tab_viewed', setting: 'signature' }), null, 'not a tab');
  assert.deepEqual(parseInboxSettingsEvent({ event: 'setting_saved', setting: 'signature', outcome: 'failure' }), { event: 'setting_saved', setting: 'signature', outcome: 'failure' });
  assert.equal(parseInboxSettingsEvent({ event: 'setting_saved', setting: 'signature' }), null, 'outcome required');
  assert.deepEqual(parseInboxSettingsEvent({ event: 'load_failed', setting: 'send_as' }), { event: 'load_failed', setting: 'send_as', outcome: 'failure' });
  assert.equal(parseInboxSettingsEvent({ event: 'load_failed', setting: 'review_mode' }), null);
  assert.equal(parseInboxSettingsEvent({ event: 'dropped_table', setting: 'x' }), null);
  assert.equal(parseInboxSettingsEvent(null), null);
});

test('every name the code sends is allowed by the table CHECK', () => {
  const sql = readFileSync(new URL('../../../../../supabase/migrations/20261203120000_inbox_settings_events.sql', import.meta.url), 'utf8');
  for (const name of [...INBOX_SETTINGS_TABS, ...INBOX_SETTINGS_SETTINGS, ...INBOX_SETTINGS_LOADS]) {
    assert.ok(sql.includes(`'${name}'`), `${name} is in the setting CHECK`);
  }
});

function fakeDb(count: number, insertError: unknown = null) {
  const inserts: unknown[] = [];
  const db = {
    from: () => ({
      select: () => ({ eq: () => ({ gte: async () => ({ count, error: null }) }) }),
      insert: async (row: unknown) => {
        inserts.push(row);
        return { error: insertError };
      },
    }),
  };
  return { db, inserts };
}

test('the workspace comes from the session; the row carries no inbox', async () => {
  const { db, inserts } = fakeDb(0);
  const status = await handleInboxSettingsEventRequest(
    { event: 'setting_saved', setting: 'folders', outcome: 'success', workspace_id: 'evil', inbox_id: 'x' },
    { userId: async () => 'u-1', workspaceId: async () => 'ws-1', db: () => db },
  );
  assert.equal(status, 204);
  assert.deepEqual(inserts, [{ workspace_id: 'ws-1', user_id: 'u-1', event: 'setting_saved', setting: 'folders', outcome: 'success' }]);
});

test('signed out is 401, invalid is 400, over the daily cap is dropped quietly', async () => {
  const ok = fakeDb(0);
  assert.equal(await handleInboxSettingsEventRequest({ event: 'panel_opened' }, { userId: async () => null, workspaceId: async () => 'ws', db: () => ok.db }), 401);
  assert.equal(await handleInboxSettingsEventRequest({ event: 'nope' }, { userId: async () => 'u', workspaceId: async () => 'ws', db: () => ok.db }), 400);
  const full = fakeDb(INBOX_SETTINGS_DAILY_CAP);
  assert.equal(await handleInboxSettingsEventRequest({ event: 'panel_opened' }, { userId: async () => 'u', workspaceId: async () => 'ws', db: () => full.db }), 204);
  assert.equal(full.inserts.length, 0);
  const broken = fakeDb(0, { message: 'down' });
  assert.equal(await handleInboxSettingsEventRequest({ event: 'panel_opened' }, { userId: async () => 'u', workspaceId: async () => 'ws', db: () => broken.db }), 500);
});
