import assert from 'node:assert/strict';
import test from 'node:test';
import { createPushController } from '../src/notifications/pushController.ts';
import type { Access } from '../src/auth/Account.ts';

function harness() {
  let saved: string | null = null;
  let permission = 'undetermined', calls = 0, revoked = 0;
  const sent: string[] = [];
  let configured = false, offline = false;
  const controller = createPushController({
    native: {
      async statusAsync() { return permission; },
      async registerAsync() { permission = 'authorized'; return { platform: 'ios', token: String(++calls) }; },
      async unregisterAsync() { revoked++; },
    },
    uuid: () => 'installation',
    async read() { return saved; }, async save(value) { saved = value; },
  });
  function attach(id = 'first') {
    const request: Access['request'] = async <T>(path: string, options?: {method?: string;body?: unknown}) => {
      assert.equal(path, '/devices');
      const body = options?.body as {installationId:string;token:string};
      assert.equal(body.installationId, 'installation');
      assert.deepEqual(Object.keys(body).sort(), ['installationId','platform','token','workspaceId']);
      sent.push(options?.method + ' ' + body.token);
      if (offline) throw Error('offline');
      return { user:{id}, workspaceId:'scope', ready: configured } as T;
    };
    return controller.attach(id,'scope', request);
  }
  return { controller, attach, sent, revoked: () => revoked, saved: () => saved,
    setup: () => { configured = true; }, deny: () => { permission = 'denied'; },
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
