"""Exercise new TLS connections throughout an operator-supplied staging rollout."""
import collections
import concurrent.futures
import http.client
import subprocess
import sys
import threading
import time

routes = [("staging", "/login"), ("staging", "/"), ("app-staging", "/"),
          ("staging", "/functions/v1/client-api/session")]
stop = threading.Event()
ready = threading.Barrier(len(routes) + 1, timeout=15)


def probe(site, path):
    counts = collections.Counter()
    while not stop.is_set():
        conn = http.client.HTTPSConnection(site + ".mcpemails.com", timeout=6)
        try:
            conn.request("GET", path)
            res = conn.getresponse()
            body = res.read()
            status = res.status
            if status == 200 and b"<html" not in body:
                status = "invalid HTML"
        except (OSError, http.client.HTTPException) as exc:
            status = type(exc).__name__
        finally:
            conn.close()
        counts[status] += 1
        if sum(counts.values()) == 1:
            ready.wait()
        stop.wait(.2)
    print(site, path, dict(counts))
    return set(counts) == {401 if path.endswith("/session") else 200}


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("Supply the staging release command and its arguments")
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(routes)) as pool:
        jobs = [pool.submit(probe, *route) for route in routes]
        try:
            ready.wait()
            subprocess.run(sys.argv[1:], check=True)
            time.sleep(2)
        finally:
            stop.set()
        if not all([job.result() for job in jobs]):
            sys.exit("Unexpected response during rollout")
