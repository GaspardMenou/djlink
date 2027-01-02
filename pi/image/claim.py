"""One-time enrollment on tty1 or explicitly marked removable media. No network or log."""
from pathlib import Path
import os
import stat
import subprocess
import time

ROOT = Path("/var/lib/djlink")
DEVICE = Path("/dev/disk/by-label/DJLINK")
MARKER = "::DJLINK-SETUP.TXT"
OUTPUT = "::DJLINK-ACCESS.TXT"


def export(device, data):
    # mtools reads FAT directly. Never mount, follow filesystem links or replace a file.
    def run(tool, *args, content=None):
        return subprocess.run([tool, "-i", str(device), *args], input=content,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                              timeout=5).returncode == 0
    if not run("mdir", MARKER) or run("mdir", OUTPUT):
        return False
    if not run("mcopy", "-D", "s", "-", OUTPUT, content=data):
        return False
    with open(device, "rb+") as stream:
        os.fsync(stream.fileno())
    return True


def read_code():
    # Ignore accidental links or special files, and never write raw controls to the terminal.
    fd = os.open(ROOT / "first-access.txt", os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or not 1 <= info.st_size <= 1024:
            return None
        data = stream.read(1025)
        if all(c == 10 or 32 <= c <= 126 for c in data):
            return data
    return None


def main():
    shown = None
    copied = False
    while not (ROOT / "settings.json").exists():
        try:
            data = read_code()
            if data and shown != data:
                print("\033[2J\033[HDJ LINK    /    PREMIER ACCES\n\n" + data.decode("ascii"), flush=True)
                shown = data
            # Only this helper belongs to the group granted write access by our USB rule.
            if data and not copied and DEVICE.exists():
                dev = DEVICE.resolve(strict=True)
                if (stat.S_ISBLK(dev.stat().st_mode) and os.access(dev, os.R_OK | os.W_OK)
                        and not (ROOT / "settings.json").exists()):
                    copied = export(dev, data)
                    if copied:
                        print("DJLINK-ACCESS.TXT copie sur la cle USB.", flush=True)
        except (OSError, subprocess.TimeoutExpired):
            pass
        time.sleep(2)
    print("\033[2J\033[3J\033[H", end="", flush=True)


if __name__ == "__main__":
    main()
