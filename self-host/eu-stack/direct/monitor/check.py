"""German staging monitor. Never emit response bodies, identifiers, or exceptions."""
import datetime as dt
import http.client
import json
import os
import re
import shutil
import socket
import ssl
import subprocess
import sys
import time
from pathlib import Path

BASE = Path('/srv/eu/deploy/eu-direct')
REPORT = Path('/srv/eu/monitor')
ADDRESS = '49.12.44.142'
HOSTS = {'eu-public-staging': '180989073', 'eu-core-staging': '180791760'}
SERVICES = 'db auth postgrest backend mcp client extract refresh storage retention jobs-worker jobs-fixture'.split()
ROUTES = [
    ('login', 'staging', '/login', 200, b'<html'),
    ('home', 'staging', '/', 200, b'<html'),
    ('client', 'app-staging', '/', 200, b'<html'),
    ('session', 'staging', '/functions/v1/client-api/session', 401, b''),
    ('boundary', 'staging', '/auth/v1/admin/users', 403, b''),
]


def cmd(*args):
    return subprocess.check_output(args, text=True, timeout=4, stderr=subprocess.DEVNULL).strip()


def web(subdomain, path, status, marker):
    host = subdomain + '.mcpemails.com'
    if {addr[-1][0] for addr in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)} != {ADDRESS}:
        return False
    conn = http.client.HTTPSConnection(host, timeout=4)
    try:
        conn.connect()
        if conn.sock.getpeername()[0] != ADDRESS:
            return False
        if ssl.cert_time_to_seconds(conn.sock.getpeercert()['notAfter']) - time.time() < 14 * 86400:
            return False
        conn.request('GET', path)
        res = conn.getresponse()
        return res.status == status and marker in res.read(32768)
    finally:
        conn.close()


def containers(errors):
    project = (BASE / 'state/project').read_text().strip()
    if not re.fullmatch('[0-9a-f]{12}', project):
        return False
    config = (BASE / 'state/acme/.rollout/live.conf').read_text()
    slot = re.search(r'set \$web http://(web(?:-green)?):3000;', config)[1]
    expected = {'eudirect' + project + '-' + s + '-1': s for s in SERVICES}
    expected.update({'eu-direct-frontend-' + s + '-1': s for s in ('front', slot)})
    rows = cmd('docker', 'inspect', '--format',
               '{{.Name}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} {{.HostConfig.RestartPolicy.Name}}',
               *expected)
    for row in rows.splitlines():
        name, status, health, restart = row.split()
        key = expected.pop(name.removeprefix('/'))
        required = key not in ('front', slot, 'jobs-fixture', 'auth', 'postgrest')
        if (status != 'running' or restart != 'unless-stopped' or
                (health != 'healthy' and (required or health != 'none'))):
            errors.add('container-' + key)
    return not expected


def timer(name):
    return (cmd('systemctl', 'is-active', name + '.timer') == 'active' and
            cmd('systemctl', 'show', '-p', 'Result', '--value', name + '.service') == 'success')


def prune_recent():
    # An hourly run may take up to 45 minutes. Allow the same warm-up after boot.
    last_exit = int(cmd('systemctl', 'show', '-p', 'ExecMainExitTimestampMonotonic',
                        '--value', 'eu-direct-prune.service'))
    started = int(cmd('systemctl', 'show', '-p', 'ActiveEnterTimestampMonotonic',
                      '--value', 'eu-direct-prune.timer'))
    return 0 <= time.monotonic() - max(last_exit, started) / 1e6 < 110 * 60


def reviews_current():
    last = int(cmd('systemctl', 'show', '-p', 'ExecMainExitTimestampMonotonic',
                   '--value', 'eu-direct-reviews.service'))
    if last <= 0 or not 0 <= time.monotonic() - last / 1e6 < 600:
        return False
    project = (BASE / 'state/project').read_text().strip()
    if not re.fullmatch('[0-9a-f]{12}', project):
        return False
    sql = ("select not exists(select from public.calendar_reviews where expires_at <= now()-interval '10 minutes') "
           "and not exists(select from public.contact_reviews where expires_at <= now()-interval '10 minutes')")
    return cmd('docker', 'exec', 'eudirect' + project + '-db-1', 'psql',
               '-XqAt', '-U', 'postgres', '-d', 'postgres', '-c', sql) == 't'


def recent(stamp):
    value = dt.datetime.strptime(stamp, '%Y%m%dT%H%M%SZ').replace(tzinfo=dt.timezone.utc)
    return -300 < time.time() - value.timestamp() < 27 * 3600


def publish(directory, errors):
    path = directory / 'status.json'
    previous = json.loads(path.read_text())['alerts'] if path.exists() else []
    now = sorted(errors)
    tmp = directory / 'status.tmp'
    tmp.write_text(json.dumps({'checked': int(time.time()), 'alerts': now}) + '\n')
    tmp.replace(path)
    if errors:
        print('<3>STAGING ALERT ' + ','.join(now) + ' See /usr/local/share/eu-direct-monitor/README.md')
    if set(previous) - errors:
        print('<5>STAGING RECOVERED ' + ','.join(sorted(set(previous) - errors)))
    return int(bool(errors))


def main():
    host = socket.gethostname()
    if host not in HOSTS or Path('/var/lib/cloud/data/instance-id').read_text().strip() != HOSTS[host]:
        return 2
    if cmd('findmnt', '-n', '-o', 'SOURCE', '-T', '/srv/eu') != '/dev/mapper/eu_stage':
        print('<3>STAGING ALERT encrypted-volume-unavailable')
        return 1
    errors = set()

    def check(label, fn):
        try:
            if fn():
                return
        except Exception:
            pass
        errors.add(label)

    for key, *args in ROUTES:
        check('https-' + key, lambda: web(*args))
    check('disk', lambda: shutil.disk_usage('/srv/eu').free > 8 * 1024**3)
    if host == 'eu-public-staging':
        check('containers', lambda: containers(errors))
        for name in ('release', 'renew', 'backup', 'prune', 'reviews'):
            check('timer-' + name, lambda: timer('eu-direct-' + name))
        check('reviews-overdue', reviews_current)
        check('prune-age', prune_recent)
        check('backup-age', lambda: recent((BASE / 'backup/last-verified').read_text().strip()))
    return publish(REPORT, errors)


if __name__ == '__main__':
    os.umask(0o077)
    sys.exit(main())
