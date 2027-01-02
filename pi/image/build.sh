#!/bin/bash
# Build a regular image file in an isolated mount namespace on native ARM64 Linux.
set -euo pipefail
cd "$(dirname "$0")/../.."
[[ $(uname -sm) == 'Linux aarch64' && -s target/djlink-1.1.0.jar ]]
image=DJLink-Pi-arm64-beta7.img
base=2026-12-24-raspios-trixie-arm64-lite.img.xz
digest=32c714792587ada27dc9fb56fce9fe6f5232705d2321635ee6866078427e8e34
if [[ $# == 0 ]]; then
    work=$(mktemp -d "$PWD/target/image.XXXXXXXX")
    trap 'rm -rf -- "$work"' EXIT
    curl -fsSL --retry 3 "https://downloads.raspberrypi.com/raspios_lite_arm64/images/raspios_lite_arm64-2026-12-24/$base" -o "$work/$base"
    echo "$digest  $work/$base" | sha256sum -c -
    xz -dc "$work/$base" >"$work/$image"
    truncate -s +1536M "$work/$image"
    echo ',+' | sfdisk --no-reread -N2 "$work/$image"
    if [[ -n ${DJLINK_UPDATE_PUBLIC_KEY:-} ]]; then
        cp -- "$DJLINK_UPDATE_PUBLIC_KEY" "$work/update.pub"
    fi
    sudo -n unshare --mount --propagation private bash pi/image/build.sh --mount "$work"
    cd "$work"
    xz -T2 -3 "$image"
    sha256sum "$image.xz" > "$image.xz.sha256"
    mv "$image.xz" "$image.xz.sha256" ../
    exit 0
fi
[[ $EUID == 0 && $1 == --mount && $2 == "$PWD"/target/image.* && -f $2/$image ]]
work=$2
root=$work/root
mkdir "$root"
dev=$(losetup --find --show --partscan "$work/$image")
cleanup() {
    if mountpoint -q "$root"; then umount -R "$root"; fi
    losetup -d "$dev"
}
trap cleanup EXIT
udevadm settle --timeout=30
[[ -b ${dev}p1 && -b ${dev}p2 ]]
e2fsck -pf "${dev}p2" || [[ $? == 1 ]]
resize2fs "${dev}p2"
mount "${dev}p2" "$root"
mount "${dev}p1" "$root/boot/firmware"
# No host disks, sockets, credentials or hardware are exposed in /dev.
mount -t tmpfs -o mode=0755 tmpfs "$root/dev"
for item in null:3 zero:5 random:8 urandom:9; do
    mknod -m 0666 "$root/dev/${item%:*}" c 1 "${item#*:}"
done
ln -s /proc/self/fd "$root/dev/fd"
ln -s /proc/self/fd/0 "$root/dev/stdin"
ln -s /proc/self/fd/1 "$root/dev/stdout"
ln -s /proc/self/fd/2 "$root/dev/stderr"
mount -t proc -o nosuid,nodev,noexec proc "$root/proc"
mount -t tmpfs -o mode=1777 tmpfs "$root/tmp"
mount -t tmpfs tmpfs "$root/run"
mount --bind /etc/resolv.conf "$root/etc/resolv.conf"
stage=$root/tmp/djlink-build
mkdir -p "$stage/target" "$stage/pi/image" "$stage/pi/web"
cp target/djlink-1.1.0.jar "$stage/target/"
cp LICENSE README.md THIRD_PARTY.md "$stage/"
cp pi/*.py pi/djlink-pi.service pi/install.sh "$stage/pi/"
cp pi/web/* "$stage/pi/web/"
if [[ -f "$work/update.pub" ]]; then
    mkdir "$stage/pi/update"
    cp pi/update/{install.sh,update.py,djlink-*.service,djlink-*.socket} "$stage/pi/update/"
    cp "$work/update.pub" "$stage/update.pub"
fi
cp pi/image/{claim.py,djlink-claim.service,djlink-reset.service,prepare.sh} "$stage/pi/image/"
chroot "$root" /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin HOME=/root \
    /bin/bash /tmp/djlink-build/pi/image/prepare.sh
cmp target/djlink-1.1.0.jar "$root/opt/djlink/djlink-1.1.0.jar"
umount -R "$root"
e2fsck -fn "${dev}p2"
