import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { mock } from 'node:test';
import type { FileItem } from '../src/files/loader.ts';

/** The phone under the hook and the viewer. `ready`: what it takes to read a file before it is shown. */
const phone = { os: 'ios', asked: [] as string[], covered: false, ready: Promise.resolve(), leave: [] as (() => void)[], events: new Map<string, (event?: unknown) => void>() };
Object.assign(globalThis, { phone });
const stubs: Record<string, string> = {
  react: `export const useRef = current => ({ current }), useState = value => [value, next => { phone.covered = next; }], useContext = () => undefined;
    export const useLayoutEffect = run => { const end = run(); if (end) phone.leave.push(end); };`,
  'react-native': `export const Platform = { get OS() { return phone.os; } }, AppState = { currentState: 'active' }, findNodeHandle = () => 1;`,
  'expo-file-system': 'export class File {}',
  './folder': `export const loader = { load: async ({ name }) => 'file:///' + name, phase: () => undefined }, besideFile = () => '';`,
  './native': `const ask = (name, answer) => async () => { phone.asked.push(name); return answer; };
    export const native = { canShow: async () => { await phone.ready; return true; }, openViewer: ask('viewer', true), closeViewer: ask('close'),
      openElsewhere: ask('other app', true), shareFile: ask('share', true),
      addListener: (name, listen) => { phone.events.set(name, listen); return { remove() {} }; } };`,
  '../attention/theme': 'export const useAttention = () => ({});',
  '../auth/Account': 'export const Account = {};',
  '../ui/alert': `export const showAlert = () => { phone.asked.push('alert'); };`,
  '../ui/covered': 'export const useCover = () => {};',
  '../ui/haptics': `export const haptic = { select: () => { phone.asked.push('tick'); }, error() {} };`,
  '../ui/Modal': 'export const Overlaid = {};',
  '../ui/onTop.ts': 'export const useOnTop = () => true;',
};
registerHooks({ resolve: (name, context, next) => stubs[name] ? { url: 'data:text/javascript,' + encodeURIComponent(stubs[name]), shortCircuit: true }
  : next(name === './viewer' ? './viewer.ts' : name, context) });
mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 26) });
const wait = (ms: number) => mock.timers.tick(ms);
const { useFiles } = await import('../src/files/useFiles.ts');

const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };
const file = (name: string): FileItem => ({ key: name, name, bytes: 1000, uri: 'file:///' + name });
const [plan, photo, table, program] = ['Plan.pdf', 'Photo.jpg', 'Table.xlsx', 'Setup.exe'].map(file);
/** What the phone was asked for since the last time. */
const asked = () => phone.asked.splice(0);

/** Long after whatever another test did. */
function page(os = 'ios') {
  wait(60_000);
  phone.os = os;
  return useFiles([plan, photo, table, program]);
}

test('a double tap opens a file that is on the phone already once, on a list that has just appeared as well', async () => {
  const { open } = page();
  const { open: other } = useFiles([plan]);
  for (const second of [open, other]) {
    wait(60_000);
    void open(plan);
    await settle();
    wait(250);
    void second(plan);
    await settle();
    assert.deepEqual(asked(), ['tick', 'viewer']);
    // Nothing else opens under it, however long it takes to come up.
    wait(3000);
    void second(photo);
    await settle();
    assert.deepEqual([asked(), phone.covered], [[], true]);
    phone.events.get('onFilesClosed')!();
    assert.equal(phone.covered, false);
    void second(photo);
    await settle();
    assert.deepEqual(asked(), ['tick', 'viewer']);
    phone.events.get('onFilesClosed')!();
  }
});

test('on Android another app gets a file once, and a double tap on what stays closed says so once', async () => {
  const { open } = page('android');
  // How long the row can still be reached after the first tap.
  for (const [item, what, reach] of [[table, 'other app', 900], [program, 'alert', 300]] as const) {
    void open(item);
    await settle();
    wait(reach);
    void open(item);
    await settle();
    assert.deepEqual(asked(), ['tick', what]);
    wait(100);
    void open(item);
    await settle();
    assert.deepEqual(asked(), ['tick', what]);
    wait(60_000);
  }
  // The share button of the viewer.
  void open(plan);
  await settle();
  for (let i = 0; i < 2; i++) {
    phone.events.get('onFileShare')!({ index: 0 });
    await settle();
    wait(900);
  }
  assert.deepEqual(asked(), ['tick', 'viewer', 'share']);
  phone.events.get('onFilesClosed')!();
});

test('a page that is left while a file is being read shows nothing, and the next page opens files again', async () => {
  const { open } = page();
  let read = () => {};
  phone.ready = new Promise(resolve => { read = resolve; });
  void open(plan);
  await settle();
  phone.leave.splice(0).forEach(end => end());
  read();
  await settle();
  assert.deepEqual([asked(), phone.covered], [['tick'], false]);
  wait(500);
  void useFiles([plan]).open(plan);
  await settle();
  assert.deepEqual(asked(), ['tick', 'viewer']);
  phone.events.get('onFilesClosed')!();
});

test('while a file is on its way, the file that was tapped last opens', async () => {
  const { open } = page();
  void open(plan);
  void open(photo);
  await settle();
  assert.deepEqual(asked(), ['tick', 'tick', 'viewer']);
  phone.events.get('onFilesClosed')!();
});
