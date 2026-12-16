import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

os.environ["STATE"] = "/unused"
import rollout as r


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        paths = patch.multiple(r, ROOT=root, LIVE=root / "live.conf", BACKUP=root / "old.conf")
        paths.start()
        self.addCleanup(paths.stop)
        r.LIVE.write_text(r.render("web"))

    def test_switch_both_directions(self):
        for old, new in [("web", "web-green"), ("web-green", "web")]:
            r.LIVE.write_text(r.render(old))
            calls = []
            def command(*args):
                calls.append(args)
                return "existing"
            with patch.object(r, "run", command), patch.object(r, "proxy", side_effect=[r.BOOT, ""]), \
                    patch.object(r, "warm", lambda t: calls.append(("warm", t))), \
                    patch.object(r, "assets", lambda t: calls.append(("assets", t))), \
                    patch.object(r, "reload_proxy", lambda c: calls.append(("switch", r.slot(c)))):
                r.start()
            self.assertEqual(calls[1:], [
                ("docker", "compose", "up", "-d", "--no-deps", "--force-recreate", new),
                ("warm", new), ("assets", new), ("switch", new)])
            self.assertEqual(r.slot(r.BACKUP.read_text()), old)
            self.assertIn(f"root /acme/.rollout/{new};", r.render(new))

    def test_cold_candidate_cannot_receive_traffic(self):
        with patch.object(r, "run", return_value="existing"), patch.object(r, "proxy", side_effect=[r.BOOT, ""]), \
                patch.object(r, "warm", side_effect=RuntimeError("cold")), patch.object(r, "reload_proxy") as switch:
            with self.assertRaisesRegex(RuntimeError, "cold"):
                r.start()
            switch.assert_not_called()
            self.assertEqual(r.slot(r.LIVE.read_text()), "web")

    def test_failed_switch_restores_previous_route(self):
        with patch.object(r, "run", return_value="existing"), patch.object(r, "proxy", side_effect=[r.BOOT, ""]), \
                patch.object(r, "warm"), patch.object(r, "assets"), \
                patch.object(r, "reload_proxy", side_effect=[RuntimeError("failed"), None]) as reload:
            with self.assertRaisesRegex(RuntimeError, "failed"):
                r.start()
            self.assertEqual([r.slot(c.args[0]) for c in reload.call_args_list], ["web-green", "web"])


if __name__ == "__main__":
    unittest.main()
