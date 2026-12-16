"""Synthetic two-cluster cutover rehearsal. Deliberately accepts no database URLs."""
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile
import time

HERE = Path(__file__).resolve().parent
STACK = HERE.parent.parent
REPO = STACK.parent.parent
ENV = {k: os.environ[k] for k in ('HOME', 'PATH')}
TAG = 'eudrill' + secrets.token_hex(6)
EMAIL = 'eustaging@fixture.invalid'
UID = '00000000-0000-0000-0000-000000000001'
PASSWORD = secrets.token_hex(24)


def check(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def run(*cmd, data='', timeout=120):
    p = subprocess.run(cmd, input=data, capture_output=True, text=True, timeout=timeout, env=ENV)
    if p.returncode:
        # All inputs are synthetic. Still avoid printing keys or login responses.
        err = [ln for ln in p.stderr.splitlines() if 'ERROR:' in ln or 'Error response' in ln]
        raise RuntimeError(' '.join(cmd[:3]) + ' failed ' + str(err[:1])[:150])
    return p.stdout.strip()


def docker(*args, **kw):
    return run('docker', *args, **kw)


def node(code, params):
    result = docker('run', '--rm', '-i', '--pull=never', '--network=none', '--log-driver=none',
                    '--cap-drop=ALL', '--read-only', '-v', f'{REPO}/apps/web/src/lib/crypto.ts:/crypto.ts:ro',
                    'node:24-bookworm-slim', 'node', '--input-type=module', '-e', code,
                    data=json.dumps(params))
    return json.loads(result)


class Cluster:
    def __init__(self, side, root):
        self.name = TAG + side
        self.root = root / side
        self.root.mkdir()
        self.key = secrets.token_hex(32)
        (self.root / 'auth.env').touch()
        (self.root / 'worker.env').touch()
        env = dict(STATE_DIR=self.root, RUN_UID=os.getuid(), RUN_GID=os.getgid(), RELEASE=self.name,
                   NEXT_PUBLIC_APP_URL='https://rehearsal.invalid')
        for k in ('POSTGRES_PASSWORD', 'AUTH_PASSWORD', 'REST_PASSWORD', 'STORAGE_PASSWORD',
                  'JWT_SECRET', 'SERVICE_ROLE_JWT', 'NEXT_PUBLIC_SUPABASE_ANON_KEY'):
            env[k] = secrets.token_hex(32)
        (self.root / 'compose.env').write_text(''.join(f'{k}={v}\n' for k, v in env.items()))

    def dc(self, *args, **kw):
        return docker('compose', '-p', self.name, '--env-file', str(self.root / 'compose.env'),
                      '-f', str(STACK / 'direct/backend/compose.yml'), '--profile', 'migrate', *args, **kw)

    def db(self, sql):
        return self.dc('exec', '-T', 'db', 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1',
                       '-U', 'supabase_admin', '-d', 'postgres', data=sql)

    def provision(self):
        self.dc('up', '-d', '--pull', 'never', '--wait', 'db')
        check(self.db("select to_regclass('public.inboxes') is null and current_setting('cron.launch_active_jobs')='off'") == 't', 'not a fresh cluster')
        self.db((STACK / 'roles.sql').read_text())
        self.dc('up', '-d', '--pull', 'never', 'auth', 'storage-init')
        for _ in range(45):
            try:
                self.dc('exec', '-T', 'auth', 'wget', '-qO-', 'http://127.0.0.1:9999/health')
                self.dc('exec', '-T', 'storage-init', 'node', '-e', "fetch('http://127.0.0.1:5000/status').then(r=>process.exit(+!r.ok))")
                break
            except RuntimeError:
                time.sleep(1)
        else:
            raise RuntimeError('schema installers failed')
        self.dc('rm', '-fs', 'storage-init')
        scripts = sorted((REPO / 'supabase/migrations').glob('*.sql'))
        check(scripts, 'no migrations')
        self.dc('exec', '-T', 'db', 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres',
                '-d', 'postgres', data='\n'.join(f.read_text() for f in scripts))
        self.db('UPDATE cron.job SET active=false; UPDATE storage.buckets SET public=false;')
        self.dc('up', '-d', '--pull', 'never', 'postgrest')
        for service in ('auth', 'postgrest'):
            docker('network', 'connect', '--alias', self.name + service, TAG, self.dc('ps', '-q', service))
        check(docker('network', 'inspect', self.name + '_core', '--format', '{{.Internal}}') == 'true', 'nonprivate cluster')
        print(self.name[-1], len(scripts), 'migrations applied, no public listeners, cron off', flush=True)


def main():
    check(socket.gethostname() == 'eu-public-staging' and os.getuid() == 1000 and
          Path('/var/lib/cloud/data/instance-id').read_text().strip() == '180989073', 'wrong host')
    check(run('findmnt', '-n', '-o', 'SOURCE', '-T', ENV['HOME']) == '/dev/mapper/eu_stage', 'encrypted staging only')
    os.umask(0o077)
    with tempfile.TemporaryDirectory(dir=ENV['HOME']) as directory:
        root = Path(directory)
        a, b = Cluster('a', root), Cluster('b', root)
        docker('network', 'create', '--internal', TAG)
        try:
            a.provision()
            b.provision()
            exercise(a, b, root)
        finally:
            try:
                docker('rm', '-f', TAG)
            finally:
                for side in (a, b):
                    side.dc('down', '--volumes', '--timeout', '3')
                docker('network', 'rm', TAG)
                print('Removed isolated containers, networks and database volumes', flush=True)


# Every cryptographic operation uses the deployed app code, in a separate process
# so that the module's cached key cannot leak across the simulated environments.
def crypt(side, op, values):
    return node("""
        import fs from 'node:fs';
        import { encryptToken, decryptToken } from '/crypto.ts';
        const {key, op, values} = JSON.parse(fs.readFileSync(0, 'utf8'));
        process.env.ENCRYPTION_KEY = key;
        const fn = op === 'enc' ? encryptToken : decryptToken;
        console.log(JSON.stringify(values.map(v => v === null ? null : fn(v))));
    """, dict(key=side.key, op=op, values=values))


def credentials(side):
    return json.loads(side.db("""
        select json_agg(v order by v[1]) from (
          select array[provider, oauth_access_token, oauth_refresh_token, imap_password] v
          from public.inboxes
        ) x;
    """))


def read(side, rows):
    return crypt(side, 'dec', [x for row in rows for x in row[1:]])


def seed(side):
    side.db('\\set pass ' + PASSWORD + '\n' + (STACK / 'seed.sql').read_text())
    raw = [None if (i < 9 and i % 3 == 2) or i in (9, 10)
           else 'fixture-' + secrets.token_hex(24) for i in range(12)]
    sealed = crypt(side, 'enc', raw)
    for idx, name in enumerate(('gmail', 'outlook', 'fastmail', 'imap')):
        fields = ','.join('NULL' if s is None else "'" + s + "'" for s in sealed[3*idx:3*idx+3])
        side.db(f"""insert into public.inboxes
            (workspace_id,provider,email_address,oauth_access_token,oauth_refresh_token,imap_password,status)
            values ('{UID}','{name}','{name}@fixture.invalid',{fields},'active')""")
    rows = credentials(side)
    check(sorted(x for x in read(side, rows) if x) == sorted(x for x in raw if x), 'seed mismatch')


TABLES = ('auth.users', 'auth.identities', 'public.users', 'public.workspaces',
          'public.workspace_members', 'public.inboxes')


def fingerprint(side):
    return [side.db("select count(*) || ':' || md5(string_agg(to_jsonb(t)::text,'' order by to_jsonb(t)::text)) from "
                    + table + " t") for table in TABLES]


def copy(source, dest):
    before = fingerprint(source)
    check(all(x.startswith('1:') for x in before[:-1]) and before[-1].startswith('4:'), 'unexpected fixture')
    payload = source.dc('exec', '-T', 'db', 'pg_dump', '-U', 'supabase_admin', '-d', 'postgres',
                        '--data-only', '--no-owner', '--no-privileges',
                        *('--table=' + t for t in TABLES))
    dest.db('BEGIN; SET LOCAL session_replication_role=replica;\n' + payload + '\nCOMMIT;')
    check(before == fingerprint(dest), 'logical migration fingerprint')
    print('All six tables match, including encrypted values and timestamps', flush=True)


def rekey(source, dest):
    old = credentials(source)
    plain = read(source, old)
    check(len(plain) == 12 and sum(x is not None for x in plain) == 7, 'missing provider credentials')
    try:
        read(dest, old)
    except RuntimeError:
        pass
    else:
        raise RuntimeError('wrong encryption key accepted')
    new = crypt(dest, 'enc', plain)
    sql = 'BEGIN;\n'
    for idx, row in enumerate(old):
        check(row[0] in {'gmail', 'outlook', 'fastmail', 'imap'}, 'unexpected provider')
        fields = ','.join('NULL' if s is None else "'" + s + "'" for s in new[3*idx:3*idx+3])
        sql += f"""update public.inboxes
           set (oauth_access_token,oauth_refresh_token,imap_password)=({fields})
           where provider='{row[0]}' and workspace_id='{UID}';\n"""
    dest.db(sql + 'COMMIT;')
    stored = credentials(dest)
    check(read(dest, stored) == plain and stored != old, 'failed rewrap')
    print('Rewrapped seven provider fields using production crypto, wrong key rejected', flush=True)


def route(root, side):
    # No published ports or resolution outside the isolated network.
    body = 'return 503;' if side is None else f"""
       location /auth/ {{ proxy_pass http://{side.name}auth:9999/; }}
       location /rest/ {{ proxy_pass http://{side.name}postgrest:3000/; }}
    """
    (root / 'proxy/nginx.conf').write_text('events {} http { access_log off; server { listen 8080; ' + body + ' } }')
    if side is None and not docker('ps', '-q', '--filter', 'name=^/' + TAG + '$'):
        docker('run', '-d', '--name', TAG, '--pull=never', '--network', TAG, '--log-driver=none',
               '--read-only', '--tmpfs', '/var/cache/nginx', '--tmpfs', '/var/run',
               '-v', str(root / 'proxy') + ':/drill:ro', '--entrypoint', 'nginx',
               'nginx:1.28-alpine', '-c', '/drill/nginx.conf', '-g', 'daemon off;')
    else:
        docker('exec', TAG, 'nginx', '-c', '/drill/nginx.conf', '-t')
        docker('exec', TAG, 'nginx', '-c', '/drill/nginx.conf', '-s', 'reload')
    time.sleep(.5)


def probe(side, expected=None, previous=None):
    code = """
    import fs from 'node:fs';
    const {base, email, password, expected, previous} = JSON.parse(fs.readFileSync(0,'utf8'));
    const login = await fetch(base+'/auth/token?grant_type=password', {
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password})});
    const rest = token => fetch(base+'/rest/workspaces?select=display_name', {
      headers:{authorization:'Bearer '+token}});
    if (!expected) {
      if (login.status!==503 || (await rest('blocked')).status!==503) process.exit(2);
      console.log('null');
    } else {
      if(!login.ok) process.exit(3);
      const {access_token} = await login.json();
      const res = await rest(access_token);
      if(!res.ok) process.exit(4);
      const list = await res.json();
      if(list.length!==1 || list[0].display_name!==expected) process.exit(5);
      if(previous && (await rest(previous)).status!==401) process.exit(6);
      console.log(JSON.stringify(access_token));
    }
    """
    return json.loads(docker('run', '--rm', '-i', '--pull=never', '--network', TAG, '--log-driver=none',
                             '--read-only', '--cap-drop=ALL', 'node:24-bookworm-slim', 'node',
                             '--input-type=module', '-e', code, data=json.dumps(dict(
                                 base='http://' + TAG + ':8080', email=EMAIL, password=PASSWORD,
                                 expected=expected, previous=previous))))


def exercise(a, b, root):
    seed(a)
    (root / 'proxy').mkdir()
    route(root, None)
    probe(None)
    route(root, a)
    original = probe(a, 'Synthetic EU workspace')
    started = time.monotonic()
    route(root, None)
    probe(None)
    copy(a, b)
    rekey(a, b)
    b.db("update public.workspaces set display_name='German candidate'")
    route(root, b)
    candidate = probe(b, 'German candidate', original)
    print('Cutover passed including old JWT rejection, fence %.1f s' % (time.monotonic() - started))
    # A replacement refresh token must survive rollback. Simulate it locally.
    replacement = crypt(b, 'enc', ['fixture-' + secrets.token_hex(24)])[0]
    b.db(f"update public.inboxes set oauth_refresh_token='{replacement}' where provider='fastmail'")
    b.db("update public.workspaces set display_name='Post-switch edit'")
    started = time.monotonic()
    route(root, None)
    probe(None)
    rekey(b, a)
    change = b.db('select display_name from public.workspaces')
    check(change == 'Post-switch edit', 'missing target edit')
    a.db(f"update public.workspaces set display_name='{change}'")
    route(root, a)
    probe(a, change, candidate)
    print('Rollback passed including post-switch edit and rotated credential, fence %.1f s' % (time.monotonic() - started))


if __name__ == '__main__':
    main()
