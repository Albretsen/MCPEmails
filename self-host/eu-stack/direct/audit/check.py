"""Read-only public staging inventory. Emit no application records or credentials."""
import json
import re
import socket
import subprocess
import urllib.request
from pathlib import Path


def run(*args):
    return subprocess.check_output(args, text=True).strip()


def require(ok, label):
    if not ok:
        raise SystemExit("FAILED " + label)


def inspect(kind, name):
    return json.loads(run("docker", kind, "inspect", name))[0]


state = Path("/srv/eu/deploy/eu-direct/state")
require(socket.gethostname() == "eu-public-staging" and
        Path("/var/lib/cloud/data/instance-id").read_text().strip() == "180989073", "staging host")
require(run("findmnt", "-no", "SOURCE", "/srv/eu") == "/dev/mapper/eu_stage", "encrypted filesystem")
project = "eudirect" + (state / "project").read_text().strip()
require(re.fullmatch("eudirect[a-f0-9]{12}", project), "project")
print("Release", (state / "live-revision").read_text().strip())
for site in ("staging", "app-staging"):
    domain = site + ".mcpemails.com"
    require({item[4][0] for item in socket.getaddrinfo(domain, 443)} == {"49.12.44.142"}, "DNS")
    with urllib.request.urlopen("https://" + domain + "/", timeout=10) as response:
        require(response.status == 200 and response.url == "https://" + domain + "/", "HTTPS")
        policy = response.headers["Content-Security-Policy"]
        expected = "connect-src 'self' " + ("https://staging.mcpemails.com " if site == "app-staging" else "")
        require(expected + "wss://staging.mcpemails.com;" in policy, "connection policy")
        require("default-src 'self';" in policy and "frame-ancestors 'none'" in policy, "default policy")
    print(domain, "DNS / TLS / CSP passed")

services = "db auth postgrest storage backend mcp client refresh extract retention jobs-worker jobs-fixture".split()
names = {project + "-" + service + "-1": service for service in services}
names.update({"eu-direct-frontend-" + s + "-1": s for s in ("web", "web-green", "front")})
running = set(run("docker", "ps", "--format", "{{.Names}}").splitlines())
require({n for n in running if n.startswith((project + "-", "eu-direct-frontend-"))} == set(names), "container inventory")
external = set()
for name, role in names.items():
    c = inspect("container", name)
    require(c["HostConfig"]["LogConfig"]["Type"] == "none", role + " logging")
    require(bool(c["HostConfig"]["PortBindings"]) == (role == "front"), role + " ingress")
    for mount in c["Mounts"]:
        if mount["Type"] in ("bind", "volume"):
            require(run("findmnt", "-no", "SOURCE", "-T", mount["Source"]).split("[")[0] ==
                    "/dev/mapper/eu_stage", role + " mount")
    for network in c["NetworkSettings"]["Networks"]:
        if not inspect("network", network)["Internal"]:
            external.add(role)
    env = dict(pair.split("=", 1) for pair in c["Config"]["Env"] if "=" in pair)
    if role in ("web", "web-green", "mcp", "client", "refresh"):
        require(env.get("APP_ENV") == "staging" and env.get("SUPABASE_URL") == "http://backend:8080", role)
        require(not any(env.get(k) for k in ("RESEND_API_KEY", "POSTHOG_API_KEY", "SENTRY_DSN")), role + " telemetry")
        if role.startswith("web"):
            require(env.get("STRIPE_SECRET_KEY", "").startswith("sk_test_") and
                    env.get("EU_DIRECT_STAGING") == "1", "billing isolation")
        else:
            require(env.get("MCP_EU_DIRECT") == env.get("MCP_EU_CORE") == "1", "worker isolation")
require(external == {"front", "web", "web-green", "auth", "mcp", "client", "refresh"}, "egress inventory")
print("Container controls passed. Egress-capable roles:", ", ".join(sorted(external)))
sql = """select current_setting('cron.launch_active_jobs')='off'
  and not exists(select from cron.job where active)
  and not exists(select from public.push_subscriptions)
  and not exists(select from public.webhook_endpoints)
  and not exists(select from storage.buckets where public)
  and (select count(*) from storage.buckets)=3
  and public._app_base_url()='https://staging.mcpemails.com';"""
require(run("docker", "exec", project + "-db-1", "psql", "-XqAt", "-U", "postgres", "-d",
            "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql) == "t", "database controls")
print("Private buckets, staging URL, disabled cron, no push or webhook registrations passed")
