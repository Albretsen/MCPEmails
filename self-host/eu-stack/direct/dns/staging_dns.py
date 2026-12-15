"""Cloudflare cutover restricted to the two public German staging hosts."""
import argparse
import http.client
import ipaddress
import json
import os
from pathlib import Path
import re
import socket
import ssl
import stat
import subprocess
import sys
import urllib.parse

ZONE = "mcpemails.com"
ORIGINAL = {
    "staging.mcpemails.com": "40dad8c87f4819d6.vercel-dns-016.com",
    "app-staging.mcpemails.com": "5f38a4ca6aaa7d14.vercel-dns-016.com",
}
SERVER = "eu-public-staging"
TOKEN_ENV = "CLOUDFLARE_API_TOKEN"


class Refused(Exception):
    """Only fixed, safe labels may reach the operator."""


def insist(ok, label):
    if not ok:
        raise Refused(label)


def identifier(value):
    insist(isinstance(value, str) and re.fullmatch("[a-f0-9]{32}", value), "Unexpected Cloudflare ID")
    return value


def ipv4(value):
    try:
        ip = ipaddress.IPv4Address(value)
    except ValueError:
        raise Refused("Expected an IPv4 address") from None
    insist(str(ip) == value and ip.is_global and not ip.is_multicast, "Expected a public unicast IPv4")
    return value


def server(ip):
    # Never send Cloudflare credentials to the cloud CLI or inherit another project.
    ipv4(ip)
    output = subprocess.check_output([
        "hcloud", "--context", "eu-staging", "--endpoint", "https://api.hetzner.cloud/v1",
        "server", "describe", SERVER, "-o", "json",
    ], env={"HOME": os.environ["HOME"], "PATH": os.environ["PATH"]},
        stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20)
    info = json.loads(output)
    address = info["public_net"]["ipv4"]
    insist(info["name"] == SERVER and info["status"] == "running" and
           info["location"]["name"] == "fsn1" and address["ip"] == ip and
           address["blocked"] is False, "Target differs from running public staging inventory")


def direct_tls(ip):
    server(ip)
    context = ssl.create_default_context()
    for hostname in ORIGINAL:
        with socket.create_connection((ip, 443), timeout=10) as raw:
            with context.wrap_socket(raw, server_hostname=hostname) as conn:
                conn.sendall(("GET /.well-known/eu-staging HTTP/1.1\r\nHost: " + hostname +
                              "\r\nConnection: close\r\n\r\n").encode("ascii"))
                with http.client.HTTPResponse(conn) as resp:
                    resp.begin()
                    body = resp.read(128)
                    expected = b"eu-staging:" + hostname.encode("ascii")
                    insist(resp.status == 200 and body in (expected, expected + b"\n"),
                           "Expected public staging marker over trusted TLS")
    print("Verified public staging inventory and both TLS origins")


def authoritative(ip=None):
    if ip:
        ipv4(ip)
    for ns in ("langston.ns.cloudflare.com", "ollie.ns.cloudflare.com"):
        for hostname, original in ORIGINAL.items():
            for kind in ("A", "AAAA", "CNAME"):
                # Authoritative servers return the CNAME itself even for A/AAAA.
                answer = subprocess.check_output(
                    ["dig", "+nocmd", "+time=3", "+tries=1", "+noall", "+comments", "+answer", "+norecurse",
                     "@" + ns, hostname + ".", kind],
                    env={"PATH": os.environ["PATH"], "HOME": "/nonexistent"}, stderr=subprocess.DEVNULL,
                    stdin=subprocess.DEVNULL, timeout=10, text=True).splitlines()
                insist(any("status: NOERROR," in line for line in answer)
                       and any(line.startswith(";; flags:") and re.search(r"\baa\b", line) for line in answer),
                       "Expected a successful authoritative response")
                rows = [line.split() for line in answer if line and not line.startswith(";")]
                expected = ([["A", ip]] if kind == "A" else []) if ip else [["CNAME", original + "."]]
                insist(all(len(row) == 5 and row[0] == hostname + "." and row[2] == "IN" for row in rows)
                       and [row[3:] for row in rows] == expected,
                       "Authoritative staging answer has not converged")
    print("Both authoritative servers match the requested staging DNS state")


class Cloudflare:
    def __init__(self):
        token = os.environ.get(TOKEN_ENV)
        if not token and not sys.stdin.isatty():
            token = sys.stdin.read(1024).strip()
        insist(token and 15 < len(token) < 1024 and token.isascii() and
               not re.search(r"\s", token), "Provide a Cloudflare API token on stdin")
        self.headers = {"Authorization": "Bearer " + token, "Content-Type": "application/json"}

    def request(self, path, payload=None):
        conn = http.client.HTTPSConnection("api.cloudflare.com", timeout=20)
        try:
            conn.request("POST" if payload is not None else "GET", "/client/v4" + path,
                         json.dumps(payload) if payload is not None else None, self.headers)
            response = conn.getresponse()
            insist(response.status == 200, "Cloudflare request failed (HTTP %d)" % response.status)
            obj = json.loads(response.read(1_000_000))
            insist(obj.get("success") is True, "Cloudflare rejected request")
            return obj
        finally:
            conn.close()

    def zone(self, supplied):
        if supplied:
            return identifier(supplied)
        result = self.request("/zones?name=" + ZONE + "&status=active")["result"]
        insist(len(result) == 1 and result[0]["name"] == ZONE and result[0]["status"] == "active",
               "Expected exactly one active zone")
        return identifier(result[0]["id"])

    def records(self, zone):
        found = {}
        for name in ORIGINAL:
            path = f"/zones/{identifier(zone)}/dns_records?" + urllib.parse.urlencode({"name": name})
            obj = self.request(path)
            insist(len(obj["result"]) == 1 and obj["result_info"]["total_count"] == 1,
                   "Expected a single DNS record for each staging host")
            found[name] = canonical(name, obj["result"][0])
        return found

    def batch(self, zone, records):
        # A single transaction. Never retry a write after an uncertain response.
        payload = {"puts": [records[name] for name in ORIGINAL]}
        self.request(f"/zones/{identifier(zone)}/dns_records/batch", payload)


def canonical(name, record):
    insist(name in ORIGINAL and record.get("name") == name and record.get("proxied") is False
           and not record.get("private_routing"), "Unexpected host, proxy or routing")
    ttl = record["ttl"]
    insist(type(ttl) is int and (ttl == 1 or 60 <= ttl <= 86400), "Unsupported DNS TTL")
    settings = record.get("settings", {})
    insist(isinstance(settings, dict) and
           all(k in ("flatten_cname", "ipv4_only", "ipv6_only") and v is False
               for k, v in settings.items()), "Review custom DNS settings first")
    tags = record.get("tags", [])
    comment = record.get("comment")
    insist(isinstance(tags, list) and all(isinstance(t, str) for t in tags)
           and (comment is None or isinstance(comment, str)), "Unexpected DNS metadata")
    if record["type"] == "CNAME":
        insist(record["content"].rstrip(".") == ORIGINAL[name], "Unexpected previous CNAME")
    else:
        insist(record["type"] == "A", "Unexpected DNS record type")
        ipv4(record["content"])
    return {"id": identifier(record["id"]), "name": name, "type": record["type"],
            "content": record["content"].rstrip("."), "ttl": ttl, "proxied": False,
            "tags": sorted(tags), **({"comment": comment} if comment else {})}


def records_checked(records):
    insist(set(records) == set(ORIGINAL), "Snapshot must cover only the staging hosts")
    result = {name: canonical(name, record) for name, record in records.items()}
    insist(len({r["id"] for r in result.values()}) == 2, "Expected two distinct record IDs")
    insist(all(r["type"] == "CNAME" for r in result.values()), "Expected original staging CNAMEs")
    return result


def persist(path, data):
    with path.open("x", encoding="utf-8") as handle:
        os.fchmod(handle.fileno(), 0o600)
        json.dump(data, handle, sort_keys=True, indent=2)
        handle.flush()
        os.fsync(handle.fileno())


def load(path):
    info = path.lstat()
    insist(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid()
           and not info.st_mode & 0o077 and info.st_nlink == 1 and info.st_size < 100_000,
           "Expected a private snapshot file")
    return json.loads(path.read_text())


def change(client, action, snapshot, ip=None, zone_id=None):
    insist(action in ("preflight", "apply", "rollback"), "Unknown action")
    parent = snapshot.parent.stat()
    insist(parent.st_uid == os.getuid() and not parent.st_mode & 0o077,
           "Use a private local directory with mode 0700")
    if action == "preflight":
        zone = client.zone(zone_id)
        records = records_checked(client.records(zone))
        persist(snapshot, {"zone": zone, "records": records})
        print("Verified both original staging CNAMEs and saved a private rollback snapshot")
        return
    stored = load(snapshot)
    zone = identifier(stored["zone"])
    records = records_checked(stored["records"])
    planned = snapshot.with_name(snapshot.name + ".target")
    if action == "apply":
        direct_tls(ip)
        if planned.exists():
            insist(load(planned) == {"ip": ip, "zone": zone}, "Previously prepared for another IP or zone")
        else:
            persist(planned, {"ip": ip, "zone": zone})
    else:
        target = load(planned)
        insist(target["zone"] == zone, "Unexpected rollback zone")
        ip = ipv4(target["ip"])
    new = {name: dict(record, type="A", content=ip, ttl=60) for name, record in records.items()}
    before, after = (records, new) if action == "apply" else (new, records)
    current = client.records(zone)
    if current == after:
        print("Cloudflare already matches the requested state")
        return
    insist(current == before, "Records changed since snapshot. Stop and review both records")
    try:
        client.batch(zone, after)
        insist(client.records(zone) == after, "Record verification failed")
    except Exception:
        raise Refused("Write outcome uncertain. Inspect both Cloudflare records before retrying") from None
    print("Verified both staging records via Cloudflare. Check DNS propagation separately")


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True, dest="action")
    check = commands.add_parser("check")
    expected = check.add_mutually_exclusive_group(required=True)
    expected.add_argument("--ip")
    expected.add_argument("--original", action="store_true")
    for name in ["preflight", "tls", "apply", "rollback"]:
        cmd = commands.add_parser(name)
        if name != "tls":
            cmd.add_argument("--snapshot", type=Path, required=True)
        if name in ("tls", "apply"):
            cmd.add_argument("--ip", required=True)
        if name == "preflight":
            cmd.add_argument("--zone-id")
        if name in ("apply", "rollback"):
            cmd.add_argument("--confirm", choices=[name + "-two-staging-hosts"], required=True)
    args = parser.parse_args()
    if args.action == "check":
        authoritative(args.ip)
    elif args.action == "tls":
        direct_tls(args.ip)
    else:
        change(Cloudflare(), args.action, args.snapshot, getattr(args, "ip", None),
               getattr(args, "zone_id", None))


if __name__ == "__main__":
    try:
        main()
    except Refused as exc:
        raise SystemExit(str(exc)) from None
    except Exception:
        raise SystemExit("Stopped. Check private files, inventory, DNS permissions and TLS") from None
