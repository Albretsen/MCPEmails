import assert from 'node:assert/strict';
import test from 'node:test';
import { createPushController } from '../src/notifications/pushController.ts';
import type { Access } from '../src/auth/Account.ts';

function localConsent() {
  let owner: string | undefined;
  return {
    async matches(id: string, workspace: string) { return owner === id + '/' + workspace; },
    async remember(id: string, workspace: string) { owner = id + '/' + workspace; },
    async clear() { owner = undefined; },
  };
}

function harness(capabilities?: string[]) {
  let saved: string | null = null;
  let permission = 'undetermined', calls = 0, revoked = 0;
  const sent: string[] = [];
  let configured = false, offline = false;
  const controller = createPushController({
    consent: localConsent(),
    native: {
      capabilities,
      async statusAsync() { return permission; },
      async registerAsync() { permission = 'authorized'; return { platform: 'ios', token: String(++calls) }; },
      async unregisterAsync() { revoked++; },
    },
    uuid: () => 'installation',
    async read() { return saved; }, async save(value) { saved = value; },
  });
  function attach(id = 'first', workspaceId = 'scope') {
    const request: Access['request'] = async <T>(path: string, options?: {method?: string;body?: unknown}) => {
      assert.equal(path, '/devices');
      const body = options?.body as {installationId:string;token:string};
      assert.equal(body.installationId, 'installation');
      assert.deepEqual(Object.keys(body).sort(), [...(capabilities && options?.method === 'POST' ? ['capabilities'] : []), 'installationId','platform','token','workspaceId']);
      sent.push(options?.method + ' ' + body.token);
      if (offline) throw Error('offline');
      return { user:{id}, workspaceId, ready: configured } as T;
    };
    return controller.attach(id,workspaceId, request);
  }
  return { controller, attach, sent, revoked: () => revoked, saved: () => saved,
    allow: () => { permission = 'authorized'; }, setup: () => { configured = true; }, deny: () => { permission = 'denied'; },
    offline: (value: boolean) => { offline = value; } };
}

test('no implicit opt-in, no false success before provider setup, renewal and logout', async () => {
  const h = harness();
  h.attach();
  const c = h.controller;
  await c.refresh();
  assert.deepEqual(h.sent, []);
  await c.enable();
  assert.equal(c.snapshot(),'waiting');
  h.setup();
  await c.refresh();
  assert.equal(c.snapshot(),'on');
  await c.signOut();
  assert.deepEqual(h.sent, ['POST 1','POST 2','DELETE 2']);
  assert.equal(h.revoked(),1);
  assert.equal(h.saved(),null);
});

test('different account cannot inherit opt-in or delete a device on behalf of another account', async () => {
  const h = harness();
  const leave = h.attach();
  await h.controller.enable();
  leave();
  h.attach('second');
  await h.controller.refresh();
  await h.controller.disable();
  assert.deepEqual(h.sent, ['POST 1']);
});

test('denying OS permission removes a previous registration without prompting', async () => {
  const h = harness();
  h.attach();
  await h.controller.enable();
  h.deny();
  await h.controller.refresh();
  assert.equal(h.controller.snapshot(),'denied');
  assert.deepEqual(h.sent, ['POST 1','DELETE 1']);
});

test('failed removal stays disabled, then retries deletion on resume instead of registering', async () => {
  const h = harness();
  h.attach();
  await h.controller.enable();
  h.offline(true);
  await h.controller.disable();
  assert.equal(h.controller.snapshot(),'retryOff');
  h.offline(false);
  await h.controller.refresh();
  assert.deepEqual(h.sent, ['POST 1','DELETE 1','DELETE 1']);
  assert.equal(h.saved(),null);
});

test('sign-out cannot be blocked by a native permission prompt and never attaches a late token', async () => {
  let release!: (token: {platform: 'ios'; token: string}) => void;
  const prompt = new Promise<{platform: 'ios'; token: string}>(resolve => { release = resolve; });
  let promptStarted!: () => void;
  const started = new Promise<void>(resolve => { promptStarted = resolve; });
  let writes = 0;
  const c = createPushController({
    consent: localConsent(),
    native: { statusAsync: async () => 'undetermined', unregisterAsync: async () => {},
      registerAsync: () => { promptStarted(); return prompt; } },
    read: async () => null, save: async () => { writes++; }, uuid: () => 'id',
  });
  const leave = c.attach('user', 'scope', async () => { writes++; throw Error(); });
  const enabled = c.enable();
  await started;
  await c.signOut();
  leave();
  release({platform:'ios',token:'late'});
  await enabled;
  assert.equal(writes,0);
});

test('logout during dashboard loading cleans up a previously opted-in device', async () => {
  const h = harness();
  const leave = h.attach();
  await h.controller.enable();
  leave();
  const request: Access['request'] = async <T>(_path: string, options?: {method?: string}) => {
    assert.equal(options?.method, 'DELETE');
    return {} as T;
  };
  await h.controller.signOut('first',request);
  assert.equal(h.revoked(),1);
  assert.equal(h.saved(),null);
});

test('logout removes the device and only the same account and workspace renews explicit consent', async () => {
  const h = harness();
  h.setup();
  h.allow();
  const c = h.controller;
  const leave = h.attach();
  await c.refresh();
  assert.deepEqual(h.sent, []);
  await c.enable();
  await c.signOut();
  leave();
  assert.equal(h.saved(), null);
  for (const [user, workspace] of [['second', 'scope'], ['first', 'other']]) {
    const detach = h.attach(user, workspace);
    await c.refresh();
    assert.equal(c.snapshot(), 'off');
    detach();
  }
  h.attach();
  await c.refresh();
  assert.equal(c.snapshot(), 'on');
  assert.deepEqual(h.sent, ['POST 1', 'DELETE 1', 'POST 2']);
});

test('an explicit opt-out or OS denial clears remembered consent across logins', async () => {
  for (const denied of [true, false]) {
    const h = harness();
    const c = h.controller;
    const leave = h.attach();
    await c.enable();
    if (!denied) await c.disable();
    await c.signOut();
    leave();
    if (denied) h.deny();
    h.attach();
    await c.refresh();
    if (denied) assert.equal(c.snapshot(), 'denied');
    h.allow();
    await c.refresh();
    assert.equal(c.snapshot(), 'off');
    assert.deepEqual(h.sent, ['POST 1', 'DELETE 1']);
  }
});

test('a failed logout DELETE still needs fresh OS registration and an authorized account', async () => {
  const h = harness();
  const c = h.controller;
  const leave = h.attach();
  await c.enable();
  h.offline(true);
  await c.signOut();
  leave();
  assert.equal(h.saved(), null);
  h.offline(false);
  h.attach();
  await c.refresh();
  assert.equal(c.snapshot(), 'waiting');
  assert.deepEqual(h.sent, ['POST 1','DELETE 1','POST 2']);
});

test('signing out immediately after tapping disable cannot restore opt-in', async () => {
  const h = harness();
  const c = h.controller;
  const leave = h.attach();
  await c.enable();
  const disable = c.disable();
  await c.signOut();
  leave();
  await disable;
  h.attach();
  await c.refresh();
  assert.equal(c.snapshot(), 'off');
  assert.deepEqual(h.sent, ['POST 1', 'DELETE 1']);
});

test('locked logout unregisters locally without reusing an attached bearer or sending a DELETE', async () => {
  const h = harness();
  const leave = h.attach();
  await h.controller.enable();
  await h.controller.signOut(null);
  leave();
  assert.equal(h.saved(), null);
  assert.equal(h.revoked(), 1);
  assert.deepEqual(h.sent, ['POST 1']);
});

test('a build that shows reminders and notices says so when it registers, never when it leaves', async () => {
  const h = harness(['expiring', 'connection', 'badge']);
  h.setup();
  h.attach();
  await h.controller.enable();
  await h.controller.disable();
  assert.deepEqual(h.sent, ['POST 1', 'DELETE 1']);
});
