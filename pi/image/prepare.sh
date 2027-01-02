#!/bin/bash
# Called only inside the pinned Raspberry Pi OS root filesystem.
set -euo pipefail
systemd-detect-virt --chroot >/dev/null || { echo "Image chroot required" >&2; exit 1; }
export LC_ALL=C DEBIAN_FRONTEND=noninteractive
[[ $(dpkg --print-architecture) == arm64 ]]
# Never start services, generate device identities or contact the local LAN while building.
printf '#!/bin/sh\nexit 101\n' > /usr/sbin/policy-rc.d
chmod 0755 /usr/sbin/policy-rc.d
sed -i 's|^URIs: http:|URIs: https:|' /etc/apt/sources.list.d/{debian,raspi}.sources
apt-get -o Acquire::Retries=3 -o APT::Update::Error-Mode=any update
apt-get -o Acquire::Retries=3 install -y --no-install-recommends \
    default-jre-headless python3 python3-cryptography openssl alsa-utils avahi-daemon mtools
apt-get clean
rm -rf /var/lib/apt/lists/* /usr/sbin/policy-rc.d

# Preserve first-boot root expansion. This appliance has no interactive account setup.
touch /etc/cloud/cloud-init.disabled
systemctl --root=/ mask userconfig.service ssh.service ssh.socket sshswitch.service \
    regenerate_ssh_host_keys.service getty@tty1.service
usermod --lock --shell /usr/sbin/nologin pi
echo djlink-pi >/etc/hostname
sed -i 's/\<raspberrypi\>/djlink-pi/g' /etc/hosts
sed -i '1s/$/ net.ifnames=0/' /boot/firmware/cmdline.txt
printf '\n[all]\ndtoverlay=disable-wifi\ndtoverlay=disable-bt\n' >> /boot/firmware/config.txt
profile=/etc/NetworkManager/system-connections/djlink.nmconnection
install -m 0600 /dev/null "$profile"
cat > "$profile" <<'PROFILE'
[connection]
id=DJ Link Ethernet
type=ethernet
interface-name=eth0
autoconnect=true
autoconnect-retries=0

[ipv4]
method=auto
link-local=4
may-fail=false

[ipv6]
method=auto
PROFILE
# NetworkManager 1.52+ supports IPv4LL fallback while DHCP remains automatic.
dpkg --compare-versions "$(dpkg-query -W -f='${Version}' network-manager)" ge 1.52
nmcli --offline connection modify connection.id "DJ Link Ethernet" < "$profile" | grep -Fx 'link-local=4'
# The physical enrollment helper alone has access to a deliberately marked USB partition.
groupadd --system djlinkexport
cat >/etc/udev/rules.d/99-djlink-export.rules <<'RULE'
SUBSYSTEM=="block", ENV{DEVTYPE}=="partition", ENV{ID_BUS}=="usb", ENV{ID_FS_LABEL}=="DJLINK", ENV{ID_FS_TYPE}=="vfat", GROUP="djlinkexport", MODE="0660"
RULE
cd /tmp/djlink-build
bash pi/install.sh --image
if [[ -f update.pub ]]; then
    bash pi/update/install.sh update.pub
    systemd-analyze verify --man=no --generators=no djlink-update.socket djlink-recover.service
fi
install -m 0644 pi/image/claim.py /opt/djlink/
install -m 0644 pi/image/djlink-{claim,reset}.service /etc/systemd/system/
systemctl --root=/ enable NetworkManager.service avahi-daemon.service djlink-claim.service djlink-reset.service
for unit in djlink-pi djlink-claim djlink-reset NetworkManager avahi-daemon; do
    systemctl --root=/ is-enabled "$unit.service"
done
systemd-analyze verify --man=no --generators=no djlink-pi.service djlink-claim.service djlink-reset.service
# Exercise the target runtime, without running the HTTPS server or accessing hardware.
cd /opt/djlink/pi
runuser -u djlink -- python3 -B -c 'import server, meters, identity, bridge'
runuser -u djlink -- java -Djava.awt.headless=true -cp ../djlink-1.1.0.jar local.djlink.StageBridge --ports
test -z "$(ls -A /var/lib/djlink)"
test ! -e /boot/firmware/ssh
test -e /boot/firmware/kernel_2712.img
test -e /boot/firmware/kernel8.img
echo uninitialized >/etc/machine-id
rm -f /etc/ssh/ssh_host_* /var/lib/systemd/random-seed /var/lib/NetworkManager/secret_key
