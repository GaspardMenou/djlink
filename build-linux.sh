#!/usr/bin/env bash
set -euo pipefail

if (( $# > 1 )); then
    echo "Usage : $0 [nouveau-dossier-de-sortie]" >&2
    exit 2
fi
if [[ $(uname -s) != Linux || $(uname -m) != x86_64 ]]; then
    echo 'La construction requiert un hôte Linux x86_64.' >&2
    exit 1
fi

repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
if [[ -n ${JAVA_HOME:-} ]]; then
    jdk_bin=$JAVA_HOME/bin
else
    javac_path=$(command -v javac) || { echo 'JDK 17+ introuvable.' >&2; exit 1; }
    jdk_bin=$(dirname -- "$(readlink -f -- "$javac_path")")
fi
for tool in java javac jlink jpackage; do
    if [[ ! -x $jdk_bin/$tool ]]; then
        echo "Outil JDK introuvable dans $jdk_bin : $tool" >&2
        exit 1
    fi
done
jdk_version=$("$jdk_bin/jlink" --version)
if [[ ! $jdk_version =~ ^[0-9]+ ]] || (( BASH_REMATCH[0] < 17 )); then
    echo "JDK 17+ requis. Version détectée : $jdk_version" >&2
    exit 1
fi
export PATH="$jdk_bin:$PATH"

if (( $# == 1 )); then
    mkdir -p -- "$(dirname -- "$1")"
    mkdir -- "$1"
    output=$(cd -- "$1" && pwd)
else
    mkdir -p -- "$repo/target"
    output=$(mktemp -d "$repo/target/beta7-linux-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
artifact=DJLink-Linux-x86_64-beta7.tar.gz
jar=djlink-1.1.0.jar

python3 "$repo/build.py"
mkdir -- "$work/input"
cp -- "$repo/target/$jar" "$work/input/"

"$jdk_bin/jlink" --add-modules java.base,java.desktop,java.logging,java.sql,java.naming,java.net.http,jdk.httpserver,jdk.unsupported,jdk.crypto.ec \
    --strip-debug --no-header-files --no-man-pages --output "$work/runtime"
"$jdk_bin/jpackage" --type app-image --name DJLink --input "$work/input" --main-jar "$jar" \
    --main-class local.djlink.LinuxLauncher --runtime-image "$work/runtime" --dest "$work" \
    --app-version 1.1.0 --vendor DJLink --icon "$repo/assets/DJLink.png"

app=$work/DJLink
cp -- "$repo/README.md" "$repo/LICENSE" "$repo/THIRD_PARTY.md" "$app/"
mkdir -- "$app/docs"
cp -- "$repo"/docs/*.md "$app/docs/"

tar -czf "$work/$artifact" -C "$work" DJLink
extracted="$work/extrait avec espaces"
mkdir -- "$extracted"
tar -xzf "$work/$artifact" -C "$extracted"
unpacked=$extracted/DJLink
test -x "$unpacked/bin/DJLink"
test -x "$unpacked/lib/runtime/bin/java"
test -s "$unpacked/lib/runtime/release"
test -s "$unpacked/lib/app/$jar"
cmp -- "$repo/assets/DJLink.png" "$unpacked/lib/DJLink.png"
for doc in "$app/README.md" "$app/LICENSE" "$app/THIRD_PARTY.md" "$app"/docs/*.md; do
    cmp -- "$doc" "$unpacked/${doc#"$app/"}"
done
"$unpacked/bin/DJLink" --check

(cd -- "$work" && sha256sum "$artifact" > "$artifact.sha256")
mv -- "$app" "$work/$artifact" "$work/$artifact.sha256" "$output/"
printf 'Image Linux : %s/DJLink\nArchive : %s/%s\nSHA256 : %s/%s.sha256\n' \
    "$output" "$output" "$artifact" "$output" "$artifact"
