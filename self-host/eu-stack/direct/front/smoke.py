"""Run as deploy on the German staging host. No credentials leave the host."""
import http.client
import ipaddress
import json
import socket
import subprocess
import sys
from pathlib import Path

state = Path.home() / "eu-direct/state"
host = "staging.mcpemails.com"
origin = "https://app-staging.mcpemails.com"
if len(sys.argv) > 2:
    raise ValueError("expected at most one local IP")
headers = {"Origin": origin, "Content-Type": "application/json"}
for line in (state / "public.env").read_text().splitlines():
    if line.startswith("VITE_SUPABASE_ANON_KEY="):
        headers["apikey"] = line.split("=", 1)[1].strip("'\u0022")


def check(path, expected, method="GET", body=None, cors=False):
    conn = http.client.HTTPSConnection(host, timeout=12)
    if len(sys.argv) == 2:
        address = str(ipaddress.IPv4Address(sys.argv[1]))
        if address not in subprocess.check_output(["hostname", "-I"], text=True).split():
            raise ValueError("expected local staging address")
        conn._create_connection = lambda addr, *a: socket.create_connection((address, 443), 12)
    conn.request(method, path, body=json.dumps(body) if body else None, headers=headers)
    result = conn.getresponse()
    if result.status != expected or (cors and result.getheader("Access-Control-Allow-Origin") != origin):
        raise RuntimeError(f"{path} returned {result.status} or unexpected CORS")
    data = result.read()
    conn.close()
    return data


if check("/.well-known/eu-staging", 200) != b"eu-staging:staging.mcpemails.com":
    raise RuntimeError("wrong deployment")
# No session cookies or redirect following. A 308 back to the same
# public URL used to pass the login-only smoke test.
for page in ("/", "/pricing?from=home", "/nb"):
    if b"<html" not in check(page, 200):
        raise RuntimeError(f"missing anonymous HTML for {page}")
# Reproduce the large browser cookie header seen following OAuth.
headers["Cookie"] = "probe=" + "a" * 12000
check("/auth/v1/settings", 200)
del headers["Cookie"]
check("/auth/v1/admin/users", 403)
check("/auth/v1/signup", 403, "POST")
check("/functions/v1/attachment-extract", 403, "POST")
check("/api/mcp", 401, "POST")
check("/functions/v1/client-api/session", 401)
login = json.loads(check("/auth/v1/token?grant_type=password", 200, "POST", {
    "email": "eustaging@fixture.invalid", "password": (state / "admin.password").read_text().strip()
}, cors=True))
headers["Authorization"] = "Bearer " + login["access_token"]
try:
    check("/auth/v1/user", 200, cors=True)
    if len(json.loads(check("/rest/v1/workspaces?select=id", 200, cors=True))) != 1:
        raise RuntimeError("unexpected workspace visibility")
    check("/functions/v1/client-api/session", 200, cors=True)
finally:
    check("/auth/v1/logout?scope=local", 204, "POST")
print("TLS, route restrictions, login, workspace isolation, client session, CORS and logout passed")
