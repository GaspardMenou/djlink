import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configuredMixer, MixerMonitor } from '../src/mixer.ts';
import { Engine } from '../src/engine.ts';

const ip = '192.0.2.3';
function packet(name: string, type: number, length: number) {
  const b = Buffer.alloc(length);
  b.write('Qspt1WmJOL');
  b[10] = type;
  b.write(name, 11);
  return b;
}
function read(m: MixerMonitor, now = 0) {
  const decks = new Engine(0).snapshot(0);
  m.apply(decks, now);
  return decks.map((d) => [d.onAir, d.fader]);
}
const empty = Array.from({ length: 4 }, () => [null, null]);

test('aucune ouverture par défaut et routage DJM explicite', () => {
  assert.equal(configuredMixer({}), undefined);
  assert.throws(() => configuredMixer({ DJLINK_MIXER_MODEL: 'DJM-A9' }));
  assert.throws(() => new MixerMonitor('DJM-A9', 'invalid', '1,2,3,4'));
  for (const s of [undefined, '1,1,3,4', '1,2,3,5', '1,2,3', '0,0,0,0', '1,2,3,']) {
    assert.throws(() => new MixerMonitor('DJM-A9', ip, s));
  }
});

test('XDJ-AZ : seule la diffusion des statuts frais de chaque deck est exploitable', () => {
  const mixer = new MixerMonitor('XDJ-AZ', ip);
  const p = packet('XDJ-AZ', 0x0a, 292);
  p[33] = 1;
  p[137] = 0x08;
  mixer.ingest(p, 50002, ip, 0);
  p[33] = 2;
  p[137] = 0x40;
  mixer.ingest(p, 50002, ip, 600);
  mixer.ingest(packet('XDJ-AZ', 0x39, 248), 50002, ip, 900);
  mixer.ingest(packet('XDJ-AZ', 0x20, 44), 50004, ip, 1000);
  assert.deepEqual(read(mixer, 1000), [
    [true, null],
    [false, null],
    [null, null],
    [null, null],
  ]);
  assert.deepEqual(read(mixer, 1500), [
    [null, null],
    [false, null],
    [null, null],
    [null, null],
  ]);
  assert.deepEqual(read(mixer, 2100), empty);
});

test('A9 : la position et la diffusion expirent séparément, zéro et inconnu sont distincts', () => {
  const mixer = new MixerMonitor('DJM-A9', ip, '2,1,0,4');
  const f = packet('DJM-A9', 0x39, 248);
  f[47] = 255;
  f[71] = 0;
  f[95] = 220;
  f[119] = 128;
  mixer.ingest(f, 50002, ip, 0);
  assert.deepEqual(read(mixer), [
    [null, 0],
    [null, 127],
    [null, null],
    [null, 64],
  ]);
  const air = packet('DJM-A9', 3, 45);
  air[36] = 1;
  air[39] = 1;
  mixer.ingest(air, 50001, ip, 1000);
  assert.deepEqual(read(mixer, 1000), [
    [false, 0],
    [true, 127],
    [null, null],
    [true, 64],
  ]);
  assert.deepEqual(read(mixer, 1500), [
    [false, null],
    [true, null],
    [null, null],
    [true, null],
  ]);
  assert.deepEqual(read(mixer, 2500), empty);
});

test('V10 : voies 5 et 6, y compris les indicateurs décalés', () => {
  const mixer = new MixerMonitor('DJM-V10', ip, '5,6,3,4');
  const air = packet('DJM-V10', 3, 53);
  air[46] = 1;
  const f = packet('DJM-V10', 0x39, 248);
  f[143] = 255;
  f[167] = 64;
  mixer.ingest(air, 50001, ip, 0);
  mixer.ingest(f, 50001, ip, 0);
  assert.deepEqual(read(mixer), [
    [false, 127],
    [true, 32],
    [false, 0],
    [false, 0],
  ]);
  const decks = new Engine(0).snapshot(0);
  decks[0].online = false;
  mixer.apply(decks, 0);
  assert.deepEqual([decks[0].onAir, decks[0].fader], [null, null]);
});

test('aucune position issue d’une autre table, d’un paquet incomplet ou d’un niveau audio', () => {
  const mixer = new MixerMonitor('DJM-A9', ip, '1,2,3,4');
  const f = packet('DJM-A9', 0x39, 248);
  mixer.ingest(f, 50002, '192.0.2.4', 0);
  mixer.ingest(f, 50004, ip, 0);
  mixer.ingest(f.subarray(0, 200), 50001, ip, 0);
  mixer.ingest(packet('DJM-V10', 0x39, 248), 50002, ip, 0);
  mixer.ingest(packet('DJM-A9', 0x58, 524), 50001, ip, 0);
  f[0] = 0;
  mixer.ingest(f, 50002, ip, 0);
  const invalid = packet('DJM-A9', 3, 45);
  invalid[38] = 255;
  mixer.ingest(invalid, 50001, ip, 0);
  assert.deepEqual(read(mixer), empty);
});
