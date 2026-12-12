#!/usr/bin/env python3
"""Assemble an explicitly untested Mac-side Windows package from a verified base image."""

from __future__ import annotations

import argparse
import hashlib
import os
import stat
import struct
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[1]
BASE_ZIP = ROOT / "target/windows-metadata/DJLink-Windows.zip"
BASE_SHA256 = "c672a90d017669c498f2a0f64960bc617169d3a65e27b07cf57dacfc24fd839a"
REPLACE_PATHS = {
    "DJLink/app/README.md": ROOT / "README.md",
    "DJLink/app/LICENSE": ROOT / "LICENSE",
    "DJLink/app/THIRD_PARTY.md": ROOT / "THIRD_PARTY.md",
}
REQUIRED_BASE = (
    "DJLink/DJLink.exe",
    "DJLink/app/DJLink.cfg",
    "DJLink/runtime/bin/java.exe",
    "DJLink/runtime/release",
)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def check_zip_member(info: zipfile.ZipInfo) -> None:
    name = PurePosixPath(info.filename)
    if name.is_absolute() or ".." in name.parts or "\\" in info.filename:
        raise ValueError(f"Chemin inattendu dans le ZIP source : {info.filename}")
    mode = info.external_attr >> 16
    if stat.S_ISLNK(mode):
        raise ValueError(f"Lien symbolique refusé dans le ZIP source : {info.filename}")


def verify_base(path: Path) -> dict[str, zipfile.ZipInfo]:
    checksum_path = path.with_suffix(path.suffix + ".sha256")
    if not path.is_file() or not checksum_path.is_file():
        raise FileNotFoundError(f"ZIP source ou manifeste SHA256 absent : {path}")
    checksum_fields = checksum_path.read_text(encoding="ascii").split()
    if not checksum_fields:
        raise ValueError(f"Manifeste SHA256 vide : {checksum_path}")
    recorded = checksum_fields[0]
    actual = sha256(path)
    if recorded != BASE_SHA256 or actual != BASE_SHA256:
        raise ValueError(f"SHA256 du ZIP source inattendu : manifeste={recorded}, calculé={actual}")

    with zipfile.ZipFile(path) as archive:
        files = {}
        for info in archive.infolist():
            check_zip_member(info)
            if not info.is_dir():
                files[info.filename] = info
        missing = [name for name in REQUIRED_BASE if name not in files]
        if missing:
            raise ValueError("Éléments Windows absents : " + ", ".join(missing))
        for executable in ("DJLink/DJLink.exe", "DJLink/runtime/bin/java.exe"):
            data = archive.read(executable)
            if len(data) < 0x40 or data[:2] != b"MZ":
                raise ValueError(f"L’exécutable Windows ne porte pas la signature PE attendue : {executable}")
            pe_offset = struct.unpack_from("<I", data, 0x3C)[0]
            if data[pe_offset:pe_offset + 4] != b"PE\0\0" or len(data) < pe_offset + 6:
                raise ValueError(f"En-tête PE incomplet : {executable}")
            machine = struct.unpack_from("<H", data, pe_offset + 4)[0]
            if machine != 0x8664:
                raise ValueError(f"L’image de base n’est pas Windows x64 ({machine:#06x}) : {executable}")
        release = archive.read("DJLink/runtime/release").decode("utf-8", errors="replace")
        if 'JAVA_VERSION="17.0.20.1"' not in release or "MODULES=" not in release:
            raise ValueError("Version ou modules du runtime source inattendus")
        config = archive.read("DJLink/app/DJLink.cfg").decode("utf-8", errors="replace")
        if "app.mainclass=local.djlink.WindowsLauncher" not in config:
            raise ValueError("Le lanceur du ZIP source ne correspond pas à WindowsLauncher")
        return files


def check_jar(path: Path) -> None:
    if not path.is_file():
        raise FileNotFoundError(f"JAR local absent : {path}")
    with zipfile.ZipFile(path) as jar:
        if "local/djlink/WindowsLauncher.class" not in jar.namelist():
            raise ValueError("Le JAR final n’inclut pas le lanceur Windows")
        manifest = jar.read("META-INF/MANIFEST.MF").decode("utf-8", errors="replace")
        if "Main-Class: local.djlink.DjLink" not in manifest:
            raise ValueError("Le manifeste du JAR ne contient pas la classe moteur attendue")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--jar", type=Path, default=ROOT / "target/djlink-1.1.0.jar")
    parser.add_argument("--base-zip", type=Path, default=BASE_ZIP)
    args = parser.parse_args()
    jar_path = args.jar.resolve()
    base_path = args.base_zip.resolve()

    verify_base(base_path)
    check_jar(jar_path)
    for relative, source in REPLACE_PATHS.items():
        if not source.is_file():
            raise FileNotFoundError(f"Documentation ou licence absente : {source}")
    documentation = {}
    for source in sorted((ROOT / "docs").glob("*.md")):
        if source.is_file():
            documentation[f"DJLink/app/docs/{source.name}"] = source.read_bytes()
    if not documentation:
        raise FileNotFoundError("Aucun document utilisateur Markdown trouvé dans docs/.")

    run_id = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ") + "-" + os.urandom(4).hex()
    output_dir = ROOT / "target" / f"beta4-local-windows-test-{run_id}"
    output_dir.mkdir(parents=True, exist_ok=False)
    output_zip = output_dir / "DJLink-Windows-beta4-Mac-assembly-UNTESTED.zip"
    output_hash = output_zip.with_suffix(output_zip.suffix + ".sha256")

    replacements = {name: source.read_bytes() for name, source in REPLACE_PATHS.items()}
    # The beta 3 launcher in the legacy base ZIP expects its original classpath.
    replacements["DJLink/app/djlink-1.0.0.jar"] = jar_path.read_bytes()
    replacements.update(documentation)
    with zipfile.ZipFile(base_path) as source, zipfile.ZipFile(output_zip, "x", compression=zipfile.ZIP_DEFLATED) as target:
        written = set()
        for info in source.infolist():
            check_zip_member(info)
            payload = replacements.get(info.filename)
            if payload is None:
                payload = source.read(info.filename) if not info.is_dir() else b""
            else:
                written.add(info.filename)
            target.writestr(info, payload)
        for name, payload in replacements.items():
            if name not in written:
                target.writestr(name, payload, compress_type=zipfile.ZIP_DEFLATED)

    with zipfile.ZipFile(output_zip) as check, zipfile.ZipFile(base_path) as base:
        for relative, expected in replacements.items():
            if check.read(relative) != expected:
                raise IOError(f"Vérification après assemblage échouée : {relative}")
        if check.read("DJLink/runtime/release") != base.read("DJLink/runtime/release"):
            raise IOError("Le runtime Windows a changé pendant l’assemblage")
    digest = sha256(output_zip)
    output_hash.write_text(f"{digest}  {output_zip.name}\n", encoding="ascii")
    print("ZIP de préparation locale créé (assemblage sur Mac, EXE non exécuté) :")
    print(output_zip)
    print(f"SHA256 : {digest}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, ValueError, zipfile.BadZipFile) as error:
        print(f"Erreur : {error}", file=sys.stderr)
        raise SystemExit(1)
