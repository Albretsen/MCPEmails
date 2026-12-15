import { readFileSync } from 'node:fs';
import { hostname, userInfo } from 'node:os';
import { join } from 'node:path';
import { revokeStagingGoogle } from './accounts.mjs';

async function main() {
  if (process.argv.length !== 3 || process.argv[2] !== '--revoke-staging-google' ||
      hostname() !== 'eu-core-staging' || userInfo().username !== 'eu-grants' ||
      process.stdin.isTTY || process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0' ||
      !/^\/srv\/eu\/mail-oauth\/[0-9a-f]{40}$/.test(process.cwd())) throw Error();
  const read = name => readFileSync(join(process.env.CREDENTIALS_DIRECTORY, name), 'utf8').trim();
  const pin = readFileSync(0, 'utf8').replace(/\r?\n$/, '');
  await revokeStagingGoogle({
    directory: '/srv/eu/mail-oauth/state', key: read('key'),
    accounts: JSON.parse(read('accounts')), pin,
  });
  console.log('Google accepted the staging revocation request. Verify with a worker refresh.');
}
main().catch(() => {
  console.error('Staging revocation unconfirmed.');
  process.exitCode = 1;
});
