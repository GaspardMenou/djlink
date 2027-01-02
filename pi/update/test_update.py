"""No sudo, real device, network, production key or live service."""
from pathlib import Path
import sys
import socket
import threading
import tempfile
import unittest
from unittest.mock import patch, call

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

import update


def swap(a, b):
    # Production always uses Linux renameat2. Simulate the switch only on macOS.
    if sys.platform == "linux":
        return linux_swap(a, b)
    temp = a.with_name("temp")
    a.rename(temp)
    b.rename(a)
    temp.rename(b)


linux_swap = update.exchange


class UpdateTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        repo = self.root / "source"
        for name in update.FILES:
            path = repo / "target" / name if name == update.JAR else repo / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"new")
        self.repo = repo
        self.key = Ed25519PrivateKey.generate()
        self.blob = update.package(repo, 42, self.key)
        self.pub = self.key.public_key()
        self.active = self.root / "djlink"
        self.slot = self.root / ".djlink-slot-42"
        (self.active / "pi").mkdir(parents=True)
        (self.active / "pi/server.py").write_bytes(b"old")
        (self.active / "claim.py").write_bytes(b"local")
        self.marker = self.root / ".djlink-pending"
        self.service = self.enterContext(patch.object(update, "service"))
        self.health = self.enterContext(patch.object(update, "healthy", return_value=True))
        self.enterContext(patch.object(update, "exchange", swap))

    def test_local_socket_requires_confirmation(self):
        for blob, reply, confirm in [(self.blob[:-1], b"0\n", False),
                                      (self.blob, b"42\n", False),
                                      (self.blob, b"42\n", True)]:
            server, client = socket.socketpair()
            failures = []
            def run():
                with server:
                    try:
                        update.receive(self.root, server, self.pub)
                    except RuntimeError as exc:
                        failures.append(str(exc))
            with client:
                client.settimeout(4)
                thread = threading.Thread(target=run, daemon=True)
                thread.start()
                client.sendall(len(blob).to_bytes(4, "big") + blob)
                with client.makefile("rb") as stream:
                    self.assertEqual(stream.readline(), reply)
                if confirm:
                    client.sendall(b"Y")
            thread.join(4)
            self.assertFalse(thread.is_alive())
            self.assertEqual(failures, ["Maintenance annulée."] if reply == b"42\n" and not confirm else [])
            self.assertEqual(update.version(self.active), 42 if confirm else 0)

    def test_bad_packages_do_not_stop_service(self):
        for blob, key in [(self.blob[:-1], self.pub),
                          (self.blob, Ed25519PrivateKey.generate().public_key()),
                          (self.blob[:95] + b"bad" + self.blob[98:], self.pub)]:
            with self.assertRaises(InvalidSignature):
                update.install(self.root, blob, key)
        with self.assertRaises(ValueError):
            update.verify(self.blob, self.pub, 42)
        with self.assertRaises(ValueError):
            update.verify(self.blob, self.pub, 43)
        wrong = self.blob[64:].replace(update.FORMAT, b"wrong")
        with self.assertRaises(ValueError):
            update.verify(self.key.sign(wrong) + wrong, self.pub, 0)
        with patch.object(update, "FILES", update.FILES + ("extra",)):
            with self.assertRaises(ValueError):
                update.install(self.root, self.blob, self.pub)
        self.service.assert_not_called()
        self.assertFalse(self.marker.exists())

    def test_success_and_replay(self):
        self.assertEqual(update.install(self.root, self.blob, self.pub), 42)
        self.assertEqual((self.active / "pi/server.py").read_bytes(), b"new")
        self.assertEqual((self.active / "claim.py").read_bytes(), b"local")
        self.assertEqual((self.slot / "pi/server.py").read_bytes(), b"old")
        self.assertFalse(self.marker.exists())
        with self.assertRaises(ValueError):
            update.install(self.root, self.blob, self.pub)
        self.assertEqual(self.service.call_args_list, [call("stop"), call("start")])

    def test_next_install_keeps_only_last_good_release(self):
        update.install(self.root, self.blob, self.pub)
        update.install(self.root, update.package(self.repo, 43, self.key), self.pub)
        self.assertEqual(update.version(self.active), 43)
        self.assertEqual(update.version(self.root / ".djlink-slot-43"), 42)
        self.assertFalse(self.slot.exists())

    def test_health_failure_restores_old_release(self):
        self.health.return_value = False
        with self.assertRaises(RuntimeError):
            update.install(self.root, self.blob, self.pub)
        self.assertEqual((self.active / "pi/server.py").read_bytes(), b"old")
        self.assertFalse(self.marker.exists())
        self.assertEqual(self.service.call_args_list, [call("stop"), call("start"), call("restart")])

    def test_recover_before_and_after_interrupted_switch(self):
        for switched in (False, True):
            self.marker.write_text("42")
            self.slot.mkdir()
            (self.slot / ".djlink-version").write_text("42")
            if switched:
                swap(self.active, self.slot)
            update.recover(self.root)
            update.recover(self.root)
            self.assertEqual((self.active / "pi/server.py").read_bytes(), b"old")
            self.assertFalse(self.marker.exists())
            self.assertFalse(self.slot.exists())


if __name__ == "__main__":
    unittest.main()
