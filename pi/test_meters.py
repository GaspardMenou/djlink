"""Synthetic PCM and fake sysfs. No recorder or audio device is used."""

from array import array
import json
import math
import os
from pathlib import Path
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

if __package__:
    from . import meters
else:
    import meters


KEY = "a" * 64
PCM = "hw:CARD=XONE,DEV=0"


class FakeRecorder:
    def __init__(self):
        rd, wr = os.pipe()
        self.stdout = os.fdopen(rd, "rb", buffering=0)
        self.writer = os.fdopen(wr, "wb", buffering=0)
        self.stopped = False

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.stdout.close()
        self.writer.close()

    def terminate(self):
        self.stopped = True

    def wait(self, timeout):
        return 0


class LevelsCheck(unittest.TestCase):
    def test_channels_peaks_and_silence(self):
        levels = meters._Levels()
        frame = [2**30, 0, 0, 2**29, 0, 0, 0, 0, 2**30, 2**30, 0, 0]
        data = array("i", frame * meters._FRAMES)
        data[8 * 12 + 11] = -(2**31)
        rows = levels.block(data.tobytes(), 10.)
        self.assertEqual([r["id"] for r in rows], ["1", "2", "3", "4", "mix"])
        self.assertEqual(rows[0]["left"], -6.02)
        self.assertEqual(rows[0]["right"], -96.)
        self.assertEqual(rows[0]["rms"], -9.03)
        self.assertEqual(rows[1]["right"], -12.04)
        self.assertEqual(rows[2]["peak"], -96.)
        self.assertEqual(rows[3]["peak"], -96.)
        self.assertEqual(rows[-1]["peak"], 0.)
        # USB 9/10 must not leak into mix.
        self.assertEqual(rows[-1]["left"], -96.)
        silent = bytes(meters._BLOCK)
        self.assertEqual(levels.block(silent, 10.9)[-1]["peak"], 0.)
        self.assertEqual(levels.block(silent, 11.)[-1]["peak"], -96.)
        with self.assertRaises(ValueError):
            levels.block(silent[:-1], 12.)

    def test_band_separation_even_in_opposite_phase(self):
        for hz, band in ((60, "low"), (1000, "mid"), (12000, "high")):
            data = array("i", [0] * (meters._FRAMES * 12))
            for n in range(meters._FRAMES):
                v = int(2**30 * math.sin(2 * math.pi * hz * n / meters._RATE))
                data[n*12 + 10] = v
                data[n*12 + 11] = -v
            mix = meters._Levels().block(data.tobytes(), 5.)[-1]
            self.assertAlmostEqual(mix["rms"], -9.03, places=2)
            self.assertEqual(max(("low", "mid", "high"), key=mix.get), band)

    def test_alsa_renumbering_and_device_selection(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            def attach(bus, card, port="2.1", product="XONE:96 USB 2"):
                usb = root / "pci" / f"usb{bus}" / f"{bus}-{port}"
                pcm = f"pcmC{card}D0c"
                node = usb / "sound" / f"card{card}" / pcm
                node.mkdir(parents=True)
                for name, value in [("product", product), ("idVendor", "1234"), ("idProduct", "abcd")]:
                    (usb / name).write_text(value)
                (root / pcm).symlink_to(node)
                (root / f"card{card}").symlink_to(node.parent)
                (node.parent / "id").write_text(f"XONE{card}")
            attach(1, 0)
            attach(1, 2, "3", "USB microphone")
            original, = meters._devices(root)
            (root / "pcmC0D0c").unlink()
            attach(4, 3)
            self.assertEqual(meters._devices(root)[original][1], "hw:CARD=XONE3,DEV=0")
            (root / "pcmC3D0c").unlink()
            attach(4, 4, "4")
            self.assertNotIn(original, meters._devices(root))

    def test_off_by_default_and_reject_invalid_settings(self):
        with patch.object(meters.subprocess, "Popen") as popen:
            m = meters.Meters()
            self.assertEqual(m.snapshot(), dict(device="", threshold=-3., state="off", error="", channels=[]))
            for args in [("hw:0", -3), (None, -3), (KEY, True), (KEY, -61),
                         (KEY, 0.1), (KEY, math.nan), (KEY, "-3")]:
                with self.assertRaises(ValueError):
                    m.configure(*args)
            m.configure("", -6)
            m.close()
            popen.assert_not_called()

    def wait_state(self, m, expected):
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline:
            if m.snapshot()["state"] == expected:
                return
            time.sleep(.005)
        self.fail(str(m.snapshot()))

    def test_read_fragments_reconfigure_eof_and_stop(self):
        m = meters.Meters()
        fake = FakeRecorder()
        with patch.object(meters, "_devices", return_value={KEY: ("XONE", PCM)}), \
                patch.object(meters.subprocess, "Popen", return_value=fake) as popen:
            try:
                self.assertEqual(m.devices(), [dict(id=KEY, label="XONE")])
                m.configure(KEY, -3)
                frame = array("i", [2**30, 0] + [0] * 10).tobytes()
                data = frame * meters._FRAMES
                for pos in range(0, len(data), 1997):
                    fake.writer.write(data[pos:pos+1997])
                self.wait_state(m, "live")
                self.assertFalse(m.snapshot()["channels"][0]["alert"])
                m.configure(KEY, -9)
                self.assertTrue(m.snapshot()["channels"][0]["alert"])
                json.dumps(m.snapshot(), allow_nan=False)
                self.assertEqual(popen.call_count, 1)
                args = popen.call_args[0][0]
                self.assertEqual(args[args.index("-D") + 1], PCM)
                self.assertEqual(args[args.index("-c") + 1], "12")
                state, error, stamp, levels = m._latest
                m._latest = (state, error, stamp - 5, levels)
                self.assertEqual(m.snapshot()["channels"], [])
                fake.writer.close()
                self.wait_state(m, "offline")
                self.assertEqual(m.snapshot()["channels"], [])
                m.configure("", -9)
                self.assertTrue(fake.stopped)
                self.assertEqual(m.snapshot()["state"], "off")
            finally:
                m.close()

    def test_unplugged_selection_never_falls_back(self):
        m = meters.Meters()
        with patch.object(meters, "_devices", return_value={"b"*64: ("XONE", PCM)}), \
                patch.object(meters.subprocess, "Popen") as popen:
            try:
                m.configure(KEY, -3)
                self.wait_state(m, "offline")
                popen.assert_not_called()
            finally:
                m.close()

    def test_retry_after_reconnect_only_for_the_configured_endpoint(self):
        m = meters.Meters()
        fake = FakeRecorder()
        devices = {}
        with patch.object(meters, "_devices", return_value=devices), \
                patch.object(meters, "_RETRY_SECONDS", 0.02), \
                patch.object(meters.subprocess, "Popen", return_value=fake) as popen:
            try:
                m.configure(KEY, -3)
                self.wait_state(m, "offline")
                devices[KEY] = ("XONE", PCM)
                fake.writer.write(bytes(meters._BLOCK))
                self.wait_state(m, "live")
                self.assertEqual(popen.call_count, 1)
                self.assertEqual(m.snapshot()["device"], KEY)
                self.assertFalse(any(c["alert"] for c in m.snapshot()["channels"]))
            finally:
                m.close()

    def test_close_when_capture_is_stalled(self):
        m = meters.Meters()
        fake = FakeRecorder()
        started = threading.Event()
        def open_pipe(*args, **kwargs):
            started.set()
            return fake
        with patch.object(meters, "_devices", return_value={KEY: ("XONE", PCM)}), \
                patch.object(meters.subprocess, "Popen", side_effect=open_pipe):
            m.configure(KEY, -3)
            self.assertTrue(started.wait(1))
            m.close()
            self.assertTrue(fake.stopped)
            self.assertEqual(m.snapshot()["state"], "off")


if __name__ == "__main__":
    unittest.main()
