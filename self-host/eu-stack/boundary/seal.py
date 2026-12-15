"""German staging only. Pipe the reviewed script to root's python3 -IB - ACTION."""
import fcntl
import hashlib
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import time

ROOT = Path("/srv/eu")
BASE = ROOT / "mail-seal"
PRIVATE = BASE / "private"
OLD = BASE / "previous"
NEW = BASE / "candidate"
GLOBAL = Path("/var/lib/systemd/credential.secret")
KEY = PRIVATE / GLOBAL.name
UNITS = Path("/etc/systemd/system")
SOCKETS = Path("/run/eu-mail-seal")
SOURCES = {"key": ROOT / "mail-oauth/key.cred", "accounts": ROOT / "mail-oauth/accounts.cred",
           "staging-b": ROOT / "mail-health/staging-b.cred"}
GROUPS = {"oauth": ("key", "accounts"), "health": ("staging-b",)}
BIND = f"{KEY}:{GLOBAL}"


def require(condition):
    if not condition:
        raise ValueError("precondition")


def run(*cmd, data=None, timeout=40):
    return subprocess.check_output(cmd, input=data if data is not None else b"",
                                   timeout=timeout, stderr=subprocess.DEVNULL)


def safe(path, mode):
    info = path.lstat()
    kind = stat.S_ISDIR if mode == 0o700 else stat.S_ISREG
    require(info.st_uid == 0 and stat.S_IMODE(info.st_mode) == mode and kind(info.st_mode))
    if mode != 0o700:
        require(info.st_nlink == 1 and info.st_size > 0)


def emit(path, body, mode=0o600):
    with path.open("xb") as handle:
        handle.write(body)
        os.fchmod(handle.fileno(), mode)
        os.fsync(handle.fileno())


def replace(path, body):
    safe(path, 0o600)
    tmp = path.with_name(path.name + ".transition")
    emit(tmp, body)
    os.replace(tmp, path)


def local(*cmd, data=None):
    # Only child processes see this bind. Never replace PID 1's host key.
    return run("unshare", "--mount", "--propagation", "private", "bash", "-ec",
               'mount --bind "$1" /var/lib/systemd; shift; exec systemd-creds "$@"',
               "sealed", PRIVATE, *cmd, data=data)


def decrypt(command, name, path):
    args = ("--newline=no", "--name=" + name, "decrypt", path, "-")
    return run("systemd-creds", *args) if command is run else local(*args)


def original(name):
    path = OLD / name
    safe(path, 0o600)
    try:
        return decrypt(local, "rollback-" + name, path)
    except subprocess.CalledProcessError:
        # Unwrapped sources only exist before finalize or on interrupted finalize.
        require(not (BASE / "finalized").exists())
        return path.read_bytes()


def verify_old(name):
    return run("systemd-creds", "--newline=no", "--name=" + name, "decrypt", "-", "-",
               data=original(name))


def finalize():
    check(True)
    for name in SOURCES:
        verify_socket(name)
        path = OLD / name
        previous = original(name)
        if previous == path.read_bytes():
            wrapped = local("--with-key=host", "--name=rollback-" + name,
                            "encrypt", "-", "-", data=previous)
            require(local("--newline=no", "--name=rollback-" + name,
                          "decrypt", "-", "-", data=wrapped) == previous)
            replace(path, wrapped)
        require(original(name) == previous and path.read_bytes() != previous)
        try:
            decrypt(run, "rollback-" + name, path)
        except subprocess.CalledProcessError:
            continue
        raise ValueError("rollback wrapper independent key check")
    if not (BASE / "finalized").exists():
        emit(BASE / "finalized", b"nested-v1\n")
    check(True)


def prepare():
    safe(GLOBAL, 0o400)
    require(not BASE.exists())
    BASE.mkdir(mode=0o700)
    for directory in [PRIVATE, OLD, NEW]:
        directory.mkdir(mode=0o700)
    local("setup")
    safe(KEY, 0o400)
    require(KEY.read_bytes() != GLOBAL.read_bytes())
    for name, source in SOURCES.items():
        safe(source, 0o600)
        emit(OLD / name, source.read_bytes())
        clear = decrypt(run, name, source)
        require(clear)
        emit(NEW / name, local("--with-key=host", "--name=" + name, "encrypt", "-", "-", data=clear))
        require(decrypt(local, name, NEW / name) == clear)
        try:
            decrypt(run, name, NEW / name)
        except subprocess.CalledProcessError:
            continue
        raise ValueError("keys not independent")


def units(name):
    stem = "eu-mail-seal-" + name
    sock = f"""[Unit]
Description=Private staging credential socket ({name})
RequiresMountsFor=/srv/eu/mail-seal
AssertPathIsMountPoint=/srv/eu

[Socket]
ListenStream={SOCKETS}/{name}.sock
Accept=yes
SocketMode=0600
DirectoryMode=0700
RemoveOnStop=yes
MaxConnections=4
"""
    service = f"""[Unit]
Description=Private staging credential reader ({name})
RequiresMountsFor=/srv/eu/mail-seal
AssertPathIsMountPoint=/srv/eu

[Service]
Type=exec
BindReadOnlyPaths={BIND}
ExecStart=/usr/bin/systemd-creds --newline=no --name={name} decrypt {SOURCES[name]} -
StandardInput=socket
StandardOutput=socket
StandardError=null
RuntimeMaxSec=15
UMask=0077
LimitCORE=0
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
PrivateDevices=yes
PrivateNetwork=yes
RestrictAddressFamilies=AF_UNIX
CapabilityBoundingSet=
"""
    return {UNITS / (stem + ".socket"): sock, UNITS / (stem + "@.service"): service}


def dropin(group):
    names = GROUPS[group]
    deps = " ".join("eu-mail-seal-" + n + ".socket" for n in names)
    loads = "".join(f"LoadCredential={n}:{SOCKETS}/{n}.sock\n" for n in names)
    # On v255 the empty encrypted assignment also clears LoadCredential=
    # declarations from 20-isolation.conf. Retain the three private TLS inputs.
    if group == "oauth":
        loads += "".join(f"LoadCredential={name}:/srv/eu/deploy/eu-state/operator-tls/{name}\n"
                         for name in ("front.crt", "front.key", "ca.crt"))
    return {UNITS / f"eu-mail-{group}@.service.d/50-seal.conf": f"""[Unit]
Requires={deps}
After={deps}
RequiresMountsFor=/srv/eu/mail-seal

[Service]
LoadCredentialEncrypted=
{loads}"""}


def managed():
    return {p: body.encode() for items in
            [*(units(n) for n in SOURCES), *(dropin(g) for g in GROUPS)]
            for p, body in items.items()}


def instance(group, suffix):
    result = run("systemctl", "list-units", "--state=active", "--plain", "--no-legend",
                 f"eu-mail-{group}@*.{suffix}").decode().splitlines()
    require(len(result) == 1)
    name = result[0].split()[0]
    require(re.fullmatch(f"eu-mail-{group}@[0-9a-f]{{40}}[.]{suffix}", name))
    return name


def verify_socket(name):
    path = SOCKETS / (name + ".sock")
    safe(SOCKETS, 0o700)
    info = path.lstat()
    require(stat.S_ISSOCK(info.st_mode) and info.st_uid == 0 and stat.S_IMODE(info.st_mode) == 0o600)
    # Compare hashed bytes inside this process. Never return credentials over SSH.
    got = run("systemd-run", "--wait", "--pipe", "--quiet", "--collect",
              "-p", f"LoadCredential={name}:{path}", "-p", "LimitCORE=0",
              "/bin/bash", "-ec", 'sha256sum <"$CREDENTIALS_DIRECTORY/$1"', "verify", name)
    expected = decrypt(local, name, SOURCES[name])
    require(expected and hashlib.sha256(expected).hexdigest().encode() == got.split()[0])


def check(active):
    for directory in [BASE, PRIVATE, OLD, NEW]:
        safe(directory, 0o700)
    safe(KEY, 0o400)
    for name, path in SOURCES.items():
        safe(path, 0o600)
        safe(OLD / name, 0o600)
        safe(NEW / name, 0o600)
        require(path.read_bytes() == ((NEW / name).read_bytes() if active else original(name)))
        require(verify_old(name) == decrypt(local, name, NEW / name))
    for path, body in managed().items():
        if active:
            require(path.read_bytes() == body)
        else:
            require(not path.exists() and not path.is_symlink())


def verify_worker_inputs(worker):
    # Load the same template and instance settings with a replacement ExecStart.
    # No application startup, refresh, grants, or network calls in this test.
    directory = Path("/run/systemd/system")
    test = directory / "eu-mail-seal-check.service"
    body = run("systemctl", "cat", worker).decode()
    require("50-seal.conf" in body and "20-isolation.conf" in body)
    body = re.sub(r"(?m)^WorkingDirectory=.*$", "WorkingDirectory=/", body)
    # Use the actual worker credential configuration, never its commands.
    require(not re.search(r"(?m)^Exec(?!Start=)", body))
    body += """
[Service]
ExecStart=
Type=oneshot
Restart=no
PrivateNetwork=yes
ExecStart=/bin/sh -ec 'for i in key accounts front.crt front.key ca.crt; do test -s "$$CREDENTIALS_DIRECTORY/$$i"; done'
"""
    emit(test, body.encode(), 0o600)
    try:
        run("systemctl", "daemon-reload")
        run("systemctl", "start", test.name)
    finally:
        test.unlink()
        run("systemctl", "daemon-reload")


def check_writer(unit):
    for _ in range(40):
        if (ROOT / "mail-oauth/run/dashboard.sock").is_socket():
            time.sleep(2)
            run("systemctl", "is-active", "--quiet", unit)
            return
        time.sleep(0.5)
    raise ValueError("worker")


def restore(worker, restart=True):
    for path, body in managed().items():
        if path.exists():
            require(path.read_bytes() == body)
            path.unlink()
    for name, path in SOURCES.items():
        replace(path, original(name))
    run("systemctl", "daemon-reload")
    for name in SOURCES:
        subprocess.run(["systemctl", "stop", "eu-mail-seal-" + name + ".socket"],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30)
    if restart:
        run("systemctl", "reset-failed", worker)
        run("systemctl", "restart", worker, timeout=95)
        check_writer(worker)


def activate(rollback=False):
    check(rollback)
    worker = instance("oauth", "service")
    timer = instance("health", "timer")
    health = timer.removesuffix(".timer") + ".service"
    run("systemctl", "stop", timer)
    try:
        require(run("systemctl", "show", "--value", "-p", "ActiveState", health).strip() == b"inactive")
        if rollback:
            restore(worker)
            return
        restart = False
        try:
            for path, body in managed().items():
                if not path.parent.exists():
                    path.parent.mkdir(mode=0o755)
                    path.parent.chmod(0o755)
                emit(path, body, 0o644)
            for name, path in SOURCES.items():
                replace(path, (NEW / name).read_bytes())
            run("systemctl", "daemon-reload")
            for name in SOURCES:
                run("systemctl", "start", "eu-mail-seal-" + name + ".socket")
                verify_socket(name)
            verify_worker_inputs(worker)
            print("PASS root-only sockets and private namespace credential checks", flush=True)
            run("systemctl", "start", health, timeout=300)
            run("systemctl", "reset-failed", worker)
            restart = True
            run("systemctl", "restart", worker, timeout=95)
            check_writer(worker)
            check(True)
        except BaseException:
            restore(worker, restart)
            print("Previous service credentials restored", flush=True)
            raise
    finally:
        run("systemctl", "start", timer)


def main(action):
    import resource
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    os.umask(0o077)
    require(os.getuid() == 0 and run("hostname").strip() == b"eu-core-staging")
    require(Path("/var/lib/cloud/data/instance-id").read_text().strip() == "180791760")
    require(run("findmnt", "-no", "SOURCE", "-T", ROOT).strip() == b"/dev/mapper/eu_stage")
    require(ROOT.stat().st_uid == 0 and not ROOT.stat().st_mode & 0o022)
    safe(GLOBAL, 0o400)
    stamp = GLOBAL.stat().st_mtime_ns
    with (ROOT / "mail-oauth/activation.lock").open("rb") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if action == "prepare":
            prepare()
            check(False)
        elif action in ("activate", "rollback"):
            activate(action == "rollback")
        elif action == "finalize":
            finalize()
        elif action == "verify":
            check(True)
            for name in SOURCES:
                verify_socket(name)
        else:
            raise ValueError("unknown command")
    require(stamp == GLOBAL.stat().st_mtime_ns)
    print("PASS", action, "with unchanged global host key")


if __name__ == "__main__":
    try:
        main(sys.argv[1])
    except Exception as exc:
        trace = exc.__traceback__
        while trace.tb_next and trace.tb_next.tb_frame.f_code.co_filename == __file__:
            trace = trace.tb_next
        raise SystemExit(f"Operation incomplete at line {trace.tb_lineno}; verify worker status") from None
