"""Offline release signing and maintenance-only update of the ARM64 Java/Python bridge."""
import argparse
import ctypes
import fcntl
import io
import os
from pathlib import Path
import platform
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import zipfile

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

FORMAT = b"DJLink-Pi-arm64-bridge-v1\0"
LIMIT = 64 * 1024 * 1024
JAR = "djlink-1.1.0.jar"
FILES = (JAR, "README.md", "LICENSE", "THIRD_PARTY.md",
         "pi/server.py", "pi/bridge.py", "pi/meters.py", "pi/identity.py",
         "pi/web/index.html", "pi/web/admin.css", "pi/web/admin.js")
ROOT = Path("/opt")
KEY = Path("/etc/djlink/update.pub")
SERVICE = "djlink-pi.service"


def package(repo, serial, key):
    if not isinstance(key, Ed25519PrivateKey) or not 0 < serial < 2**63:
        raise ValueError("Clé ou numéro de version invalide.")
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        for name in FILES:
            path = repo / "target" / JAR if name == JAR else repo / name
            archive.writestr(name, path.read_bytes())
    payload = FORMAT + serial.to_bytes(8, "big") + stream.getvalue()
    if len(payload) + 64 > LIMIT:
        raise ValueError("Paquet trop grand.")
    return key.sign(payload) + payload


def verify(blob, key, installed):
    if not isinstance(key, Ed25519PublicKey) or not 64 < len(blob) <= LIMIT:
        raise ValueError("Clé ou taille invalide.")
    payload = blob[64:]
    key.verify(blob[:64], payload)
    offset = len(FORMAT)
    serial = int.from_bytes(payload[offset:offset+8], "big")
    if not payload.startswith(FORMAT) or not installed < serial < 2**63:
        raise ValueError("Cible incompatible ou version déjà installée.")
    with zipfile.ZipFile(io.BytesIO(payload[offset+8:])) as archive:
        items = archive.infolist()
        if (sorted(archive.namelist()) != sorted(FILES)
                or any(i.compress_type != zipfile.ZIP_STORED or not i.file_size for i in items)
                or sum(i.file_size for i in items) > LIMIT):
            raise ValueError("Contenu du paquet invalide.")
        # Only write the fixed application files, never archive paths or attributes.
        return serial, {name: archive.read(name) for name in FILES}


def exchange(a, b):
    # Linux renameat2(RENAME_EXCHANGE) keeps /opt/djlink valid even on power loss.
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.renameat2(-100, os.fsencode(a), -100, os.fsencode(b), 2):
        code = ctypes.get_errno()
        raise OSError(code, os.strerror(code))


def sync_dir(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def version(path):
    stamp = path / ".djlink-version"
    return int(stamp.read_text()) if stamp.exists() else 0


def recover(root):
    # The boot unit runs before the bridge, including after an interrupted switch.
    marker = root / ".djlink-pending"
    if not marker.exists():
        return
    serial = int(marker.read_text())
    slot = root / f".djlink-slot-{serial}"
    active = root / "djlink"
    if version(active) == serial:
        exchange(active, slot)
        sync_dir(root)
    marker.unlink()
    sync_dir(root)
    # This is now the unconfirmed candidate, never the active application.
    if version(slot) == serial:
        shutil.rmtree(slot)


def service(action):
    subprocess.run(["/usr/bin/systemctl", action, SERVICE], timeout=30, check=True)


def healthy():
    # server.py writes its PID after the HTTPS and discovery sockets are both bound.
    previous = None
    for _ in range(20):
        time.sleep(1)
        pid = subprocess.check_output(
            ["/usr/bin/systemctl", "show", SERVICE, "-p", "MainPID", "--value"],
            timeout=5, text=True).strip()
        if pid.isdecimal() and pid != "0" and Path(f"/run/djlink/ready-{pid}").is_file():
            if previous == pid:
                return True
            previous = pid
        else:
            previous = None
    return False


def install(root, blob, key, confirm=None):
    active = root / "djlink"
    marker = root / ".djlink-pending"
    if marker.exists() or active.is_symlink() or not (active / "pi/server.py").is_file():
        raise RuntimeError("Installation absente ou mise à jour en attente de récupération.")
    previous = version(active)
    serial, files = verify(blob, key, previous)
    slot = root / f".djlink-slot-{serial}"
    if slot.exists():
        raise RuntimeError("Emplacement de sauvegarde occupé.")
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        stage = Path(tmp) / "app"
        stage.mkdir(mode=0o755)
        if (active / "claim.py").is_file():
            files["claim.py"] = (active / "claim.py").read_bytes()
        files[".djlink-version"] = str(serial).encode()
        for name, data in files.items():
            dest = stage / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            dest.chmod(0o644)
            with dest.open("rb") as f:
                os.fsync(f.fileno())
        for path in (stage / "pi/web", stage / "pi", stage):
            path.chmod(0o755)
            sync_dir(path)
        ticket = Path(tmp) / "pending"
        ticket.write_text(str(serial))
        with ticket.open("rb") as f:
            os.fsync(f.fileno())
        if confirm:
            confirm(serial)
        ticket.rename(marker)
        sync_dir(root)
        try:
            stage.rename(slot)
            sync_dir(root)
        except OSError:
            recover(root)
            raise
    try:
        service("stop")
        exchange(active, slot)
        sync_dir(root)
        service("start")
        if not healthy():
            raise RuntimeError("Le nouveau service ne répond pas.")
    except BaseException:
        recover(root)
        service("restart")
        raise
    marker.unlink()
    sync_dir(root)
    # Keep one known-good release. Only prune the slot created by the previous install.
    old_slot = root / f".djlink-slot-{previous}"
    if previous and old_slot.is_dir() and not old_slot.is_symlink() and (old_slot / "pi/server.py").is_file():
        shutil.rmtree(old_slot, ignore_errors=True)
    return serial


def receive(root, client, key):
    # A single bounded request over a local socket owned by root, never TCP.
    client.settimeout(45)
    with client.makefile("rb") as stream:
        size = int.from_bytes(stream.read(4), "big")
        if not 64 < size <= LIMIT:
            raise ValueError("Taille incorrecte.")
        blob = stream.read(size)
        if len(blob) != size:
            raise ValueError("Transfert interrompu.")

        def confirm(serial):
            client.sendall(f"{serial}\n".encode())
            if stream.read(1) != b"Y":
                raise RuntimeError("Maintenance annulée.")

        try:
            install(root, blob, key, confirm)
        except (ValueError, InvalidSignature, zipfile.BadZipFile):
            client.sendall(b"0\n")
            return


def main():
    parser = argparse.ArgumentParser()
    actions = parser.add_subparsers(dest="action", required=True)
    sign = actions.add_parser("sign")
    sign.add_argument("serial", type=int)
    sign.add_argument("private_key", type=Path)
    sign.add_argument("output", type=Path)
    actions.add_parser("apply")
    actions.add_parser("recover")
    actions.add_parser("receive")
    args = parser.parse_args()
    if args.action == "sign":
        key = serialization.load_pem_private_key(args.private_key.read_bytes(), password=None)
        blob = package(Path(__file__).resolve().parents[2], args.serial, key)
        with args.output.open("xb") as f:
            f.write(blob)
        return
    if os.geteuid() or platform.system() != "Linux" or platform.machine() != "aarch64":
        raise SystemExit("Maintenance réservée à l’administrateur du Pi ARM64.")
    with Path("/run/djlink-update.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if args.action == "recover":
            recover(ROOT)
            return
        key = serialization.load_pem_public_key(KEY.read_bytes())
        if args.action == "receive":
            with socket.socket(fileno=0) as client:
                receive(ROOT, client, key)
            return
        serial = install(ROOT, sys.stdin.buffer.read(LIMIT+1), key)
        print(f"Version applicative {serial} démarrée.")


if __name__ == "__main__":
    main()
