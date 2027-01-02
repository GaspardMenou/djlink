#!/bin/bash
# CI-only. Boot the installed services (not the kernel) on an ephemeral copy.
set -euo pipefail
if [[ $# == 1 ]]; then
    [[ $(uname -sm) == 'Linux aarch64' && -s $1 && $EUID != 0 ]]
    scratch=$(mktemp -d)
    trap 'rm -rf -- "$scratch"' EXIT
    xz -dc "$1" > "$scratch/disk"
    sudo -n timeout 185 unshare --mount --mount-proc --pid --fork --kill-child --uts --net \
        bash "$0" --isolated "$scratch" "$(id -u)" "$(id -g)" "$JAVA_HOME"
    exit
fi
[[ $1 == --isolated && $$ == 1 && $(ip -o link show | wc -l) == 1 ]]
scratch=$2
root=$scratch/pi
mkdir "$root"
dev=$(losetup --find --show --partscan "$scratch/disk")
trap 'losetup -d "$dev"' EXIT
udevadm settle --timeout=20
mount "${dev}p2" "$root"
mount -t proc proc "$root/proc"
mount -t tmpfs tmpfs "$root/run"
mount -t tmpfs tmpfs "$root/dev"
for item in null:3 zero:5 random:8 urandom:9; do
    mknod -m 0666 "$root/dev/${item%:*}" c 1 "${item#*:}"
done
ln -s /proc/self/fd "$root/dev/fd"
mkdir -p "$root/run/dbus" "$root/run/djlink"
chown --reference="$root/var/lib/djlink" "$root/run/djlink"
chroot "$root" dbus-uuidgen --ensure=/etc/machine-id 2>/dev/null || \
    chroot "$root" dbus-uuidgen > "$root/etc/machine-id"

# A second namespace holds the Pi, with no route to host interfaces.
ip link set lo up
unshare --net sleep infinity &
pi=$!
for i in {1..100}; do
    [[ $(readlink /proc/self/ns/net) != "$(readlink /proc/$pi/ns/net)" ]] && break
    sleep .05
done
[[ $(readlink /proc/self/ns/net) != "$(readlink /proc/$pi/ns/net)" ]]
ip link add djltest0 type veth peer name eth0 netns "$pi"
ip link set djltest0 up
ip addr add 169.254.72.1/16 brd + dev djltest0
on_pi() { nsenter -t "$pi" -n -- "$@"; }
on_pi ip link set lo up
on_pi ip link set eth0 up
on_pi mount -t sysfs -o ro sysfs "$root/sys"
on_pi chroot "$root" dbus-daemon --system --fork
on_pi chroot "$root" NetworkManager --no-daemon --log-level=INFO &
on_pi chroot --userspec=djlink:djlink "$root" /usr/bin/python3 -B /opt/djlink/pi/server.py &
for i in {1..60}; do
    [[ -s $root/var/lib/djlink/first-access.txt ]] && on_pi chroot "$root" nmcli -g NAME con show | grep -Fxq 'DJ Link Ethernet' && break
    sleep .5
done
on_pi chroot "$root" nmcli -g ipv4.method,ipv4.link-local con show 'DJ Link Ethernet'
on_pi chroot "$root" nmcli device set eth0 managed yes
on_pi chroot "$root" nmcli --wait 0 con up 'DJ Link Ethernet'
mkdir "$scratch/desktop"
chown "$3:$4" "$scratch/desktop"
chmod 711 "$scratch"
python3 -u pi/image/test_network.py "$root" "$3" "$4" "$5" "$pi" || {
    on_pi ip -4 addr show eth0
    on_pi chroot "$root" nmcli device
    exit 1
}
