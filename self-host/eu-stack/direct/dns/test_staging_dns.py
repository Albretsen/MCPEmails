import copy
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import urllib.parse

import staging_dns as dns


ZONE_ID = "a" * 32
IP = "1.2.3.4"


class Fake(dns.Cloudflare):
    def __init__(self):
        self.data = {
            name: dict(id=str(index) * 32, type="CNAME", name=name, content=target,
                       proxied=False, ttl=1, tags=["service:test"], comment="keep")
            for index, (name, target) in enumerate(dns.ORIGINAL.items(), 1)
        }
        self.writes = []
        self.duplicate = False
        self.uncertain = False

    def request(self, path, payload=None):
        if path == "/zones?name=mcpemails.com&status=active":
            return {"result": [{"name": dns.ZONE, "status": "active", "id": ZONE_ID}]}
        records = f"/zones/{ZONE_ID}/dns_records"
        if path.startswith(records + "?name=") and not payload:
            name = urllib.parse.parse_qs(urllib.parse.urlsplit(path).query)["name"][0]
            return {"result": [self.data[name]], "result_info": {"total_count": 2 if self.duplicate else 1}}
        if path != records + "/batch" or set(payload) != {"puts"}:
            raise RuntimeError("unexpected API operation")
        self.writes.append(payload)
        self.data = {r["name"]: r for r in payload["puts"]}
        if self.uncertain:
            raise TimeoutError()
        return {"result": payload}


class Cutover(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "before.json"
        self.client = Fake()
        self.old = copy.deepcopy(self.client.data)
        direct = patch.object(dns, "direct_tls")
        self.tls = direct.start()
        self.addCleanup(direct.stop)

    def action(self, op):
        return dns.change(self.client, op, self.path, IP)

    def test_batch_apply_and_reverse_exactly(self):
        self.action("preflight")
        self.assertFalse(self.client.writes)
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)
        self.action("apply")
        self.tls.assert_called_once_with(IP)
        self.assertEqual(len(self.client.writes), 1)
        self.assertEqual(self.client.data, {
            name: dict(record, type="A", content=IP, ttl=60) for name, record in self.old.items()
        })
        self.action("rollback")
        self.action("rollback")
        self.assertEqual(self.client.data, self.old)
        self.assertEqual(len(self.client.writes), 2)

    def test_refuses_unexpected_snapshot(self):
        for key, value in (("name", "mcpemails.com"), ("type", "TXT"), ("proxied", True),
                           ("content", "custom.vercel.app"), ("settings", {"flatten_cname": True})):
            self.client.data = copy.deepcopy(self.old)
            self.client.data[next(iter(self.old))][key] = value
            with self.assertRaises(dns.Refused):
                self.action("preflight")
        self.client.data = self.old
        self.client.duplicate = True
        with self.assertRaises(dns.Refused):
            self.action("preflight")
        self.assertFalse(self.client.writes)
        self.assertFalse(self.path.exists())

    def test_tampered_snapshot_and_drift(self):
        self.action("preflight")
        raw = self.path.read_bytes()
        modified = json.loads(raw)
        modified["records"]["mcpemails.com"] = self.old[next(iter(self.old))]
        self.path.write_text(json.dumps(modified))
        with self.assertRaises(dns.Refused):
            self.action("apply")
        self.path.write_bytes(raw)
        self.client.data[next(iter(self.old))]["ttl"] = 600
        with self.assertRaises(dns.Refused):
            self.action("apply")
        self.assertFalse(self.client.writes)

    def test_failed_origin_stops_before_write(self):
        self.action("preflight")
        self.tls.side_effect = dns.Refused("invalid TLS")
        with self.assertRaises(dns.Refused):
            self.action("apply")
        self.assertFalse(self.client.writes)

    def test_no_blind_batch_retry_and_no_rollback_on_drift(self):
        self.action("preflight")
        self.client.uncertain = True
        with self.assertRaisesRegex(dns.Refused, "uncertain"):
            self.action("apply")
        self.client.data[next(iter(self.old))]["content"] = "1.2.3.5"
        with self.assertRaises(dns.Refused):
            self.action("rollback")
        self.assertEqual(len(self.client.writes), 1)

    def test_refuses_private_stack_or_different_address(self):
        for wrong in ("127.0.0.1", "10.0.0.1", "::1", "224.0.0.1"):
            self.assertRaises(dns.Refused, dns.ipv4, wrong)
        sample = {"name": "eu-core-staging", "status": "running", "location": {"name": "fsn1"},
                  "public_net": {"ipv4": {"blocked": False, "ip": IP}}}
        with patch.object(dns.subprocess, "check_output", return_value=json.dumps(sample)):
            self.assertRaises(dns.Refused, dns.server, IP)
        sample["name"] = dns.SERVER
        with patch.object(dns.subprocess, "check_output", return_value=json.dumps(sample)):
            self.assertRaises(dns.Refused, dns.server, "1.2.3.5")
            dns.server(IP)


class Authoritative(unittest.TestCase):
    def test_both_nameservers_and_no_aaaa_or_alias(self):
        def response(cmd, **kwargs):
            answer = ";; status: NOERROR,\n;; flags: qr aa; QUERY: 1\n"
            if cmd[-1] == "A":
                answer += cmd[-2] + " 60 IN A " + IP + "\n"
            return answer
        with patch.object(dns.subprocess, "check_output", side_effect=response) as dig:
            dns.authoritative(IP)
            self.assertEqual(dig.call_count, 12)
        for result in ("", ";; status: NXDOMAIN,\n;; flags: qr aa;", ";; status: NOERROR,\n;; flags: qr;"):
            with patch.object(dns.subprocess, "check_output", return_value=result):
                self.assertRaises(dns.Refused, dns.authoritative, IP)


class TLS(unittest.TestCase):
    def test_cert_target_host_marker_and_redirect(self):
        with patch.object(dns, "server"), patch.object(dns.ssl, "create_default_context") as context, \
                patch.object(dns.socket, "create_connection") as connect, \
                patch.object(dns.http.client, "HTTPResponse") as response:
            result = response.return_value.__enter__.return_value
            result.status = 200
            result.read.side_effect = [("eu-staging:" + name + "\n").encode() for name in dns.ORIGINAL]
            dns.direct_tls(IP)
            self.assertEqual(connect.call_count, 2)
            self.assertEqual([c.kwargs["server_hostname"] for c in context.return_value.wrap_socket.call_args_list],
                             list(dns.ORIGINAL))
            result.read.side_effect = None
            result.read.return_value = b"wrong"
            self.assertRaises(dns.Refused, dns.direct_tls, IP)
            result.status = 302
            self.assertRaises(dns.Refused, dns.direct_tls, IP)


if __name__ == "__main__":
    unittest.main()
