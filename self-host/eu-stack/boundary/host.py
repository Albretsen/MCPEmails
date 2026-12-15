"""Read-only private German staging inventory. Prints checks and counts only."""

import datetime as dt
import json
import hashlib
import pwd
import grp
import os
from pathlib import Path
import re
import stat
import subprocess

BASE = Path("/srv/eu")
DEPLOY = BASE / "deploy"
OAUTH = BASE / "mail-oauth"
BACKUP = DEPLOY / ".config/eu-backup"
MAPPER = "/dev/mapper/eu_stage"


def query(*args):
    return subprocess.check_output(args, stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                   text=True, timeout=30).strip()


def encrypted(path):
    return query("findmnt", "-n", "-o", "SOURCE", "-T", str(path)).split("[")[0] == MAPPER


def private(path, owner="root", mode=0o600):
    try:
        meta = path.lstat()
    except FileNotFoundError:
        return False
    return (stat.S_ISREG(meta.st_mode) and path.owner() == owner
            and stat.S_IMODE(meta.st_mode) == mode and meta.st_size > 0)


def properties(unit, *fields):
    text = query("systemctl", "show", "--property=" + ",".join(fields), unit)
    return dict(line.split("=", 1) for line in text.splitlines())


def check_unit(unit, credential_count):
    data = properties(unit, "ActiveState", "User", "Result", "ProtectSystem", "NoNewPrivileges",
                      "LimitCORE", "NRestarts", "FragmentPath", "ExecMainExitTimestamp")
    template = Path(data["FragmentPath"]).read_text().splitlines()
    return {
        "active": data["ActiveState"] == "active",
        "last_execution_ok": data["Result"] == "success" and bool(data["ExecMainExitTimestamp"]),
        "restarts": int(data["NRestarts"]),
        "unprivileged_service_flags": data["User"] != "root" and bool(data["User"])
        and data["ProtectSystem"] == "strict" and data["NoNewPrivileges"] == "yes",
        "core_limit_zero": data["LimitCORE"] == "0",
        "encrypted_credentials_declared": sum(line.startswith("LoadCredentialEncrypted=")
                                              for line in template) == credential_count,
    }


def timer(unit):
    props = properties(unit, "ActiveState", "UnitFileState", "LastTriggerUSec", "NextElapseUSecRealtime")
    return (props["ActiveState"] == "active" and props["UnitFileState"] == "enabled"
            and bool(props["LastTriggerUSec"]) and bool(props["NextElapseUSecRealtime"]))


def instance(prefix, suffix):
    rows = query("systemctl", "list-units", "--no-pager", "--no-legend", "--plain",
                 "--state=active", prefix + "@*." + suffix).splitlines()
    ids = [row.split()[0] for row in rows]
    if len(ids) != 1 or not re.fullmatch(prefix + r"@[0-9a-f]{40}\." + suffix, ids[0]):
        raise ValueError("service instance")
    return ids[0]


def age_hours(stamp, now):
    match = re.fullmatch(r"eu-([0-9]{10})", stamp)
    if not match or int(match[1]) > now:
        raise ValueError("backup marker")
    return (now - int(match[1])) / 3600


def classify(message):
    if message in {"Private mailbox worker started", "PASS EU staging IMAP read and attachment digest",
                   "PASS EU staging SMTP authentication and QUIT"}:
        return "worker_success"
    if re.fullmatch(r"eu-[0-9]{10} encrypted, signed and read back successfully", message):
        return "archive_readback"
    if re.fullmatch(r"eu-[0-9]{10} signature and encrypted bytes match", message):
        return "archive_reverified"
    if re.fullmatch(r"Expired (pending-)?eu-[0-9]{10}", message):
        return "archive_removed"
    return "other"


def logs(private_namespace=False):
    # Never echo journal messages, including unmapped diagnostics and exceptions.
    result = dict(worker_success=0, archive_readback=0, archive_reverified=0, archive_removed=0, other=0)
    records = query("journalctl", *(["--namespace=eu-private"] if private_namespace else []),
                    "--since=48 hours ago", "--quiet", "--no-pager",
                    "--output=json", "--output-fields=_PID,MESSAGE",
                    "-u", "eu-offsite@*.service", "-u", "eu-mail-health@*.service",
                    "-u", "eu-mail-oauth@*.service")
    for line in records.splitlines():
        record = json.loads(line)
        if record.get("_PID") == "1":
            continue
        msg = record.get("MESSAGE")
        result[classify(msg) if isinstance(msg, str) else "other"] += 1
    return result


def containers():
    ids = query("docker", "ps", "-q").splitlines()
    if not ids:
        raise ValueError("no containers")
    def inspect(template):
        return query("docker", "inspect", "--format", template, *ids).splitlines()
    drivers = inspect("{{.HostConfig.LogConfig.Type}}")
    paths = [Path(p) for p in inspect("{{range .Mounts}}{{println .Source}}{{end}}") if p]
    configs = [p for p in paths if p.suffix == ".conf"]
    return {
        "running": len(ids),
        "logging_disabled": drivers.count("none"),
        "mounts": len(paths),
        "on_encrypted_volume": sum(encrypted(p) for p in paths),
        "nginx_access_logs_off": len(configs) >= 3 and all(
            re.search(r"(?m)^\s*access_log off;", p.read_text()) for p in configs),
        "docker_root_encrypted": encrypted(query("docker", "info", "--format", "{{.DockerRootDir}}")),
        "containerd_encrypted": encrypted("/var/lib/containerd"),
    }


def worker_checks(status, unit):
    uid = int(re.search(r"(?m)^Uid:\s+\d+\s+(\d+)", status)[1])
    gid = int(re.search(r"(?m)^Gid:\s+\d+\s+(\d+)", status)[1])
    groups = {int(g) for g in re.search(r"(?m)^Groups:(.*)$", status)[1].split()} | {gid}
    user = pwd.getpwuid(uid).pw_name
    props = properties(unit, "User", "DropInPaths")
    if user not in ("deploy", "eu-grants") or props["User"] != user:
        raise ValueError("unexpected grant account")
    dedicated = user == "eu-grants"
    deploy_gid = grp.getgrnam("deploy").gr_gid
    def matches(path, kind, mode):
        st = path.lstat()
        return (kind(st.st_mode) and stat.S_IMODE(st.st_mode) == mode and
                st.st_uid == uid and st.st_gid == deploy_gid)
    return user, {
        "dedicated_uid": dedicated,
        "primary_group_deploy": gid == deploy_gid,
        "instance_override": (unit + ".d/") in props["DropInPaths"],
        "docker_group": Path("/run/docker.sock").stat().st_gid in groups,
        "run_directory_mode_and_owner": matches(OAUTH / "run", stat.S_ISDIR, 0o710 if dedicated else 0o700),
        "dashboard_socket_mode_and_owner": matches(OAUTH / "run/dashboard.sock", stat.S_ISSOCK,
                                                  0o660 if dedicated else 0o600),
    }


def sealed_credentials():
    base = BASE / "mail-seal"
    if not base.exists():
        return {"scoped_key_installed": False}
    key = base / "private/credential.secret"
    names = ("key", "accounts", "staging-b")
    units = Path("/etc/systemd/system")
    private_socket = True
    scoped = True
    wired = True
    for name in names:
        socket = Path("/run/eu-mail-seal") / (name + ".sock")
        unit = "eu-mail-seal-" + name + ".socket"
        active = properties(unit, "ActiveState")["ActiveState"] == "active"
        private_socket &= (active and socket.is_socket() and socket.owner() == "root" and
                           stat.S_IMODE(socket.lstat().st_mode) == 0o600)
        reader = units / ("eu-mail-seal-" + name + "@.service")
        scoped &= (reader.exists() and
                   f"BindReadOnlyPaths={key}:/var/lib/systemd/credential.secret" in reader.read_text())
        group = "health" if name == "staging-b" else "oauth"
        dropin = units / f"eu-mail-{group}@.service.d/50-seal.conf"
        wired &= (dropin.exists() and f"LoadCredential={name}:{socket}" in dropin.read_text())
    return {
        "scoped_key_installed": private(key, mode=0o400) and encrypted(key),
        "root_only_sockets_active": private_socket,
        "readers_use_scoped_key": scoped,
        "worker_templates_use_sockets": wired,
        "rollback_wrap_recorded": (base / "finalized").is_file() and all(
            private(base / "previous" / name) for name in names),
    }


def audit():
    if (os.getuid() or query("hostname") != "eu-core-staging"
            or Path("/var/lib/cloud/data/instance-id").read_text().strip() != "180791760"):
        raise ValueError("wrong target")
    if not encrypted(BASE) or not re.search(r"type:\s+LUKS2", query("cryptsetup", "status", "eu_stage")):
        raise ValueError("wrong mount")
    now = dt.datetime.now(dt.timezone.utc)
    oauth = instance("eu-mail-oauth", "service")
    health = instance("eu-mail-health", "timer")
    pid = properties(oauth, "MainPID")["MainPID"]
    status = Path("/proc", pid, "status").read_text()
    owner, runtime = worker_checks(status, oauth)
    oauth_checks = check_unit(oauth, 2)
    del oauth_checks["last_execution_ok"]
    oauth_checks.update(runtime)
    oauth_checks.update(
        no_effective_caps=bool(re.search(r"(?m)^CapEff:\s+0+$", status)),
        credential_tmpfs=query("findmnt", "-N", pid, "-n", "-o", "FSTYPE", "-T",
                              "/run/credentials/" + oauth + "/key") in ("tmpfs", "ramfs"),
    )
    host_key = Path("/var/lib/systemd/credential.secret")
    grants = OAUTH / "state"
    creds = [BASE / "mail-health/staging-b.cred", OAUTH / "key.cred", OAUTH / "accounts.cred"]
    swap = query("swapon", "--noheadings", "--show=NAME").splitlines()
    age = age_hours((BACKUP / "last-verified").read_text().strip(), now.timestamp())
    namespace = properties("systemd-journald@eu-private.service", "ActiveState")["ActiveState"] == "active"
    monitored = [oauth, health.removesuffix(".timer") + ".service",
                 "eu-offsite@backup.service", "eu-offsite@prune.service"]
    return {
        "utc": now.isoformat(timespec="seconds"), "expected_host_and_luks2": True,
        "all_swap_on_luks": all(encrypted(p) for p in swap),
        "containers": containers(),
        "systemd": {
            **sealed_credentials(),
            "host_key_0400": private(host_key, mode=0o400),
            "host_key_on_luks": encrypted(host_key),
            "encrypted_credentials_0600_on_luks": all(private(p) and encrypted(p) for p in creds),
            "tpm_device_present": Path("/dev/tpmrm0").exists(),
        },
        "oauth": oauth_checks,
        "grants": {
            "directory_private": stat.S_IMODE(grants.lstat().st_mode) == 0o700
            and grants.owner() == owner and not grants.is_symlink(),
            "both_grants_0600_on_luks": all(private(p, owner) and encrypted(p)
                for p in [grants / "gmail.grant", grants / "outlook.grant"]),
            "other_entries": sum(p.name not in ("gmail.grant", "outlook.grant") for p in grants.iterdir()),
        },
        "health": check_unit(health.removesuffix(".timer") + ".service", 1),
        "health_timer": timer(health),
        "diagnostics": {
            "journal_upload_active": properties("systemd-journal-upload.service", "ActiveState")["ActiveState"] == "active",
            "rsyslog_active": properties("rsyslog.service", "ActiveState")["ActiveState"] == "active",
            "journal_on_luks": encrypted("/var/log/journal"),
            "tmp_on_luks": encrypted("/tmp"),
            "crash_dir_on_luks": encrypted("/var/crash"),
            "apport_active": properties("apport.service", "ActiveState")["ActiveState"] == "active",
            "crash_reports": len(list(Path("/var/crash").glob("*.crash"))),
            "private_journal_active": namespace,
            "monitored_services_configured": all(
                properties(unit, "LogNamespace")["LogNamespace"] == "eu-private" for unit in monitored),
            "worker_and_backup_events_48h": logs(namespace),
        },
        "recovery": {
            "reviewed_scripts": all(
                hashlib.sha256((DEPLOY / "eu-release/self-host/eu-stack/recovery" / name).read_bytes()).hexdigest() == digest
                for name, digest in {
                    "offsite": "dd03af971692c962a48ecd020d90e48025c5da74a1f228558b2e30bd84b39a90",
                    "prove": "4824837eafae4cc041e19164b3a945de9fa7b96f3aed06386605cb899561b7b8",
                    "postgres.sh": "a7c15acebb8e58004d534fddfc7484d2c7d065cc49d22a797003d15e5b57b83d",
                }.items()),
            "backup_timer": timer("eu-offsite@backup.timer"),
            "prune_timer": timer("eu-offsite@prune.timer"),
            "prune_last_run_ok": check_unit("eu-offsite@prune.service", 0)["last_execution_ok"],
            "backup_core_limit_zero": check_unit("eu-offsite@backup.service", 0)["core_limit_zero"],
            "verified_marker_age_hours": round(age, 2), "marker_within_27h": age < 27,
            "signing_key_private": private(BACKUP / "signing.key", "deploy"),
            "transfer_identity_private": private(DEPLOY / ".ssh/eu-hel1", "deploy"),
        },
    }


if __name__ == "__main__":
    try:
        print(json.dumps(audit(), indent=2))
    except Exception:
        raise SystemExit("Host evidence incomplete. Check host identity, volume, services and access.") from None
