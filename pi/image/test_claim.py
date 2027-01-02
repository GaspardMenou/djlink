"""Synthetic first-access tests. No host USB device, real credentials or root access."""
from pathlib import Path
import contextlib
import io
import os
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import claim


class ClaimTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.file = self.root / "first-access.txt"
        self.data = b"DJ Link | https://djlink-pi.local:8444\nTEST-ONLY\n"
        self.file.write_bytes(self.data)
        replace = patch.multiple(claim, ROOT=self.root, DEVICE=self.root / "no-device")
        replace.start()
        self.addCleanup(replace.stop)

    def test_limit_regular_files(self):
        self.assertEqual(claim.read_code(), self.data)
        for data in (b"", b"x" * 1025, b"\x1b[2J", b"test\x00"):
            self.file.write_bytes(data)
            self.assertIsNone(claim.read_code())
        self.file.unlink()
        os.mkfifo(self.file)
        self.assertIsNone(claim.read_code())
        self.file.unlink()
        self.file.symlink_to(self.root / "other")
        self.file.resolve().write_bytes(self.data)
        with self.assertRaises(OSError):
            claim.read_code()

    def test_console_clears_and_enrollment_stops(self):
        output = io.StringIO()
        complete = self.root / "settings.json"
        with contextlib.redirect_stdout(output), patch.object(claim.time, "sleep", side_effect=lambda _: complete.touch()):
            claim.main()
        self.assertIn(self.data.decode(), output.getvalue())
        self.assertIn("\033[3J", output.getvalue())
        with contextlib.redirect_stdout(io.StringIO()), patch.object(claim, "read_code") as read:
            claim.main()
            read.assert_not_called()

    @unittest.skipUnless(all(shutil.which(x) for x in ("mkfs.fat", "mcopy", "mdir")),
                         "Synthetic FAT test requires mtools and dosfstools")
    def test_only_a_marked_fat_volume_once(self):
        image = self.root / "fat.img"
        with image.open("wb") as stream:
            stream.truncate(16 * 1024 * 1024)
        subprocess.run(["mkfs.fat", "-n", "DJLINK", image], check=True)
        self.assertFalse(claim.export(image, self.data))
        subprocess.run(["mcopy", "-i", image, "-", claim.MARKER], input=b"", check=True)
        self.assertTrue(claim.export(image, self.data))
        self.assertFalse(claim.export(image, b"must not replace"))
        self.assertEqual(subprocess.check_output(["mcopy", "-i", image, claim.OUTPUT, "-"]), self.data)


if __name__ == "__main__":
    unittest.main()
