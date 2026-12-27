import assert from 'node:assert/strict';
import test from 'node:test';
import { createPushController } from '../src/notifications/pushController.ts';
import type { Access } from '../src/auth/Account.ts';
import { WorkspaceUnavailable } from '../src/auth/accountTransport.ts';
import { pushConsent } from '../src/notifications/pushConsent.ts';

function localConsent() {
  let owner: string | undefined;
  return {
    async matches(id: string, workspace: string) { return owner === id + '/' + workspace; },
    async remember(id: string, workspace: string) { owner = id + '/' + workspace; },
    async clear() { owner = undefined; },
  };
}

test('session end clears alerts even without a readable registration', async () => {
  for (const value of [null, 'invalid', new Error('locked')]) {
    let cleared = 0, revoked = 0;
    const c = createPushController({
      consent: localConsent(), uuid: () => 'id',
      native: {
        async statusAsync() { return 'authorized'; },
        async registerAsync() { return { platform: 'ios', token: 'unused' }; },
        async clearAlertsAsync() { cleared++; },
        async unregisterAsync() { revoked++; },
      },
      async read() { if (value instanceof Error) throw value; return value; },
      async save() {},
    });
    await c.sessionEnded();
    assert.deepEqual([cleared, revoked], [1, 0]);
  }
});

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

test('ending a session while Android is deleting a token cancels a waiting registration', async () => {
  const deletion = Promise.withResolvers<void>();
  const checking = Promise.withResolvers<void>();
  let saved: string | null = null, registrations = 0, wait = false;
  const c = createPushController({
    consent: localConsent(), uuid: () => 'id',
    native: {
      async statusAsync() { if (wait) checking.resolve(); return 'authorized'; },
      async registerAsync() { registrations++; return { platform: 'android', token: 'device' }; },
      unregisterAsync: () => deletion.promise,
    },
    read: async () => saved, save: async value => { saved = value; },
  });
  c.attach('user', 'scope', async <T>() => ({ user: { id: 'user' }, workspaceId: 'scope', ready: true }) as T);
  await c.enable();
  await c.disable();
  wait = true;
  const enabling = c.enable();
  await checking.promise;
  await Promise.resolve();
  await c.sessionEnded();
  deletion.resolve();
  await enabling;
  assert.equal(registrations, 1);
  assert.equal(saved, null);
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

// One phone and one server, as seen across several workspaces of one account.
function phone(start: { saved?: string; consent?: string } = {}) {
  let saved = start.saved ?? null, consent = start.consent ?? null, token = 'one', time = 0, ids = 0, revoked = 0, permission = 'authorized';
  const lost = new Set<string>();
  const offline = new Set<string>();
  const declined = new Set<string>();
  const sent: string[] = [];
  const rows = new Map<string, string>();
  const c = createPushController({
    consent: pushConsent({ digest: async value => 'hash:' + value, get: async () => consent,
      set: async value => { consent = value; }, remove: async () => { consent = null; } }),
    native: { capabilities: ['expiring', 'badge'], statusAsync: async () => permission,
      registerAsync: async () => ({ platform: 'ios', token }), unregisterAsync: async () => { revoked++; } },
    uuid: () => 'id' + ++ids, now: () => time,
    read: async () => saved, save: async value => { saved = value; },
  });
  const request = (user: string, open: string): Access['request'] => async <T>(_path: string, options?: { method?: string; body?: unknown; workspaceId?: string }) => {
    const { installationId, workspaceId, capabilities } = options!.body as { installationId: string; workspaceId: string; capabilities?: string[] };
    sent.push([options!.method, workspaceId, ...(capabilities?.includes('badge') ? ['badge'] : [])].join(' '));
    if (offline.has(workspaceId)) throw Error('offline');
    if (declined.has(workspaceId)) throw Object.assign(Error('Request failed'), { status: 409 });
    if (options!.method === 'DELETE') { rows.delete(installationId); return { user: { id: user }, workspaceId: open, ready: true } as T; }
    assert.equal(options!.workspaceId, workspaceId, 'the header and the body name the same workspace');
    if (lost.has(workspaceId)) throw new WorkspaceUnavailable(workspaceId);
    rows.set(installationId, workspaceId);
    return { user: { id: user }, workspaceId, ready: true } as T;
  };
  // Leaves the workspace before it, like the screen does.
  let leave = () => {};
  async function open(workspace: string, others: string[] = ['A', 'B', 'C'].filter(item => item !== workspace), user = 'first') {
    leave();
    leave = c.attach(user, workspace, request(user, workspace), others);
    await c.refresh();
  }
  return { c, open, sent, rows, lost, offline, declined, takeSent: () => sent.splice(0), leave: () => leave(), consent: () => consent,
    saved: () => saved, revoked: () => revoked, rotate() { token = 'two'; }, wait(ms: number) { time += ms; },
    allow(value: boolean) { permission = value ? 'authorized' : 'denied'; } };
}
const day = 24 * 60 * 60 * 1000;

test('alerts stay on for every workspace where they were turned on, and only there', async () => {
  const h = phone();
  await h.open('A');
  await h.c.enable();
  await h.open('B');
  assert.equal(h.c.snapshot(), 'off', 'turning on one workspace says nothing about another');
  assert.equal(h.c.elsewhere(), true);
  await h.c.enable();
  assert.deepEqual([...h.rows.values()].sort(), ['A', 'B']);
  assert.equal(h.rows.size, 2, 'an installation id each');
  await h.open('C');
  assert.equal(h.c.snapshot(), 'off');
  assert.deepEqual([...h.rows.values()].sort(), ['A', 'B']);
});

test('only the open workspace counts on the icon', async () => {
  const h = phone();
  await h.open('A');
  await h.c.enable();
  await h.open('B');
  await h.c.enable();
  h.takeSent();
  await h.open('A');
  assert.deepEqual(h.takeSent(), ['POST A badge', 'POST B']);
  await h.c.refresh();
  assert.deepEqual(h.takeSent(), ['POST A badge'], 'the other one is renewed only when something changed');
  h.rotate();
  await h.c.refresh();
  assert.deepEqual(h.takeSent(), ['POST A badge', 'POST B']);
  h.wait(day);
  await h.c.refresh();
  assert.deepEqual(h.takeSent(), ['POST A badge', 'POST B']);
});

test('a new sign-in after the server ended the session registers every workspace again', async () => {
  const h = phone();
  await h.open('A');
  await h.c.enable();
  await h.open('B');
  await h.c.enable();
  await h.open('A');
  h.takeSent();
  // No sign-out ran. What it left on the phone goes all the same, and there is
  // nobody left to tell the server. Only the choice to get them stays.
  h.leave();
  await h.c.sessionEnded();
  assert.deepEqual([h.revoked(), h.saved(), h.takeSent()], [1, null, []]);
  h.rows.clear();
  await h.open('A', ['B'], 'second');
  assert.deepEqual(h.takeSent(), [], 'another account inherits nothing');
  await h.open('A');
  assert.deepEqual(h.takeSent(), ['POST A badge', 'POST B']);
  assert.deepEqual([...h.rows.values()].sort(), ['A', 'B']);
  await h.c.refresh();
  assert.deepEqual(h.takeSent(), ['POST A badge'], 'once per sign-in');
  // The app was closed in between: another process, the same storage.
  const next = phone({ saved: h.saved()! });
  await next.open('A');
  assert.deepEqual(next.takeSent(), ['POST A badge', 'POST B']);
});

test('a session that turns out to be over when the app opens leaves no notifications either', async () => {
  const row = { platform: 'ios', token: 'one', userId: 'first', badge: true };
  const h = phone({ saved: JSON.stringify([{ ...row, installationId: 'a', workspaceId: 'A' }, { ...row, installationId: 'b', workspaceId: 'B' }]) });
  await h.c.sessionEnded();
  assert.deepEqual([h.revoked(), h.saved(), h.takeSent()], [1, null, []]);
  await h.open('A');
  assert.deepEqual([...h.rows.values()].sort(), ['A', 'B']);
});

test('signing out clears the phone once, although its session ends on the way', async () => {
  const h = phone();
  await h.open('A');
  await h.c.enable();
  await h.open('B');
  await h.c.enable();
  h.takeSent();
  const leaving = h.c.signOut();
  await h.c.sessionEnded();
  assert.deepEqual(h.takeSent(), ['DELETE A', 'DELETE B'], 'the end waits for what the sign-out still tells the server');
  await leaving;
  await h.c.sessionEnded();
  assert.deepEqual([h.revoked(), h.saved(), h.takeSent()], [1, null, []]);
  h.leave();
  await h.open('A');
  assert.deepEqual([...h.rows.values()].sort(), ['A', 'B'], 'no choice was lost');
});

test('turning one workspace off keeps the phone registered for the other', async () => {
  const h = phone();
  await h.open('A');
  await h.c.enable();
  await h.open('B');
  await h.c.enable();
  await h.c.disable();
  assert.deepEqual([...h.rows.values()], ['A']);
  assert.equal(h.revoked(), 0);
  await h.open('A');
  assert.equal(h.c.elsewhere(), false);
  await h.c.disable();
  assert.equal(h.revoked(), 1);
  assert.equal(h.saved(), null);
});

test('a removal that failed before a switch is retried from the next workspace, never turned on again', async () => {
  const h = phone();
  await h.open('A');
  await h.c.enable();
  h.offline.add('A');
  await h.c.disable();
  h.offline.clear();
  h.takeSent();
  await h.open('B');
  assert.deepEqual(h.takeSent(), ['DELETE A']);
  assert.equal(h.rows.size, 0);
  assert.equal(h.saved(), null);
});

test('leaving a workspace ends its alerts without touching the open one', async () => {
  const h = phone();
  await h.open('A');
  await h.c.enable();
  await h.open('B');
  await h.c.enable();
  await h.open('A');
  h.lost.add('B');
  h.wait(day);
  await h.c.refresh();
  assert.equal(h.c.snapshot(), 'on');
  assert.equal(h.c.elsewhere(), false);
  assert.deepEqual(JSON.parse(h.saved()!).map((row: { workspaceId: string }) => row.workspaceId), ['A']);
});

test('signing out removes every workspace, and the same account gets all of them back', async () => {
  const h = phone();
  await h.open('A');
  await h.c.enable();
  await h.open('B');
  await h.c.enable();
  await h.c.signOut();
  assert.equal(h.rows.size, 0);
  assert.equal(h.saved(), null);
  h.leave();
  await h.open('A', ['X'], 'second');
  assert.equal(h.rows.size, 0, 'another account inherits nothing');
  await h.open('C');
  assert.deepEqual([...h.rows.values()].sort(), ['A', 'B']);
  assert.equal(h.consent(), null);
});

test('another account turning alerts on replaces the first one entirely', async () => {
  const h = phone();
  await h.open('A');
  await h.c.enable();
  await h.c.signOut();
  h.leave();
  await h.open('X', [], 'second');
  await h.c.enable();
  await h.c.signOut();
  h.leave();
  h.takeSent();
  await h.open('A');
  assert.equal(h.c.snapshot(), 'off');
  assert.deepEqual(h.takeSent(), []);

  // Also when a sign-out was cut short and the phone still has the registrations of the first one.
  const row = { platform: 'ios', token: 'one', userId: 'first', badge: true };
  const cut = phone({ saved: JSON.stringify([{ ...row, installationId: 'a', workspaceId: 'A' }, { ...row, installationId: 'b', workspaceId: 'B' }]) });
  await cut.open('X', [], 'second');
  assert.deepEqual([cut.c.snapshot(), cut.takeSent()], ['off', []]);
  await cut.c.enable();
  assert.deepEqual(JSON.parse(cut.saved()!).map((row: { userId: string; workspaceId: string }) => [row.userId, row.workspaceId]), [['second', 'X']]);
  cut.takeSent();
  await cut.open('A');
  assert.deepEqual([cut.c.snapshot(), cut.takeSent()], ['off', []]);
});

test('notifications that were forbidden on the phone end in every workspace, and come back in none by themselves', async () => {
  const h = phone();
  const everywhere = async () => { for (const workspace of ['A', 'B']) { await h.open(workspace); await h.c.enable(); } h.takeSent(); };
  await everywhere();
  h.allow(false);
  await h.c.refresh();
  assert.deepEqual([h.c.snapshot(), h.takeSent(), h.rows.size, h.saved()], ['denied', ['DELETE B', 'DELETE A'], 0, null]);
  h.allow(true);
  await h.open('A');
  assert.deepEqual([h.c.snapshot(), h.takeSent()], ['off', []]);

  // Neither does what was only remembered since the last sign-out.
  await everywhere();
  await h.c.signOut();
  h.leave();
  h.takeSent();
  h.allow(false);
  await h.open('A');
  assert.deepEqual([h.c.snapshot(), h.consent()], ['denied', null]);
  h.allow(true);
  await h.open('C');
  assert.deepEqual([h.c.snapshot(), h.takeSent()], ['off', []]);
});

test('what build 14 saved still counts: one registration, one consent', async () => {
  const old = { platform: 'ios', token: 'one', installationId: 'legacy', userId: 'first', workspaceId: 'A' };
  const h = phone({ saved: JSON.stringify(old) });
  await h.open('A');
  assert.equal(h.c.snapshot(), 'on');
  assert.deepEqual([...h.rows], [['legacy', 'A']]);
  const later = phone({ consent: 'hash:' + JSON.stringify(['first', 'A']) });
  await later.open('A');
  assert.equal(later.c.snapshot(), 'on');
  assert.equal(later.consent(), null);
});

test('a switch in the middle of turning alerts on cannot register the new workspace', async () => {
  const h = phone();
  await h.open('A');
  const enabling = h.c.enable();
  await h.open('B');
  await enabling;
  await h.c.refresh();
  assert.ok(![...h.rows.values()].includes('B'));
  assert.equal(h.c.snapshot(), 'off');
});

test('the switch follows the last tap while the first one is still under way', async () => {
  const answers: (() => void)[] = [];
  const sent: string[] = [];
  let saved: string | null = null;
  const c = createPushController({
    consent: localConsent(), uuid: () => 'installation', read: async () => saved, save: async value => { saved = value; },
    native: { statusAsync: async () => 'authorized', unregisterAsync: async () => {},
      registerAsync: async () => ({ platform: 'ios', token: 'token' }) },
  });
  c.attach('user', 'scope', <T>(_path: string, options?: { method?: string; signal?: AbortSignal }) => {
    sent.push(options!.method!);
    return new Promise<T>(resolve => answers.push(() => {
      assert.equal(options!.signal!.aborted, false, 'cut off, it could still reach the server after the next one');
      resolve({ user: { id: 'user' }, workspaceId: 'scope', ready: true } as T);
    }));
  });
  await c.refresh();
  const turning = c.enable();
  assert.deepEqual([c.snapshot(), c.wants()], ['busy', true]);
  while (!answers.length) await Promise.resolve();
  const back = c.disable();
  assert.deepEqual([c.snapshot(), c.wants()], ['busy', false], 'at once');
  assert.deepEqual(sent, ['POST'], 'the server is told one thing at a time');
  answers.shift()!();
  await turning;
  assert.equal(c.snapshot(), 'busy', 'the first answer is old news');
  while (!answers.length) await Promise.resolve();
  answers.shift()!();
  await back;
  assert.deepEqual(sent, ['POST', 'DELETE']);
  assert.equal(c.snapshot(), 'off');
  assert.equal(saved, null);
});

test('a check without an answer changes nothing, and a server that says no does', async () => {
  const h = phone();
  await h.open('A');
  await h.c.enable();
  h.offline.add('A');
  await h.c.refresh();
  assert.equal(h.c.snapshot(), 'on');
  await h.open('A');
  assert.equal(h.c.snapshot(), 'on', 'also when the app starts without a connection');
  h.offline.clear();
  h.declined.add('A');
  await h.c.refresh();
  assert.equal(h.c.snapshot(), 'error');
  const states: string[] = [];
  const stop = h.c.subscribe(() => states.push(h.c.snapshot()));
  await h.c.refresh();
  assert.ok(!states.includes('on'), 'never shown as on again before the server agrees');
  stop();
  h.declined.clear();
  await h.c.refresh();
  assert.equal(h.c.snapshot(), 'on');
});

test('turning on without a connection says so, and is finished when there is one', async () => {
  const h = phone();
  await h.open('A');
  h.offline.add('A');
  await h.c.enable();
  assert.equal(h.c.snapshot(), 'error');
  h.offline.clear();
  await h.c.refresh();
  assert.equal(h.c.snapshot(), 'on');
});

test('a delayed opt-out save cannot unregister the next session', async () => {
  const saving = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  let saved: string | null = null, revoked = 0;
  const c = createPushController({
    consent: localConsent(), uuid: () => 'id',
    native: {
      async statusAsync() { return 'authorized'; },
      async registerAsync() { return { platform: 'android', token: 'device' }; },
      async unregisterAsync() { revoked++; },
    },
    read: async () => saved,
    async save(value) {
      saved = value;
      if (value && JSON.parse(value)[0]?.disabled) { saving.resolve(); await finish.promise; }
    },
  });
  const open = (id: string) => c.attach(id, 'scope', async <T>() => ({ user: { id }, workspaceId: 'scope', ready: true }) as T);
  open('first');
  await c.enable();
  const disabling = c.disable();
  await saving.promise;
  await c.sessionEnded();
  open('second');
  await c.enable();
  finish.resolve();
  await disabling;
  assert.equal(revoked, 1);
  assert.equal(c.snapshot(), 'on');
});
