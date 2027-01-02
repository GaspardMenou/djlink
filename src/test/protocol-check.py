"""Small synthetic captures for the offline status adapters."""
import io
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts/protocol'))
from compare import normalize, read_packets


def capture():
    status = bytearray(292)
    status[:11] = b'Qspt1WmJOL\x0a'
    status[11:17] = b'XDJ-AZ'
    status[0x21] = status[0x24] = status[0x28] = 1
    status[0x29] = 7
    status[0x2a] = 1
    status[0x7b] = 4
    status[0x89] = 0x40
    struct.pack_into('>I', status, 0x2c, 88)
    struct.pack_into('>H', status, 0x92, 20000)
    frame = bytearray(42)
    frame[12:15] = bytes.fromhex('080045')
    frame[23] = 17
    struct.pack_into('>H', frame, 16, 320)
    struct.pack_into('>HH', frame, 36, 50002, 300)
    return struct.pack('<IHHIIII', 0xa1b2c3d4, 2, 4, 0, 0, 65535, 1) + struct.pack('<4I', 20, 200, 334, 334) + frame + status


raw = capture()
assert len(list(read_packets(io.BytesIO(raw)))) == 1
try:
    list(read_packets(io.BytesIO(raw[:-1])))
    raise AssertionError('Accepted a truncated packet')
except ValueError:
    pass
rows = [('java', '65535', '-1'), ('go', '0', '4294967295'), ('js', 'null', 'null')]
for engine, bpm, beat in rows:
    d = normalize(f'1 88 1 7 1 4 false false true {bpm} 0 {beat} 0'.split(), engine)
    assert d['beatNumber'] is None and d['bpm100'] is None and d['slot'] == 7
with tempfile.TemporaryDirectory() as tmp:
    source, dest = Path(tmp)/'demo.pcap', Path(tmp)/'demo.jsonl'
    source.write_bytes(raw)
    subprocess.run([sys.executable, ROOT/'scripts/protocol/compare.py', source, '--export', dest, *sys.argv[1:]], check=True)
    event = json.loads(dest.read_bytes())
    assert event['atUs'] == 0 and event['v'] == 0
    assert event['data']['slot'] == 7 and event['data']['playState'] == 4 and event['data']['bpm100'] == 20000
