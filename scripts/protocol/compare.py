"""Rejeu local des statuts 0x0a de 292 octets. Aucun trafic réseau, aucune donnée exportée par défaut."""
import argparse
import collections
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
JAR = HERE.parents[1] / 'target/djlink-1.1.0.jar'
RUST_MANIFEST = HERE.parents[1] / 'v2/rust/Cargo.toml'
GO = '7b4df19df210c3b742d824cc26a1191df0ad91768523ff8ccb05f84c786e6feb'
JS = 'd2a008e77f25a95430bfc5b6d3a77242524a641cd47becf6aebc3d43286098f9'
FIELDS = 'deck trackId sourcePlayer slot trackType playState onAir sync master bpm100 beatInBar beatNumber packet'.split()


def read_packets(stream):
    header = stream.read(24)
    if len(header) != 24 or header[:4] != b'\xd4\xc3\xb2\xa1' or struct.unpack_from('<I', header, 20)[0] != 1:
        raise ValueError('PCAP classique Ethernet little-endian en microsecondes requis')
    while record := stream.read(16):
        if len(record) != 16:
            raise ValueError('En-tête tronqué')
        sec, us, size, original = struct.unpack('<4I', record)
        if size > 1_048_576 or us >= 1_000_000:
            raise ValueError('Enregistrement invalide')
        frame = stream.read(size)
        if len(frame) != size:
            raise ValueError('Trame tronquée')
        if original != size or size < 53 or frame[12:14] != b'\x08\x00' or frame[14] >> 4 != 4 or frame[23] != 17:
            continue
        udp = 14 + (frame[14] & 15) * 4
        if udp < 34 or udp + 19 > size or int.from_bytes(frame[20:22], 'big') & 0x3fff:
            continue
        port, length = struct.unpack_from('>HH', frame, udp + 2)
        if length < 19 or udp + length > min(size, 14 + int.from_bytes(frame[16:18], 'big')):
            continue
        data = frame[udp + 8:udp + length]
        if data.startswith(b'Qspt1WmJOL'):
            yield sec * 1_000_000 + us, port, data


def pinned(path, digest):
    source = path.read_bytes()
    if hashlib.sha256(source).hexdigest() != digest:
        raise ValueError(f'Version du décodeur inattendue dans {path.name}')
    return source


def normalize(row, engine):
    if len(row) != len(FIELDS):
        raise ValueError('Nombre de champs inattendu')
    event = {k: json.loads(v) for k, v in zip(FIELDS, row)}
    if event['bpm100'] == {'java': 65535, 'go': 0, 'js': None, 'rust': None}[engine]:
        event['bpm100'] = None
    if event['beatNumber'] == {'java': -1, 'go': 4294967295, 'js': None, 'rust': None}[engine]:
        event['beatNumber'] = None
    return event


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('capture', type=Path)
    parser.add_argument('--go', type=Path, help='status.go de prolink-go')
    parser.add_argument('--js', type=Path, help='parser.cjs de pro-dj-link-monitor')
    parser.add_argument('--rust', action='store_true', help='Décodeur Rust hors ligne (v2/rust/Cargo.toml)')
    parser.add_argument('--export', type=Path, help='Fichier JSONL local à créer, contient les identifiants de piste')
    args = parser.parse_args()
    counts = collections.Counter()
    records = []
    with args.capture.open('rb') as stream:
        for ts, port, data in read_packets(stream):
            kind = (port, data[10], len(data))
            counts[kind] += 1
            if kind == (50002, 10, 292):
                if len(records) >= 100_000:
                    raise ValueError('Découper la capture en blocs de 100 000 statuts au maximum')
                records.append((ts, data))
    for (port, kind, size), count in sorted(counts.items()):
        print(f'UDP {port} 0x{kind:02x} {size} octets × {count}')
    if not records:
        raise SystemExit('Aucun statut compatible')
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        payload = b''.join(data for _, data in records)
        commands = {'java': ['java', '-cp', tmp + os.pathsep + str(JAR), 'StatusReader']}
        subprocess.run(['javac', '-proc:none', '--release', '17', '-cp', str(JAR), '-d', tmp,
                        str(HERE / 'StatusReader.java')], check=True)
        if args.go:
            src = pinned(args.go, GO).replace(b'package prolink', b'package main', 1)
            (folder/'status.go').write_bytes(src)
            shutil.copy(HERE/'reader.go', folder)
            subprocess.run(['go', 'build', '-o', 'decode.exe', 'reader.go', 'status.go'], check=True, cwd=tmp,
                           env={**os.environ, 'GOPROXY': 'off', 'GOTOOLCHAIN': 'local'})
            commands['go'] = [str(folder/'decode.exe')]
        if args.js:
            (folder/'parser.cjs').write_bytes(pinned(args.js, JS))
            shutil.copy(HERE/'reader.cjs', folder)
            commands['js'] = ['node', 'reader.cjs']
        if args.rust:
            if not RUST_MANIFEST.is_file():
                raise FileNotFoundError(f'Manifeste Rust introuvable : {RUST_MANIFEST}')
            commands['rust'] = ['cargo', 'run', '--quiet', '--locked', '--offline', '--manifest-path', str(RUST_MANIFEST)]
        events = []
        for engine, command in commands.items():
            output = subprocess.check_output(command, cwd=tmp, input=payload).decode().splitlines()
            if len(output) != len(records):
                raise ValueError(f'{engine} a omis des statuts')
            for i, line in enumerate(output):
                status = normalize(line.split(), engine)
                if engine == 'java':
                    events.append(dict(v=0, kind='deck.status', seq=i, atUs=records[i][0]-records[0][0], data=status))
                else:
                    for key in FIELDS:
                        if status[key] != events[i]['data'][key]:
                            raise ValueError(f'Divergence {engine} au statut {i}, champ {key}')
        print(f"{len(events)} statuts, {len(FIELDS)} champs normalisés, décodeurs {', '.join(commands)}")
        if args.export:
            with args.export.open('x', encoding='utf-8') as out:
                for event in events:
                    print(json.dumps(event, separators=(',', ':')), file=out)


if __name__ == '__main__':
    main()
