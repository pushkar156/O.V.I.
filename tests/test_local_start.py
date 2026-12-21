import socket
import unittest
from unittest.mock import patch

from scripts.test_desktop_chat import HOST, launch, select_model


class LocalStartTests(unittest.TestCase):
    def test_only_installed_local_tags_are_selectable(self):
        models = [{"name": "qwen3.5:4b"}, {"name": "remote", "remote_host": "example.invalid"}]
        self.assertEqual(select_model(models, "qwen3.5:4b"), "qwen3.5:4b")
        for name in ("remote", "missing"):
            with self.assertRaisesRegex(RuntimeError, "unavailable locally"):
                select_model(models, name)

    def test_busy_port_aborts_before_starting_children(self):
        with socket.socket() as existing, patch("scripts.test_desktop_chat.run") as start:
            existing.bind((HOST, 0))
            existing.listen()
            port = existing.getsockname()[1]
            with patch("scripts.test_desktop_chat.PORTS", (port,)):
                with self.assertRaisesRegex(OSError, str(port)):
                    launch(local=True)
            self.assertEqual(existing.getsockname()[1], port)
            start.assert_not_called()
