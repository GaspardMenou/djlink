"""Optional local Xone:96 metering. Only aggregate levels leave the capture thread."""

import hashlib
import math
import os
from pathlib import Path
import re
import select
import subprocess
import threading
import time


_RETRY_SECONDS = 2
_RATE = 48000
_FRAMES = _RATE // 10
_BLOCK = _FRAMES * 12 * 4  # 100 ms of interleaved S32_LE on Raspberry Pi OS ARM64
_PAIRS = (("1", 0), ("2", 2), ("3", 4), ("4", 6), ("mix", 10))
_LO = 1 - math.exp(-2 * math.pi * 250 / _RATE)
_HI = 1 - math.exp(-2 * math.pi * 4000 / _RATE)


def _devices(root=Path("/sys/class/sound")):
    """Map persistent USB identities to current ALSA capture endpoints, never 'default'."""
    result = {}
    for pcm in sorted(root.glob("pcmC*D*c")):
        match = re.fullmatch(r"pcmC(\d+)D(\d+)c", pcm.name)
        if not match:
            continue
        card, endpoint = match.groups()
        try:
            usb = next(p for p in pcm.resolve(strict=True).parents if (p / "idVendor").is_file())
            product = (usb / "product").read_text().strip()
            if not re.search(r"xone[ :_-]*96(?![0-9])", product, re.IGNORECASE):
                continue
            serial = (usb / "serial").read_text().strip() if (usb / "serial").exists() else ""
            # Linux can renumber the USB bus and ALSA cards across boots.
            controller = usb.parent
            while re.fullmatch(r"usb[0-9]+|[0-9]+-[0-9.]+", controller.name):
                controller = controller.parent
            port = usb.name.partition("-")[2]
            identity = "|".join((str(controller), port, (usb / "idVendor").read_text().strip(),
                                 (usb / "idProduct").read_text().strip(), serial, endpoint))
            card_id = (root / ("card" + card) / "id").read_text().strip()
            if not re.fullmatch(r"[a-zA-Z0-9_-]+", card_id):
                continue
        except (OSError, RuntimeError, StopIteration, UnicodeError):
            continue  # Disconnected, unreadable, or not a USB device.
        key = hashlib.sha256(identity.encode()).hexdigest()
        result[key] = (f"{product} · USB {usb.name} · PCM {endpoint}", f"hw:CARD={card_id},DEV={endpoint}")
    return result


def _db(power):
    return round(10 * math.log10(max(power, 10 ** -9.6)), 2)


class _Levels:
    """RMS and sample peaks per stereo pair, plus two continuous one-pole crossovers."""

    def __init__(self):
        self.filters = [(0., 0.)] * 12
        self.peaks = {key: [] for key, _ in _PAIRS}

    def block(self, data, now):
        if len(data) != _BLOCK:
            raise ValueError("Bloc audio incomplet")
        samples = memoryview(data).cast("i")
        result = []
        for key, offset in _PAIRS:
            energies = []
            peak = low = mid = high = 0.
            for channel in (offset, offset + 1):
                a, b = self.filters[channel]
                energy = 0.
                for raw in samples[channel::12]:
                    x = raw * (1.0 / 2147483648)
                    a += _LO * (x - a)
                    b += _HI * (x - b)
                    energy += x * x
                    low += a * a
                    mid += (b - a) * (b - a)
                    high += (x - b) * (x - b)
                    if abs(x) > peak:
                        peak = abs(x)
                self.filters[channel] = (a, b)
                energies.append(energy / _FRAMES)
            # Retain short peaks across slower web refreshes. Never retain PCM.
            window = [(t, x) for t, x in self.peaks[key] if now - t < 1]
            window.append((now, peak))
            self.peaks[key] = window
            held = max(x for _, x in window)
            result.append(dict(id=key, left=_db(energies[0]), right=_db(energies[1]),
                               rms=_db(sum(energies) / 2), peak=_db(held * held),
                               low=_db(low / (2 * _FRAMES)), mid=_db(mid / (2 * _FRAMES)),
                               high=_db(high / (2 * _FRAMES))))
        return result


class Meters:
    """One explicitly selected Xone:96. Loss clears levels and retries only that device."""

    def __init__(self):
        self._lock = threading.Lock()
        self._device = ""
        self._threshold = -3.
        self._stop = threading.Event()
        self._thread = None
        self._latest = ("off", "", 0., [])

    def devices(self):
        return [dict(id=key, label=label) for key, (label, _) in _devices().items()]

    def configure(self, device: str, threshold: float):
        if not isinstance(device, str) or (device and not re.fullmatch("[a-f0-9]{64}", device)):
            raise ValueError("Identifiant audio invalide")
        if type(threshold) not in (int, float) or not -60 <= threshold <= 0:
            raise ValueError("Seuil audio attendu entre −60 et 0 dBFS")
        with self._lock:
            self._threshold = float(threshold)
            if device == self._device:
                return
            self._shutdown()
            if device:
                self._device = device
                self._latest = ("connecting", "", 0., [])
                self._stop.clear()
                self._thread = threading.Thread(target=self._run, name="xone-levels", daemon=True)
                self._thread.start()

    def snapshot(self):
        with self._lock:
            state, error, stamp, levels = self._latest
            if state == "live" and time.monotonic() - stamp > 1:
                state, error, levels = "offline", "Signal USB interrompu", []
            return dict(device=self._device, threshold=self._threshold, state=state, error=error,
                        channels=[dict(row, alert=row["peak"] >= self._threshold) for row in levels])

    def close(self):
        with self._lock:
            self._shutdown()

    def _shutdown(self):
        if self._thread:
            self._stop.set()
            self._thread.join()
            self._thread = None
        self._device = ""
        self._latest = ("off", "", 0., [])

    def _run(self):
        while not self._stop.is_set():
            endpoint = _devices().get(self._device)
            error = "Xone:96 déconnectée ou port USB différent"
            if endpoint:
                try:
                    self._capture(endpoint[1])
                except FileNotFoundError:
                    error = "arecord absent. Installer alsa-utils."
                except OSError:
                    error = "Audio indisponible. Vérifier USB, accès, occupation et format 12 canaux."
            self._latest = ("offline", error, 0., [])
            self._stop.wait(_RETRY_SECONDS)

    def _capture(self, pcm):
        cmd = ["arecord", "-q", "-N", "--fatal-errors", "-D", pcm, "-t", "raw",
               "-c", "12", "-r", str(_RATE), "-f", "S32_LE", "-B", "200000"]
        with subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, bufsize=0) as process:
            try:
                fd = process.stdout.fileno()
                levels = _Levels()
                data = bytearray()
                deadline = time.monotonic() + 2
                verify = 0.
                while not self._stop.is_set():
                    if time.monotonic() > deadline:
                        raise TimeoutError()
                    if not select.select([fd], [], [], 0.1)[0]:
                        continue
                    chunk = os.read(fd, _BLOCK - len(data))
                    if not chunk:
                        raise OSError("Entrée audio fermée")
                    data.extend(chunk)
                    if len(data) == _BLOCK:
                        now = time.monotonic()
                        if now >= verify:
                            if _devices().get(self._device, ("", ""))[1] != pcm:
                                raise OSError("Entrée USB remplacée")
                            verify = now + 1
                        self._latest = ("live", "", now, levels.block(data, now))
                        data.clear()
                        deadline = now + 1
            finally:
                process.terminate()
                try:
                    process.wait(timeout=0.5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
