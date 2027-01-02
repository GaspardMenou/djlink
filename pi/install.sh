#!/bin/bash
# Existing Raspberry Pi OS installation. No network, hostname, SSH or console reconfiguration.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $EUID != 0 || $(uname -m) != aarch64 || ! -e /etc/debian_version ]]; then
    echo "Installation réservée à Debian ARM64, avec sudo." >&2
    exit 1
fi
for required in pi/{server,bridge,meters,identity}.py pi/web/{index.html,admin.js,admin.css} target/djlink-1.1.0.jar; do
    [[ -s $required ]] || { echo "Fichier absent : $required" >&2; exit 1; }
done
# The image builder enters a chroot with packages already installed.
offline=false
if [[ ${1:-} == --image ]]; then
    systemd-detect-virt --chroot >/dev/null || { echo "Une image exige un chroot." >&2; exit 1; }
    offline=true
elif [[ $# != 0 ]]; then
    echo "Usage: sudo bash pi/install.sh" >&2
    exit 1
fi
if getent passwd djlink >/dev/null; then
    [[ $(getent passwd djlink | cut -d: -f6,7) == /var/lib/djlink:/usr/sbin/nologin && $(id -gn djlink) == djlink ]] ||
        { echo "Compte djlink déjà utilisé par une autre application." >&2; exit 1; }
else
    useradd --system --user-group --home-dir /var/lib/djlink --no-create-home --shell /usr/sbin/nologin djlink
fi
if ! $offline; then
    apt-get update
    apt-get install -y --no-install-recommends default-jre-headless python3 python3-cryptography openssl alsa-utils avahi-daemon
fi
command -v keytool >/dev/null
java -version
python3 -c 'from cryptography.hazmat.primitives.serialization import pkcs12'
install -d -o djlink -g djlink -m 0700 /var/lib/djlink
install -d -m 0755 /opt/djlink/pi/web
install -m 0644 target/djlink-1.1.0.jar README.md LICENSE THIRD_PARTY.md /opt/djlink/
for file in pi/*.py; do
    [[ $file == pi/test_* ]] || install -m 0644 "$file" /opt/djlink/pi/
done
install -m 0644 pi/web/* /opt/djlink/pi/web/
install -m 0644 pi/djlink-pi.service /etc/systemd/system/
if $offline; then
    systemctl --root=/ enable djlink-pi.service
else
    systemctl daemon-reload
    systemctl enable --now avahi-daemon.service
    systemctl enable djlink-pi.service
    systemctl restart djlink-pi.service
    printf 'https://%s.local:8444/\nPremier accès : sudo cat /var/lib/djlink/first-access.txt\n' "$(hostname -s)"
fi
