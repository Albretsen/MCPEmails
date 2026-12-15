// One process owns the directory (operator service holds an exclusive lock).
// Persist only the refresh credential, identity binding and verification state.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import {
  closeSync, fsyncSync, lstatSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { createFlow, providerSpec, rotateGrant } from '../live/verify.mjs';

function check(value) {
  if (!value) throw Error('Private account configuration or storage invalid');
}

// Version 1 readers require two truthy strings even for a skipped grant.
// These fixed sentinels keep rollback safe without preserving any credential.
const reconnect = Object.freeze({
  status: 'reconnect', subject: '[removed]', refreshToken: '[removed]', verifiedAt: null,
});

function vault(directory, key, config) {
  const { provider, email, clientId, personalDesktop } = config;
  const path = join(directory, provider + '.grant');
  const binding = Buffer.from(JSON.stringify(['eu-operator-v1', provider, email.toLowerCase(), clientId, !!personalDesktop]));
  const syncDirectory = () => {
    const fd = openSync(directory, 'r');
    try { fsyncSync(fd); } finally { closeSync(fd); }
  };
  return {
    load() {
      const stat = lstatSync(path, { throwIfNoEntry: false });
      if (!stat) return null;
      check(stat.isFile() && stat.uid === process.getuid() && (stat.mode & 0o077) === 0);
      const bytes = readFileSync(path);
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      decipher.setAAD(binding);
      decipher.setAuthTag(bytes.subarray(12, 28));
      const value = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
      check(value?.subject && value.refreshToken && ['connected', 'error', 'reconnect'].includes(value.status));
      return value;
    },
    save(value) {
      if (!value) {
        rmSync(path, { force: true });
        syncDirectory();
        return;
      }
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(binding);
      const encrypted = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
      const tmp = path + '.' + randomBytes(12).toString('hex');
      try {
        writeFileSync(tmp, Buffer.concat([iv, cipher.getAuthTag(), encrypted]), { flag: 'wx', mode: 0o600, flush: true });
        renameSync(tmp, path);
        syncDirectory();
      } finally {
        rmSync(tmp, { force: true });
      }
    },
  };
}

function checkedKey(directory, key) {
  check(isAbsolute(directory));
  const stat = lstatSync(directory);
  check(stat.isDirectory() && stat.uid === process.getuid() && (stat.mode & 0o077) === 0);
  if (typeof key === 'string' && /^[a-f0-9]{64}$/i.test(key)) key = Buffer.from(key, 'hex');
  check(Buffer.isBuffer(key) && key.length === 32);
  return key;
}

// Operator-only entry point. Never expose this via the dashboard or worker.
// The pin must match the addressed, authenticated file and fixed test project.
export async function revokeStagingGoogle({ directory, key, accounts, pin, send = fetch }) {
  key = checkedKey(directory, key);
  const allowed = accounts.filter(config => config.provider === 'gmail');
  check(allowed.length === 1);
  const config = allowed[0];
  providerSpec(config);
  check(config.loopbackCallback === true && config.email === pin &&
    /^159776813561-uh8p[a-z0-9]+[.]apps[.]googleusercontent[.]com$/.test(config.clientId));
  const grant = vault(directory, key, config).load();
  check(grant?.status === 'connected');
  const response = await send('https://oauth2.googleapis.com/revoke', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({ token: grant.refreshToken }),
  });
  check(response.status === 200);
}

export function openAccounts({ directory, key, accounts, send = fetch, now = Date.now }) {
  key = checkedKey(directory, key);
  check(Array.isArray(accounts) && accounts.length > 0);
  const records = new Map();
  const timestamp = () => new Date(now()).toISOString();
  for (const input of accounts) {
    const config = Object.freeze({ ...input });
    providerSpec(config);
    const { provider, email } = config;
    check(!records.has(provider));
    // The service lock excludes active writers. An interrupted pre-rename
    // write is never replayed or left behind after a later disconnect.
    const temporary = new RegExp('^' + provider + '[.]grant[.][a-f0-9]{24}$');
    for (const name of readdirSync(directory)) {
      if (temporary.test(name)) rmSync(join(directory, name));
    }
    const file = vault(directory, key, config);
    let initial = file.load();
    if (initial?.status === 'reconnect' &&
        (initial.refreshToken !== reconnect.refreshToken || initial.subject !== reconnect.subject)) {
      // The previous worker retained rejected tokens indefinitely.
      file.save(reconnect);
      initial = reconnect;
    }
    let status = initial?.status ?? 'disconnected';
    let verifiedAt = initial?.verifiedAt ?? null;
    let generation = 0;
    let pending = Promise.resolve();
    const row = () => ({ provider, email, status, verifiedAt });
    function commit(value) {
      try { file.save(value); } catch {
        status = 'error';
        throw Error('Private grant persistence failed');
      }
      status = value?.status ?? 'disconnected';
      verifiedAt = value?.verifiedAt ?? null;
      return row();
    }
    // Manual and scheduled refreshes always reload the latest encrypted
    // credential inside the queue. A revoked grant needs new consent.
    function serial(action) {
      const run = pending.then(action);
      pending = run.catch(() => { status = 'error'; });
      return run;
    }
    records.set(provider, {
      row,
      flow(report) {
        const ticket = ++generation;
        const route = createFlow(config, send, now, report, grant => {
          check(ticket === generation);
          return commit({ ...grant, status: 'connected', verifiedAt: timestamp() });
        });
        return request => {
          if (!request.url.startsWith('/auth/' + provider + '/callback?')) return route(request);
          return serial(() => ticket === generation ? route(request) : [403]);
        };
      },
      disconnect() {
        ++generation; // invalidate callbacks even if provider requests are already in flight
        return serial(() => commit(null));
      },
      refresh() {
        return serial(async () => {
          const saved = file.load();
          if (!saved) {
            status = 'disconnected';
            verifiedAt = null;
            return row();
          }
          if (saved.status === 'reconnect') return row();
          const outcome = await rotateGrant(config, saved, refreshToken => {
            saved.refreshToken = refreshToken;
            // Crash before re-verification must not claim a successful refresh.
            commit({ ...saved, status: 'error' });
          }, send);
          if (outcome === 'reconnect') return commit(reconnect);
          return commit({
            ...saved, status: outcome,
            verifiedAt: outcome === 'connected' ? timestamp() : saved.verifiedAt,
          });
        });
      },
    });
  }
  function account(provider) {
    const record = records.get(provider);
    check(record);
    return record;
  }
  let timer;
  return {
    list: () => Array.from(records.values(), item => item.row()),
    createFlow: (provider, report) => account(provider).flow(report),
    disconnect: provider => account(provider).disconnect(),
    refresh: provider => account(provider).refresh(),
    startWorker() {
      check(!timer);
      const run = () => Promise.allSettled(Array.from(records.values(), item => item.refresh()));
      void run();
      timer = setInterval(run, 60 * 60 * 1000);
      timer.unref();
      return () => { clearInterval(timer); timer = undefined; };
    },
  };
}
