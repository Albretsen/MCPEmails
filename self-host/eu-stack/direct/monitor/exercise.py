"""Exercise a real denied request and recovery on isolated status files."""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("monitor", Path(__file__).with_name("check.py"))
monitor = importlib.util.module_from_spec(spec)
spec.loader.exec_module(monitor)


class MonitorTests(unittest.TestCase):
    def test_transition(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            stream = io.StringIO()
            with contextlib.redirect_stdout(stream):
                for healthy in [False, True]:
                    path = '/login' if healthy else '/auth/v1/admin/users'
                    ok = monitor.web('staging', path, 200, b'<html')
                    self.assertEqual(ok, healthy)
                    self.assertEqual(monitor.publish(dest, set() if ok else {'exercise'}), int(not ok))
            self.assertIn('<3>STAGING ALERT exercise', stream.getvalue())
            self.assertIn('<5>STAGING RECOVERED exercise', stream.getvalue())
            self.assertEqual([], json.loads((dest / 'status.json').read_text())['alerts'])
            self.assertNotIn('admin', stream.getvalue())

    def test_failed_service_or_stopped_timer(self):
        for name in ('eu-direct-prune', 'eu-direct-backup', 'eu-direct-reviews'):
            with patch.object(monitor, 'cmd', side_effect=['active', 'exit-code']):
                self.assertFalse(monitor.timer(name))
            with patch.object(monitor, 'cmd', return_value='inactive'):
                self.assertFalse(monitor.timer(name))

    def test_prune_missed(self):
        with patch.object(monitor.time, 'monotonic', return_value=7200):
            with patch.object(monitor, 'cmd', side_effect=['1000000', '1000000']):
                self.assertFalse(monitor.prune_recent())
            with patch.object(monitor, 'cmd', side_effect=['7100000000', '1000000']):
                self.assertTrue(monitor.prune_recent())

    def test_review_age_and_backlog(self):
        with patch.object(monitor.time, 'monotonic', return_value=7200), \
                patch.object(Path, 'read_text', return_value='abc123456789'):
            for stamp, result, expected in [('0', 't', False), ('6600000000', 't', False),
                                            ('7100000000', 'f', False), ('7100000000', 't', True)]:
                with patch.object(monitor, 'cmd', side_effect=[stamp, result]):
                    self.assertEqual(monitor.reviews_current(), expected)

    def test_expiry(self):
        self.assertFalse(monitor.recent('20010101T000000Z'))
        self.assertFalse(monitor.recent('20990101T000000Z'))


if __name__ == '__main__':
    unittest.main()
