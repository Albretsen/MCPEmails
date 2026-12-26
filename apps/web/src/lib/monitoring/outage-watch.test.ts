// Outage watch decisions. Run: npm run test:outage-watch
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DOWN_REPEAT_MS,
  EMPTY_STATE,
  WARN_IO_RUNS,
  WARN_MEMORY_RUNS,
  WARN_REPEAT_MS,
  composeAlert,
  decide,
  mailProbeOk,
  osloTime,
  parseResources,
  parseState,
  type ProbeResult,
  type Resources,
  type WatchState,
} from './outage-watch.ts';

const T0 = Date.UTC(2026, 11, 9, 11, 19, 0);
const MIN = 60_000;
const dbDown: ProbeResult = { name: 'database', ok: false, detail: 'no answer within 8 s' };
const calm: Resources = { memoryAvailable: 0.8, diskUsed: 0.4, io: null };

function run(steps: Array<{ failures: ProbeResult[]; resources?: Resources; at: number }>) {
  let state: WatchState = { ...EMPTY_STATE };
  const kinds: string[][] = [];
  for (const s of steps) {
    const out = decide(state, s.failures, s.resources ?? calm, s.at);
    state = out.state;
    kinds.push(out.alerts.map((a) => a.kind));
  }
  return { state, kinds };
}

test('first failed run emails DOWN at once', () => {
  const { kinds, state } = run([{ failures: [dbDown], at: T0 }]);
  assert.deepEqual(kinds, [['down']]);
  assert.equal(state.downSince, T0);
});

test('healthy runs send nothing', () => {
  const { kinds } = run([{ failures: [], at: T0 }, { failures: [], at: T0 + MIN }]);
  assert.deepEqual(kinds, [[], []]);
});

test('an outage repeats every 30 minutes, not every minute', () => {
  const steps = Array.from({ length: 31 }, (_, i) => ({ failures: [dbDown], at: T0 + i * MIN }));
  const { kinds } = run(steps);
  const downs = kinds.map((k, i) => (k.includes('down') ? i : -1)).filter((i) => i >= 0);
  assert.deepEqual(downs, [0, DOWN_REPEAT_MS / MIN]);
});

test('recovery emails once and keeps the outage start', () => {
  let state: WatchState = { ...EMPTY_STATE };
  state = decide(state, [dbDown], calm, T0).state;
  const out = decide(state, [], calm, T0 + 33 * MIN);
  assert.equal(out.alerts.length, 1);
  const alert = out.alerts[0];
  assert.equal(alert.kind, 'recovered');
  assert.equal(alert.kind === 'recovered' && alert.since, T0);
  assert.equal(out.state.downSince, null);
  assert.equal(decide(out.state, [], calm, T0 + 34 * MIN).alerts.length, 0);
});

test('no recovery email when no DOWN email went out', () => {
  const state: WatchState = { ...EMPTY_STATE, downSince: T0, downProbes: ['database'], lastDownAlertAt: null };
  assert.deepEqual(decide(state, [], calm, T0 + MIN).alerts, []);
});

test('low memory warns only after sustained minutes, then not again for 6 hours', () => {
  const low: Resources = { memoryAvailable: 0.05, diskUsed: 0.4, io: null };
  const steps = Array.from({ length: WARN_MEMORY_RUNS + 3 }, (_, i) => ({ failures: [], resources: low, at: T0 + i * MIN }));
  const { kinds } = run(steps);
  assert.equal(kinds.flat().filter((k) => k === 'memory').length, 1);
  assert.deepEqual(kinds[WARN_MEMORY_RUNS - 1], ['memory']);
});

test('a single low-memory minute does not warn', () => {
  const low: Resources = { memoryAvailable: 0.05, diskUsed: 0.4, io: null };
  const { kinds } = run([
    { failures: [], resources: low, at: T0 },
    { failures: [], resources: calm, at: T0 + MIN },
    { failures: [], resources: low, at: T0 + 2 * MIN },
  ]);
  assert.deepEqual(kinds.flat(), []);
});

test('disk at 85% warns, again after 6 hours', () => {
  const full: Resources = { memoryAvailable: 0.8, diskUsed: 0.86, io: null };
  const { kinds } = run([
    { failures: [], resources: full, at: T0 },
    { failures: [], resources: full, at: T0 + MIN },
    { failures: [], resources: full, at: T0 + WARN_REPEAT_MS },
  ]);
  assert.deepEqual(kinds, [['disk'], [], ['disk']]);
});

test('sustained disk I/O over 60% of baseline warns; a restart resets the counters', () => {
  // 60 s apart, 3 GB per minute = 50 MB/s, over 0.6 x 79 MB/s.
  const at = (i: number) => T0 + i * MIN;
  const io = (i: number, bytesPerMin = 3e9) => ({ at: at(i), bytes: i * bytesPerMin, ops: i * 100 });
  const steps = Array.from({ length: WARN_IO_RUNS + 2 }, (_, i) => ({
    failures: [],
    resources: { memoryAvailable: 0.8, diskUsed: 0.4, io: io(i) } as Resources,
    at: at(i),
  }));
  const { kinds } = run(steps);
  assert.equal(kinds.flat().filter((k) => k === 'io').length, 1);
  assert.deepEqual(kinds[WARN_IO_RUNS], ['io']);

  // Quiet I/O (0.6 MB/s, as on 2026-12-09 after the upgrade) never warns.
  const quiet = Array.from({ length: WARN_IO_RUNS + 2 }, (_, i) => ({
    failures: [],
    resources: { memoryAvailable: 0.8, diskUsed: 0.4, io: io(i, 36e6) } as Resources,
    at: at(i),
  }));
  assert.deepEqual(run(quiet).kinds.flat(), []);

  // Counters that go backwards (machine restart) are not read as a rate.
  const state: WatchState = { ...EMPTY_STATE, lastIo: { at: at(0), bytes: 9e12, ops: 9e9 }, highIoRuns: 5 };
  const out = decide(state, [], { memoryAvailable: 0.8, diskUsed: 0.4, io: { at: at(1), bytes: 10, ops: 1 } }, at(1));
  assert.equal(out.state.highIoRuns, 0);
  assert.deepEqual(out.alerts, []);
});

test('parseState survives junk and keeps good fields', () => {
  assert.deepEqual(parseState(null), EMPTY_STATE);
  assert.deepEqual(parseState('x'), EMPTY_STATE);
  const s = parseState({ downSince: T0, downProbes: ['database', 'bogus'], lowMemoryRuns: 'x', lastIo: { at: 1 } });
  assert.equal(s.downSince, T0);
  assert.deepEqual(s.downProbes, ['database']);
  assert.equal(s.lowMemoryRuns, 0);
  assert.equal(s.lastIo, null);
});

test('parseResources reads memory, the /data disk and its I/O counters', () => {
  const L = 'supabase_project_ref="abc",service_type="db"';
  const metrics = [
    `node_memory_MemTotal_bytes{${L}} 8e+09`,
    `node_memory_MemAvailable_bytes{${L}} 2e+09`,
    `node_filesystem_size_bytes{${L},device="/dev/nvme0n1",fstype="ext4",mountpoint="/"} 1e+10`,
    `node_filesystem_avail_bytes{${L},device="/dev/nvme0n1",fstype="ext4",mountpoint="/"} 1e+09`,
    `node_filesystem_size_bytes{${L},device="/dev/nvme1n1",device_error="",fstype="ext4",mountpoint="/data"} 8e+09`,
    `node_filesystem_avail_bytes{${L},device="/dev/nvme1n1",device_error="",fstype="ext4",mountpoint="/data"} 2e+09`,
    `node_disk_read_bytes_total{${L},device="nvme0n1"} 999`,
    `node_disk_read_bytes_total{${L},device="nvme1n1"} 5e+09`,
    `node_disk_written_bytes_total{${L},device="nvme1n1"} 4e+08`,
    `node_disk_reads_completed_total{${L},device="nvme1n1"} 79836`,
    `node_disk_writes_completed_total{${L},device="nvme1n1"} 29562`,
  ].join('\n');
  const r = parseResources(metrics, T0);
  assert.ok(r);
  assert.equal(r.memoryAvailable, 0.25);
  assert.equal(r.diskUsed, 0.75);
  assert.deepEqual(r.io, { at: T0, bytes: 5.4e9, ops: 79836 + 29562 });
  assert.equal(parseResources('nothing here'), null);
});

test('emails name Oslo time and never claim more than they know', () => {
  assert.equal(osloTime(T0), '12:19 Oslo');
  const down = composeAlert({ kind: 'down', since: T0, failures: [dbDown], repeat: false }, 'ref123', T0 + 2 * MIN);
  assert.match(down.subject, /^DOWN:/);
  assert.match(down.text, /since 12:19 Oslo \(2 min\)/);
  assert.match(down.text, /Database \(REST\): no answer within 8 s/);
  assert.match(down.text, /supabase\.com\/dashboard\/project\/ref123/);
  const again = composeAlert({ kind: 'down', since: T0, failures: [dbDown], repeat: true }, 'ref123', T0 + 30 * MIN);
  assert.match(again.subject, /^STILL DOWN:/);
  const up = composeAlert({ kind: 'recovered', since: T0, probes: ['database', 'auth'] }, 'ref123', T0 + 33 * MIN);
  assert.match(up.text, /from 12:19 Oslo, about 33 min/);
  for (const m of [down, again, up]) assert.doesNotMatch(m.subject + m.text, /—/);
});

test('the mail probe: 401 is healthy, a refused region or a missing rewrite is not', () => {
  for (const status of [200, 401]) assert.equal(mailProbeOk(status), true, String(status));
  for (const status of [404, 429, 500, 502, 503, 504]) assert.equal(mailProbeOk(status), false, String(status));
  const failure: ProbeResult = { name: 'mail', ok: false, detail: 'HTTP 503 in 90 ms' };
  const { state, alerts } = decide({ ...EMPTY_STATE }, [failure], calm, T0);
  assert.deepEqual(parseState(JSON.parse(JSON.stringify(state))).downProbes, ['mail']);
  assert.match(composeAlert(alerts[0], 'ref123', T0).text, /Mail functions .*Frankfurt.*: HTTP 503/);
});
