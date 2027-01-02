#!/bin/bash
# Provision a trusted release key separately from the mutable application.
set -euo pipefail
[[ $EUID = 0 && $(uname -sm) = "Linux aarch64" && $# = 1 && -s /opt/djlink/pi/server.py ]]
python3 -I - "$1" <<'PY'
from pathlib import Path
import sys
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
key = Path(sys.argv[1]).read_bytes()
parsed = serialization.load_pem_public_key(key)
if not isinstance(parsed, Ed25519PublicKey) or key.strip() != parsed.public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo).strip():
    sys.exit("Une clé publique Ed25519 en PEM est nécessaire.")
PY
base=$(dirname "$0")
install -d -m 0755 /etc/djlink /usr/local/lib/djlink
install -m 0644 "$1" /etc/djlink/update.pub
install -m 0644 "$base/update.py" /usr/local/lib/djlink/
install -m 0644 "$base"/djlink-{recover.service,update.socket,update@.service} /etc/systemd/system/
if systemd-detect-virt --chroot >/dev/null; then
    systemctl --root=/ enable djlink-recover.service djlink-update.socket
else
    systemctl daemon-reload
    systemctl enable djlink-recover.service
    systemctl enable --now djlink-update.socket
fi
