"""Local device identity and single-administrator enrollment. No default credentials."""
import datetime
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import tempfile
import threading
import time

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization as ser
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import pkcs12


def put(path, data):
    """Replace within a private directory. Never expose a partial config on power loss."""
    if isinstance(data, str):
        data = data.encode()
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        try:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
            os.replace(f.name, path)
        finally:
            Path(f.name).unlink(missing_ok=True)
    fd = os.open(path.parent, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def fingerprint(der):
    return hashlib.sha256(der).hexdigest()


def code_for(pc, pi):
    digest = fingerprint(pc + pi)[:16].upper()
    return "-".join(digest[i:i+4] for i in range(0, 16, 4))


def make_identity(root):
    path = root / "identity.p12"
    password = root / "password"
    if not path.exists():
        if (root / "settings.json").exists():
            raise RuntimeError("Identité absente. Restaurer les données privées du Pi.")
        key = ec.generate_private_key(ec.SECP256R1())
        subject = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "DJ Link Pi")])
        now = datetime.datetime.now(datetime.timezone.utc)
        # Some offline boards return to the image date after a power cycle.
        earliest = datetime.datetime(2026, 12, 22, tzinfo=datetime.timezone.utc)
        cert = (x509.CertificateBuilder().subject_name(subject).issuer_name(subject)
                .public_key(key.public_key()).serial_number(x509.random_serial_number())
                .not_valid_before(min(earliest, now - datetime.timedelta(days=1)))
                .not_valid_after(now + datetime.timedelta(days=3650))
                .add_extension(x509.SubjectAlternativeName([x509.DNSName("djlink-pi.local")]), critical=False)
                .sign(key, hashes.SHA256()))
        secret = secrets.token_urlsafe(32).encode()
        put(password, secret)
        put(path, pkcs12.serialize_key_and_certificates(
            b"pi", key, cert, None, ser.BestAvailableEncryption(secret)))
    key, cert, _ = pkcs12.load_key_and_certificates(path.read_bytes(), password.read_bytes())
    put(root / "server.pem", cert.public_bytes(ser.Encoding.PEM) + key.private_bytes(
        ser.Encoding.PEM, ser.PrivateFormat.PKCS8, ser.NoEncryption()))
    return cert.public_bytes(ser.Encoding.DER)


def password_hash(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 600_000).hex()


class Store:
    def __init__(self, root):
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.root = root
        self.lock = threading.RLock()
        self.der = make_identity(root)
        self.file = root / "settings.json"
        self.data = json.loads(self.file.read_text()) if self.file.exists() else {}
        self.first = root / "first-access.txt"
        self.session = None
        self.failures = []
        self.setup = None
        if not self.data:
            if self.first.exists():
                self.setup = self.first.read_text().splitlines()[-1]
            else:
                self.new_setup()
        else:
            self.first.unlink(missing_ok=True)

    def new_setup(self):
        self.setup = secrets.token_hex(10).upper()
        put(self.first, "DJ Link | https://djlink-pi.local:8444\n"
            "SHA-256 : " + fingerprint(self.der).upper() +
            "\nCode de premiere connexion (usage unique) :\n" + self.setup + "\n")

    def save(self, **changes):
        data = {**self.data, **changes}
        put(self.file, json.dumps(data))
        self.data = data

    def trusted(self, device):
        return bool(device and self.data.get("browser") and hmac.compare_digest(
            self.data["browser"], fingerprint(device.encode())))

    def logged_in(self, device, session):
        return bool(self.trusted(device) and self.session and
                    time.monotonic() < self.until and
                    hmac.compare_digest(self.session, session))

    def login(self, device, password, code):
        # After enrollment other browsers cannot consume the administrator's retries.
        if not self.setup and not self.trusted(device):
            raise PermissionError()
        now = time.monotonic()
        self.failures = [t for t in self.failures if now - t < 60]
        if len(self.failures) >= 6:
            raise BlockingIOError()
        self.failures.append(now)
        if not isinstance(password, str) or not 12 <= len(password) <= 128:
            raise ValueError("Mot de passe de 12 à 128 caractères requis.")
        if self.setup:
            if not isinstance(code, str) or not hmac.compare_digest(self.setup.encode(), code.strip().upper().encode()):
                raise PermissionError()
            salt = secrets.token_hex(16)
            device = secrets.token_urlsafe(32)
            self.save(salt=salt, auth=password_hash(password, salt), browser=fingerprint(device.encode()))
            self.setup = None
            self.first.unlink(missing_ok=True)
        elif not self.trusted(device) or not hmac.compare_digest(
                self.data["auth"], password_hash(password, self.data["salt"])):
            raise PermissionError()
        self.session = secrets.token_urlsafe(32)
        self.until = time.monotonic() + 8 * 3600
        self.failures.clear()
        return device, self.session

    def change_password(self, old, new):
        if not isinstance(new, str) or not 12 <= len(new) <= 128:
            raise ValueError("Mot de passe de 12 à 128 caractères requis.")
        if not isinstance(old, str) or not hmac.compare_digest(
                self.data["auth"], password_hash(old, self.data["salt"])):
            raise PermissionError()
        salt = secrets.token_hex(16)
        self.save(salt=salt, auth=password_hash(new, salt))
        self.session = None
