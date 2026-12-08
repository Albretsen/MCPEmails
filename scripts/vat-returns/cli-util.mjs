import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

// --key value and --flag pairs.
export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else { out[key] = next; i++; }
  }
  return out;
}

// The output holds customer ids and amounts, and this repo is public.
export function assertOutsideRepo(dir) {
  const abs = resolve(dir);
  let probeDir = abs;
  while (!existsSync(probeDir) && dirname(probeDir) !== probeDir) probeDir = dirname(probeDir);
  const r = spawnSync('git', ['-C', probeDir, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  const probe = r.status === 0 ? r.stdout.trim() : null;
  if (probe) throw new Error(`--out ${abs} is inside the git repo ${probe}; customer data must stay outside it`);
}
