// Keeps the build in the stores apart from the one being worked on. A store
// build must come from a clean, tagged commit with numbers nobody has used.
//   node scripts/check-release.mjs            versions only (CI)
//   node scripts/check-release.mjs --store    also needs MOBILE_BUILD_NUMBER and the tag
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const parts = version => {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Version must look like 1.2.3: ' + version);
  return version.split('.').map(Number);
};
export function compare(a, b) {
  const [x, y] = [parts(a), parts(b)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}
export const tagName = (version, build) => 'mobile-v' + version + '-' + build;

export function releaseProblem({ app, pkg, releases, store }) {
  if (app !== pkg) return 'app.json (' + app + ') and package.json (' + pkg + ') differ.';
  const last = releases.reduce((a, b) => b.build > a.build ? b : a);
  if (compare(app, last.version) < 0) return 'Version ' + app + ' is older than the submitted ' + last.version + '.';
  if (!store) return;
  const { build, tags, dirty } = store;
  if (!Number.isSafeInteger(build) || build <= last.build) return 'Build number must be higher than ' + last.build + '.';
  if (dirty) return 'Commit or remove local changes first.';
  if (!tags.includes(tagName(app, build))) return 'Tag this exact commit ' + tagName(app, build) + ' first.';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = name => JSON.parse(readFileSync(new URL('../' + name, import.meta.url), 'utf8'));
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  const app = read('app.json').expo.version;
  const problem = releaseProblem({
    app, pkg: read('package.json').version, releases: read('releases.json'),
    store: process.argv.includes('--store') ? {
      build: Number(process.env.MOBILE_BUILD_NUMBER), dirty: !!git('status', '--porcelain'),
      tags: git('tag', '--points-at', 'HEAD').split('\n'),
    } : undefined,
  });
  if (problem) { console.error(problem); process.exit(1); }
  console.log('Release check passed for ' + app);
}
