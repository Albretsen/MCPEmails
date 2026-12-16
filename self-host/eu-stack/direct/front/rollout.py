"""Switch the German staging sites together without stopping their TLS listener."""
import fcntl
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

STATE = Path(os.environ["STATE"])
ROOT = STATE / "acme/.rollout"
LIVE = ROOT / "live.conf"
BACKUP = ROOT / "previous.conf"
FRONT = "eu-direct-frontend-front-1"
BOOT = Path("bootstrap.conf").read_text()
MOUNT = "/etc/nginx/nginx.conf"


def run(*args):
    return subprocess.check_output(args, text=True)


def proxy(*args):
    return run("docker", "exec", FRONT, *args)


def atomic(path, text):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(text)
    tmp.replace(path)


def slot(config):
    matches = re.findall(r"set \$web http://(web(?:-green)?):3000;", config)
    if len(matches) != 1:
        raise ValueError("Expected one staging web target")
    return matches[0]


def render(target):
    text = Path("nginx.conf").read_text()
    if slot(text) != "web" or text.count("root /www;") != 1:
        raise ValueError("Unexpected staging template")
    return (text.replace("http://web:3000", f"http://{target}:3000")
            .replace("root /www;", f"root /acme/.rollout/{target};")
            .replace("http {", "http {\n  server { listen 127.0.0.1:8099; return 200 " + target + "; }", 1))


def warm(target):
    # Match the real HTTPS forwarding headers. Reject redirects and error pages.
    probe = """
const http = require('node:http');
const host = 'staging.mcpemails.com';
for (const path of ['/', '/login']) {
  http.get({hostname:'127.0.0.1',port:3000,path,headers:{host,
    'x-forwarded-host':host,'x-forwarded-proto':'https','x-forwarded-port':'443'}},
    res => {
      let page = '';
      res.on('data', data => page += data);
      res.on('end', () => {
        if (res.statusCode !== 200 || !page.includes('<html')) process.exit(1);
      });
    }).on('error', () => process.exit(1)).setTimeout(5000, () => process.exit(1));
}
"""
    for _ in range(30):
        try:
            run("docker", "compose", "exec", "-T", target, "node", "-e", probe)
            return
        except subprocess.CalledProcessError:
            time.sleep(1)
    raise RuntimeError("Candidate did not become ready")


def assets(target):
    # Only copy the static client from the image, never a running web container.
    cid = run("docker", "create", "--network=none", "eu-direct-front:trial").strip()
    path = ROOT / target
    try:
        if path.exists():
            shutil.rmtree(path)
        run("docker", "cp", cid + ":/www", str(path))
        if not (path / "index.html").stat().st_size or any(p.is_symlink() for p in path.rglob("*")):
            raise RuntimeError("Invalid client bundle")
    finally:
        run("docker", "rm", cid)


def reload_proxy(config):
    atomic(ROOT / "candidate.conf", config)
    proxy("nginx", "-t", "-c", "/acme/.rollout/candidate.conf")
    atomic(LIVE, config)
    proxy("nginx", "-s", "reload")
    # A successful signal alone does not prove a new worker accepted traffic.
    if "listen 127.0.0.1:8099;" in config:
        for _ in range(50):
            try:
                if proxy("wget", "-qO-", "http://127.0.0.1:8099/") == slot(config):
                    return
            except subprocess.CalledProcessError:
                pass
            time.sleep(.2)
        raise RuntimeError("Proxy did not switch to the ready slot")


def start():
    existing = bool(run("docker", "ps", "-aq", "--filter", "name=^/" + FRONT + "$").strip())
    if existing:
        if proxy("cat", MOUNT) != BOOT:
            raise RuntimeError("Migrate the existing proxy bind before deploying")
        old = LIVE.read_text()
        target = "web-green" if slot(old) == "web" else "web"
        if "worker process is shutting down" in proxy("ps"):
            raise RuntimeError("Previous requests still draining")
    else:
        if LIVE.exists():
            raise RuntimeError("Restore the missing front container before deploying")
        target = "web"
    config = render(target)
    run("docker", "compose", "up", "-d", "--no-deps", "--force-recreate", target)
    warm(target)
    assets(target)
    if not existing:
        atomic(LIVE, config)
        run("docker", "compose", "up", "-d", "--no-deps", "front")
        return
    atomic(BACKUP, old)
    try:
        reload_proxy(config)
    except BaseException:
        reload_proxy(old)
        raise
    print("Ready and serving:", target)


if __name__ == "__main__":
    if os.uname().nodename != "eu-public-staging" or STATE != Path("/srv/eu/deploy/eu-direct/state"):
        raise RuntimeError("German staging only")
    ROOT.mkdir(mode=0o700, exist_ok=True)
    with (ROOT / "lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if sys.argv[1] == "start":
            start()
        elif sys.argv[1] == "rollback":
            previous = BACKUP.read_text()
            warm(slot(previous))
            reload_proxy(previous)
        else:
            raise ValueError("Unknown operation")
