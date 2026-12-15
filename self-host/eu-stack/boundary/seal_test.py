"""Offline config tests and an explicit German staging dummy socket test."""
import hashlib
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

import seal


class Settings(unittest.TestCase):
    def test_only_private_key_view(self):
        self.assertEqual(len(seal.managed()), 8)
        for name in seal.SOURCES:
            sock, service = seal.units(name).values()
            self.assertIn("SocketMode=0600", sock)
            self.assertIn("DirectoryMode=0700", sock)
            self.assertIn("BindReadOnlyPaths=" + seal.BIND, service)
            self.assertIn("StandardOutput=socket", service)
            self.assertIn("StandardError=null", service)
            self.assertIn("PrivateNetwork=yes", service)
            self.assertIn("LimitCORE=0", service)

    def test_distinct_credential_scopes(self):
        for group, names in seal.GROUPS.items():
            config, = seal.dropin(group).values()
            self.assertIn("LoadCredentialEncrypted=\nLoadCredential=", config)
            self.assertIn("RequiresMountsFor=/srv/eu/mail-seal", config)
            for leaf in ("front.key", "front.crt", "ca.crt"):
                self.assertEqual(("LoadCredential=" + leaf + ":") in config, group == "oauth")
            for name in seal.SOURCES:
                self.assertEqual(("LoadCredential=" + name + ":") in config, name in names)

    def test_finalized_backup_refuses_unwrapped_fallback(self):
        with patch.object(seal, "safe"), patch.object(Path, "exists", return_value=True), \
             patch.object(seal, "decrypt", side_effect=seal.subprocess.CalledProcessError(1, "test")):
            self.assertRaises(ValueError, seal.original, "key")

    def test_failure_recovers_and_rearms_timer(self):
        actions = []
        def command(*args, **kwargs):
            actions.append(args)
            return b"inactive"
        with patch.object(seal, "run", command), patch.object(seal, "check"), \
             patch.object(seal, "instance", side_effect=["test.service", "test.timer"]), \
             patch.object(seal, "managed", return_value={}), patch.object(seal, "replace"), \
             patch.object(Path, "read_bytes", return_value=b"stub"), \
             patch.object(seal, "verify_socket", side_effect=ValueError), \
             patch.object(seal, "restore") as restore:
            self.assertRaises(ValueError, seal.activate)
            restore.assert_called_once_with("test.service", False)
            self.assertEqual(actions[-1], ("systemctl", "start", "test.timer"))


def probe():
    # One dummy value only. This does not touch active worker files.
    os.umask(0o077)
    seal.require(os.getuid() == 0 and seal.run("hostname").strip() == b"eu-core-staging")
    seal.require(seal.run("findmnt", "-no", "SOURCE", "-T", seal.BASE).strip() == b"/dev/mapper/eu_stage")
    seal.safe(seal.KEY, 0o400)
    name = "selftest"
    seal.UNITS = Path("/run/systemd/system")
    seal.SOURCES = {name: seal.BASE / "selftest.cred"}
    units = seal.units(name)
    seal.require(all(not p.exists() for p in [*units, seal.SOURCES[name]]))
    initial = hashlib.sha256(seal.GLOBAL.read_bytes()).digest()
    try:
        seal.emit(seal.SOURCES[name], seal.local("--with-key=host", "--name=" + name,
                                                "encrypt", "-", "-", data=os.urandom(50)))
        for path, body in units.items():
            seal.emit(path, body.encode(), 0o644)
        seal.run("systemctl", "daemon-reload")
        seal.run("systemctl", "start", "eu-mail-seal-selftest.socket")
        seal.verify_socket(name)
        seal.require(initial == hashlib.sha256(seal.GLOBAL.read_bytes()).digest())
        print("PASS dummy credential socket and private decryption")
    finally:
        try:
            seal.run("systemctl", "stop", "eu-mail-seal-selftest.socket")
        finally:
            for path in [*units, seal.SOURCES[name]]:
                path.unlink(missing_ok=True)
            seal.run("systemctl", "daemon-reload")


if __name__ == "__main__":
    if sys.argv[1:] == ["--live-dummy"]:
        try:
            probe()
        except Exception:
            raise SystemExit("Dummy socket failed") from None
    else:
        unittest.main()
