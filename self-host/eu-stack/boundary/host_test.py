"""Offline regressions for private staging host inventory."""

import json
from pathlib import Path
import stat
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import host


class HostChecks(unittest.TestCase):
    def test_identity_free_journal_summary(self):
        records = [
            {"_PID": "1", "MESSAGE": "unit details"},
            {"MESSAGE": "Private mailbox worker started"},
            {"MESSAGE": "eu-1797310000 encrypted, signed and read back successfully"},
            {"MESSAGE": "Expired pending-eu-1797300000"},
            {"MESSAGE": "eu-1797300000 signature and encrypted bytes match"},
            {"MESSAGE": "unmapped text must stay private"},
            {"MESSAGE": [1, 2]},
        ]
        with patch.object(host, "query", return_value="\n".join(map(json.dumps, records))):
            self.assertEqual(host.logs(), dict(worker_success=1, archive_readback=1, archive_reverified=1, archive_removed=1, other=2))

    def test_marker_age(self):
        self.assertEqual(host.age_hours("eu-1797300000", 1797303600), 1)
        for stamp in ("eu-1797300001", "eu-1", "wrong-1797300000"):
            with self.assertRaises(ValueError):
                host.age_hours(stamp, 1797300000)

    def test_worker_identity_and_socket(self):
        unit = "eu-mail-oauth@" + "a" * 40 + ".service"
        for user, uid, group, mode, socket in [
            ("deploy", 1100, "1100 125", 0o700, 0o600),
            ("eu-grants", 1200, "1100", 0o710, 0o660),
            ("eu-grants", 1200, "1100 125", 0o710, 0o666),
        ]:
            dedicated = user == "eu-grants"
            props = {"User": user, "DropInPaths": unit + ".d/override.conf" if dedicated else ""}
            status = f"Uid: {uid} {uid} {uid} {uid}\nGid: 1100 1100 1100 1100\nGroups: {group}\n"

            def fake_lstat(path):
                bits = stat.S_IFDIR | mode if path.name == "run" else stat.S_IFSOCK | socket
                return SimpleNamespace(st_uid=uid, st_gid=1100, st_mode=bits)

            with patch.object(host.pwd, "getpwuid", return_value=SimpleNamespace(pw_name=user)), \
                 patch.object(host.grp, "getgrnam", return_value=SimpleNamespace(gr_gid=1100)), \
                 patch.object(host, "properties", return_value=props), \
                 patch.object(Path, "stat", return_value=SimpleNamespace(st_gid=125)), \
                 patch.object(Path, "lstat", fake_lstat):
                owner, checks = host.worker_checks(status, unit)
            self.assertEqual(owner, user)
            self.assertEqual(checks["dedicated_uid"], dedicated)
            self.assertEqual(checks["instance_override"], dedicated)
            self.assertEqual(checks["docker_group"], "125" in group)
            self.assertTrue(checks["primary_group_deploy"] and checks["run_directory_mode_and_owner"])
            self.assertEqual(checks["dashboard_socket_mode_and_owner"], socket != 0o666)


if __name__ == "__main__":
    unittest.main()
