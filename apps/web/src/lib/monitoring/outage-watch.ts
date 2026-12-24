/**
 * Outage watch: emails the owner within minutes when the production Supabase
 * project stops answering, and again when it recovers. Also warns early when
 * the database machine runs low on memory or disk.
 *
 * WHY THIS EXISTS (2026-12-09). The database hung from 12:19 to 12:52 Oslo.
 * The only warning was a Vercel cost alert 10 minutes in. The synthetic
 * monitor could not fire: pg_cron (inside the dead database) starts it, it
 * records incidents in that database, and it sends through MCPEmails, which
 * needs that database too.
 *
 * SO NOTHING HERE TOUCHES SUPABASE'S DATABASE TO ALERT. A Vercel schedule runs
 * the route every minute, state lives in Vercel's runtime cache, and the email
 * goes straight to the Resend REST API with a timeout. Every outbound call has
 * a timeout, so a hung Supabase can never hold this function open.
 *
 * Pure decisions live in `decide()` so they can be tested without a network.
 */

export const PROBE_TIMEOUT_MS = 8_000;
export const RETRY_DELAY_MS = 5_000;
/** Repeat the DOWN email while the outage lasts, at most this often. */
export const DOWN_REPEAT_MS = 30 * 60_000;
/** One resource warning per kind at most this often. */
export const WARN_REPEAT_MS = 6 * 60 * 60_000;
/** Memory warning: available memory under this share for WARN_MEMORY_RUNS runs in a row. */
export const WARN_MEMORY_AVAILABLE = 0.1;
export const WARN_MEMORY_RUNS = 5;
/** Disk warning: used share of the data disk at or above this. */
export const WARN_DISK_USED = 0.85;
/**
 * Disk I/O warning: over this share of the compute size's baseline for
 * WARN_IO_RUNS runs in a row. Sustained I/O above the baseline drains the
 * burst budget, and an empty budget is what hung the database on 2026-12-09.
 * Baselines default to the Large compute size (79 MB/s, 3,600 IOPS); set
 * OUTAGE_WATCH_IO_BASELINE_MBPS / _IOPS if the compute size changes.
 */
export const WARN_IO_SHARE = 0.6;
export const WARN_IO_RUNS = 10;
export const DEFAULT_IO_BASELINE = { mbps: 79, iops: 3600 };

/** `mail` runs only with EU routing on: a refused region fails the monitors behind the same guard too. */
export type ProbeName = 'database' | 'auth' | 'mail';
export type ProbeResult = { name: ProbeName; ok: boolean; detail: string };
/** Cumulative disk counters of the data disk, as read from the metrics endpoint. */
export type DiskCounters = { at: number; bytes: number; ops: number };
export type Resources = { memoryAvailable: number; diskUsed: number; io: DiskCounters | null } | null;

export type WatchState = {
  /** Set while an outage is open (both checks of a run failed). */
  downSince: number | null;
  /** Which probes failed when the outage opened, for the recovery email. */
  downProbes: ProbeName[];
  lastDownAlertAt: number | null;
  lowMemoryRuns: number;
  lastMemoryWarnAt: number | null;
  lastDiskWarnAt: number | null;
  lastIo: DiskCounters | null;
  highIoRuns: number;
  lastIoWarnAt: number | null;
};

export const EMPTY_STATE: WatchState = {
  downSince: null,
  downProbes: [],
  lastDownAlertAt: null,
  lowMemoryRuns: 0,
  lastMemoryWarnAt: null,
  lastDiskWarnAt: null,
  lastIo: null,
  highIoRuns: 0,
  lastIoWarnAt: null,
};

export type Alert =
  | { kind: 'down'; since: number; failures: ProbeResult[]; repeat: boolean }
  | { kind: 'recovered'; since: number; probes: ProbeName[] }
  | { kind: 'memory'; available: number }
  | { kind: 'disk'; used: number }
  | { kind: 'io'; mbps: number; iops: number; baseline: { mbps: number; iops: number } };

/**
 * `failures` are the probes that failed both attempts of this run (an empty
 * list means healthy). Returns the next state and the emails to send.
 */
export function decide(
  prev: WatchState,
  failures: ProbeResult[],
  resources: Resources,
  now: number,
  ioBaseline: { mbps: number; iops: number } = DEFAULT_IO_BASELINE,
): { state: WatchState; alerts: Alert[] } {
  const state: WatchState = { ...prev, downProbes: [...prev.downProbes] };
  const alerts: Alert[] = [];

  if (failures.length > 0) {
    if (state.downSince === null) {
      state.downSince = now;
      state.downProbes = failures.map((f) => f.name);
    }
    const due = state.lastDownAlertAt === null || now - state.lastDownAlertAt >= DOWN_REPEAT_MS;
    if (due) {
      alerts.push({ kind: 'down', since: state.downSince, failures, repeat: state.lastDownAlertAt !== null });
      state.lastDownAlertAt = now;
    }
  } else if (state.downSince !== null) {
    if (state.lastDownAlertAt !== null) {
      alerts.push({ kind: 'recovered', since: state.downSince, probes: state.downProbes });
    }
    state.downSince = null;
    state.downProbes = [];
    state.lastDownAlertAt = null;
  }

  if (resources) {
    state.lowMemoryRuns = resources.memoryAvailable < WARN_MEMORY_AVAILABLE ? state.lowMemoryRuns + 1 : 0;
    if (
      state.lowMemoryRuns >= WARN_MEMORY_RUNS &&
      (state.lastMemoryWarnAt === null || now - state.lastMemoryWarnAt >= WARN_REPEAT_MS)
    ) {
      alerts.push({ kind: 'memory', available: resources.memoryAvailable });
      state.lastMemoryWarnAt = now;
    }
    if (
      resources.diskUsed >= WARN_DISK_USED &&
      (state.lastDiskWarnAt === null || now - state.lastDiskWarnAt >= WARN_REPEAT_MS)
    ) {
      alerts.push({ kind: 'disk', used: resources.diskUsed });
      state.lastDiskWarnAt = now;
    }
    const io = resources.io;
    const last = state.lastIo;
    // A counter that went down means the machine restarted: start over.
    if (io && last && io.at > last.at && io.bytes >= last.bytes && io.ops >= last.ops) {
      const seconds = (io.at - last.at) / 1000;
      const mbps = (io.bytes - last.bytes) / 1e6 / seconds;
      const iops = (io.ops - last.ops) / seconds;
      const high = mbps >= ioBaseline.mbps * WARN_IO_SHARE || iops >= ioBaseline.iops * WARN_IO_SHARE;
      state.highIoRuns = high ? state.highIoRuns + 1 : 0;
      if (
        state.highIoRuns >= WARN_IO_RUNS &&
        (state.lastIoWarnAt === null || now - state.lastIoWarnAt >= WARN_REPEAT_MS)
      ) {
        alerts.push({ kind: 'io', mbps, iops, baseline: ioBaseline });
        state.lastIoWarnAt = now;
      }
    } else if (io && last) {
      state.highIoRuns = 0;
    }
    if (io) state.lastIo = io;
  }

  return { state, alerts };
}

/**
 * The mail probe is an unauthenticated `initialize`, so a working server says
 * 401. A 404 means the rewrite no longer matches; a 5xx includes the 503 a
 * function gives when it runs outside its allowed region.
 */
export function mailProbeOk(status: number): boolean {
  return status === 401 || (status >= 200 && status < 300);
}

/** Reads a stored state, falling back to empty for anything malformed. */
export function parseState(value: unknown): WatchState {
  if (!value || typeof value !== 'object') return { ...EMPTY_STATE };
  const v = value as Partial<WatchState>;
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  return {
    downSince: num(v.downSince),
    downProbes: Array.isArray(v.downProbes)
      ? v.downProbes.filter((p): p is ProbeName => p === 'database' || p === 'auth' || p === 'mail')
      : [],
    lastDownAlertAt: num(v.lastDownAlertAt),
    lowMemoryRuns: num(v.lowMemoryRuns) ?? 0,
    lastMemoryWarnAt: num(v.lastMemoryWarnAt),
    lastDiskWarnAt: num(v.lastDiskWarnAt),
    lastIo:
      v.lastIo && typeof v.lastIo === 'object' && num(v.lastIo.at) !== null && num(v.lastIo.bytes) !== null && num(v.lastIo.ops) !== null
        ? { at: v.lastIo.at, bytes: v.lastIo.bytes, ops: v.lastIo.ops }
        : null,
    highIoRuns: num(v.highIoRuns) ?? 0,
    lastIoWarnAt: num(v.lastIoWarnAt),
  };
}

/** Parses Supabase's Prometheus metrics endpoint into memory and disk shares. */
export function parseResources(metrics: string, at: number = Date.now()): Resources {
  const value = (pattern: RegExp): number | null => {
    const m = metrics.match(pattern);
    return m ? Number(m[1]) : null;
  };
  const memTotal = value(/^node_memory_MemTotal_bytes\{[^}]*\}\s+(\S+)/m);
  const memAvail = value(/^node_memory_MemAvailable_bytes\{[^}]*\}\s+(\S+)/m);
  const diskSize = value(/^node_filesystem_size_bytes\{[^}]*mountpoint="\/data"[^}]*\}\s+(\S+)/m);
  const diskAvail = value(/^node_filesystem_avail_bytes\{[^}]*mountpoint="\/data"[^}]*\}\s+(\S+)/m);
  if (!memTotal || memAvail === null || !diskSize || diskAvail === null) return null;
  // The data disk's device: the one mounted on /data.
  const device = metrics.match(/^node_filesystem_size_bytes\{[^}]*device="\/dev\/([^"]+)"[^}]*mountpoint="\/data"/m)?.[1];
  let io: DiskCounters | null = null;
  if (device) {
    const counter = (name: string) =>
      value(new RegExp(`^${name}\\{[^}]*device="${device}"[^}]*\\}\\s+(\\S+)`, 'm'));
    const read = counter('node_disk_read_bytes_total');
    const written = counter('node_disk_written_bytes_total');
    const reads = counter('node_disk_reads_completed_total');
    const writes = counter('node_disk_writes_completed_total');
    if (read !== null && written !== null && reads !== null && writes !== null) {
      io = { at, bytes: read + written, ops: reads + writes };
    }
  }
  return { memoryAvailable: memAvail / memTotal, diskUsed: 1 - diskAvail / diskSize, io };
}

/** "12:19 Oslo", always in Europe/Oslo whatever the server's zone. */
export function osloTime(ms: number): string {
  const t = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Oslo',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(ms));
  return `${t} Oslo`;
}

const PROBE_LABEL: Record<ProbeName, string> = { database: 'Database (REST)', auth: 'Auth', mail: 'Mail functions (/api/mcp, Frankfurt)' };

export function composeAlert(alert: Alert, projectRef: string, now: number): { subject: string; text: string } {
  const dashboard = `https://supabase.com/dashboard/project/${projectRef}`;
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  switch (alert.kind) {
    case 'down': {
      const minutes = Math.max(1, Math.round((now - alert.since) / 60_000));
      const lines = alert.failures.map((f) => `- ${PROBE_LABEL[f.name]}: ${f.detail}`);
      return {
        subject: `${alert.repeat ? 'STILL DOWN' : 'DOWN'}: MCPEmails production Supabase is not responding`,
        text: [
          `Production Supabase has been failing since ${osloTime(alert.since)} (${minutes} min).`,
          '',
          ...lines,
          '',
          'Every check was tried twice, 5 seconds apart, with an 8 second timeout.',
          `Project health: ${dashboard}`,
          'If it stays down, restart the project from Settings > General, or ask Claude to restart it.',
          '',
          `You will get this again every 30 minutes while it lasts, and one email when it recovers.`,
        ].join('\n'),
      };
    }
    case 'recovered': {
      const minutes = Math.max(1, Math.round((now - alert.since) / 60_000));
      return {
        subject: 'RECOVERED: MCPEmails production Supabase is answering again',
        text: [
          `Production Supabase is answering again at ${osloTime(now)}.`,
          `It was down from ${osloTime(alert.since)}, about ${minutes} min.`,
          `Failed checks: ${alert.probes.map((p) => PROBE_LABEL[p]).join(', ') || 'unknown'}.`,
          '',
          `Logs: ${dashboard}/logs/explorer`,
        ].join('\n'),
      };
    }
    case 'memory':
      return {
        subject: `WARNING: MCPEmails database memory is low (${pct(alert.available)} free)`,
        text: [
          `The production database machine has had under ${pct(WARN_MEMORY_AVAILABLE)} memory free for ${WARN_MEMORY_RUNS} minutes in a row (now ${pct(alert.available)}).`,
          'This is how the 2026-12-09 outage started. Consider a larger compute size or look for a runaway query.',
          '',
          `Database report: ${dashboard}/observability/database`,
        ].join('\n'),
      };
    case 'disk':
      return {
        subject: `WARNING: MCPEmails database disk is ${pct(alert.used)} full`,
        text: [
          `The production database disk is ${pct(alert.used)} full.`,
          'Supabase grows it automatically at 90%, but only once every few hours. Prune old rows or grow the disk.',
          '',
          `Disk settings: ${dashboard}/settings/compute-and-disk`,
        ].join('\n'),
      };
    case 'io':
      return {
        subject: `WARNING: MCPEmails database disk I/O is high (${Math.round(alert.mbps)} MB/s)`,
        text: [
          `The production database has used over ${pct(WARN_IO_SHARE)} of its disk I/O baseline for ${WARN_IO_RUNS} minutes in a row.`,
          `Now: ${alert.mbps.toFixed(1)} MB/s and ${Math.round(alert.iops)} IOPS. Baseline: ${alert.baseline.mbps} MB/s and ${alert.baseline.iops} IOPS.`,
          'Above the baseline the burst budget drains, and an empty budget is what hung the database on 2026-12-09.',
          'Look for a heavy query or job, or move to a larger compute size.',
          '',
          `Database report: ${dashboard}/observability/database`,
        ].join('\n'),
      };
  }
}
