import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine.ts';
import type { Action, Deck } from '../src/protocol.ts';

const T = 5_000;
const deck = (engine: Engine, now: number, id: number): Deck => engine.snapshot(now)[id - 1]!;

test('état initial', () => {
  const decks = new Engine(T).snapshot(T);
  assert.deepEqual(
    decks.map((d) => d.id),
    [1, 2, 3, 4]
  );
  assert.deepEqual(
    decks.map((d) => d.playing),
    [true, true, false, false]
  );
  assert.deepEqual(
    decks.map((d) => d.master),
    [true, false, false, false]
  );
  assert.deepEqual([decks[0]!.bpm, decks[1]!.bpm], [200, 200]);
  assert.equal(decks[0]!.loop, null);
  assert.equal(decks[1]!.loop!.size, 4);
  assert.equal(decks[1]!.loop!.end! - decks[1]!.loop!.start!, 1_200);
  for (const d of decks) {
    assert.ok(d.online && d.title && d.artist);
    assert.ok(d.duration >= 180_000 && d.duration <= 300_000);
    assert.ok(Math.abs(d.position / d.duration - 0.5) < 0.05);
    assert.equal(d.cues.length, 4);
    assert.ok(d.cues.every((c, i) => c >= 0 && c < d.duration && (i === 0 || c > d.cues[i - 1]!)));
  }
});

test('lecture, pause et copies indépendantes', () => {
  const engine = new Engine(T);
  const before = engine.snapshot(T);
  const after = engine.snapshot(T + 500);
  assert.equal(after[0]!.position, before[0]!.position + 500);
  assert.equal(after[2]!.position, before[2]!.position);
  after[0]!.position = 0;
  after[0]!.cues[0] = 99;
  after[1]!.loop!.end = 0;
  assert.equal(deck(engine, T + 500, 1).position, before[0]!.position + 500);
  assert.equal(deck(engine, T + 500, 1).cues[0], 0);
  assert.ok(deck(engine, T + 500, 2).loop!.end! > 0);
});

test('boucle ¼ temps : 75 ms et retours multiples, identiques quel que soit le pas', () => {
  const coarse = new Engine(T),
    fine = new Engine(T);
  for (const engine of [coarse, fine]) engine.apply({ type: 'loop', deck: 1, size: 0.25 }, T);
  const { start, end } = deck(coarse, T, 1).loop!;
  assert.equal(end! - start!, 75);
  for (let t = 1; t <= 1_000; t++) {
    const p = deck(fine, T + t, 1).position;
    assert.ok(p >= start! && p < end!);
  }
  assert.equal(deck(coarse, T + 1_000, 1).position, start! + (1_000 % 75));
  assert.equal(deck(fine, T + 1_000, 1).position, start! + (1_000 % 75));
  assert.equal(deck(coarse, T + 1_050, 1).position, start!);
});

test('changement de longueur, sortie et boucle inconnue', () => {
  const engine = new Engine(T);
  const start = deck(engine, T, 2).loop!.start!;
  engine.apply({ type: 'loop', deck: 2, size: 1 }, T + 1_000);
  assert.deepEqual(deck(engine, T + 1_000, 2).loop, { size: 1, start, end: start + 300 });
  assert.equal(deck(engine, T + 1_000, 2).position, start + 100);
  engine.apply({ type: 'loop', deck: 2, size: 'unknown' }, T + 1_000);
  assert.deepEqual(deck(engine, T + 1_000, 2).loop, { size: 'unknown', start: null, end: null });
  assert.ok(deck(engine, T + 60_000, 2).position < start + 2_400);
  const held = deck(engine, T + 60_000, 2).position;
  engine.apply({ type: 'exit', deck: 2 }, T + 60_000);
  assert.equal(deck(engine, T + 70_000, 2).position, held + 10_000);
  assert.throws(() => engine.apply({ type: 'exit', deck: 2 }, T + 70_000), /aucune boucle/);
});

test('pause, cue et seek annulent la boucle', () => {
  const actions: Action[] = [
    { type: 'pause', deck: 2 },
    { type: 'cue', deck: 2, index: 3 },
    { type: 'seek', deck: 2, position: 1_000 },
  ];
  for (const action of actions) {
    const engine = new Engine(T);
    engine.apply(action, T);
    assert.equal(deck(engine, T, 2).loop, null);
    assert.equal(deck(engine, T, 2).playing, action.type !== 'pause');
  }
  const engine = new Engine(T);
  engine.apply({ type: 'cue', deck: 3, index: 1 }, T);
  assert.equal(deck(engine, T + 100, 3).position, deck(engine, T + 100, 3).cues[1]);
  assert.throws(() => engine.apply({ type: 'loop', deck: 3, size: 1 }, T + 100), /pause/);
});

test('perte puis reprise sans relancer', () => {
  const engine = new Engine(T);
  engine.apply({ type: 'toggleOnline', deck: 1 }, T + 200);
  const lost = deck(engine, T + 200, 1);
  assert.deepEqual([lost.online, lost.playing, lost.master, lost.loop], [false, false, false, null]);
  assert.throws(() => engine.apply({ type: 'play', deck: 1 }, T + 300), /hors ligne/);
  engine.apply({ type: 'toggleOnline', deck: 1 }, T + 5_000);
  const back = deck(engine, T + 9_000, 1);
  assert.deepEqual([back.online, back.playing, back.position], [true, false, lost.position]);
});

test('master unique, fin de morceau et reset', () => {
  const engine = new Engine(T);
  engine.apply({ type: 'master', deck: 3 }, T);
  assert.deepEqual(
    engine.snapshot(T).map((d) => d.master),
    [false, false, true, false]
  );
  const end = deck(engine, T + 600_000, 1);
  assert.deepEqual([end.position, end.playing], [end.duration, false]);
  assert.throws(() => engine.apply({ type: 'play', deck: 1 }, T + 600_000), /fin du morceau/);
  engine.apply({ type: 'reset' }, T + 700_000);
  assert.deepEqual(engine.snapshot(T + 700_000), new Engine(T).snapshot(T));
});

test('entrées invalides rejetées sans modifier l’état', () => {
  const engine = new Engine(T);
  const before = engine.snapshot(T);
  const invalid: unknown[] = [
    null,
    undefined,
    'play',
    {},
    { type: 'boom', deck: 1 },
    { type: 'onAir', deck: 1, value: 'false' },
    { type: 'onAir', deck: 1, value: 1 },
    { type: 'fader', deck: 1, value: -1 },
    { type: 'fader', deck: 1, value: 128 },
    { type: 'fader', deck: 1, value: 0.1 },
    { type: 'fader', deck: 1, value: '0' },
    { type: 'fader', deck: 1 },
    { type: 'play' },
    { type: 'play', deck: 0 },
    { type: 'play', deck: '1' },
    { type: 'loop', deck: 1, size: 2 },
    { type: 'loop', deck: 1, size: '4' },
    { type: 'cue', deck: 1, index: 4 },
    { type: 'cue', deck: 1, index: -1 },
    { type: 'cue', deck: 1, index: 1.5 },
    { type: 'cue', deck: 1, index: 'length' },
    { type: 'seek', deck: 1, position: -1 },
    { type: 'seek', deck: 1, position: NaN },
    { type: 'seek', deck: 1, position: 1e9 },
  ];
  for (const action of invalid) {
    assert.throws(() => engine.apply(action as Action, T), Error, JSON.stringify(action));
  }
  assert.deepEqual(engine.snapshot(T), before);
  assert.throws(() => new Engine(NaN));
  assert.throws(() => engine.snapshot(T - 1), /monotone/);
  assert.throws(() => engine.snapshot(Infinity));
});

test('antenne, fader, master et lecture restent indépendants, y compris pendant un fondu', () => {
  const engine = new Engine(T);
  const state = () => engine.snapshot(T).map((d) => [d.onAir, d.fader]);
  assert.deepEqual(state(), [
    [true, 119],
    [false, 38],
    [false, 0],
    [null, null],
  ]);
  engine.apply({ type: 'fader', deck: 2, value: 127 }, T);
  assert.deepEqual(state()[1], [false, 127]);
  engine.apply({ type: 'onAir', deck: 2, value: true }, T);
  assert.deepEqual(state().slice(0, 2), [
    [true, 119],
    [true, 127],
  ]);
  engine.apply({ type: 'master', deck: 3 }, T);
  engine.apply({ type: 'pause', deck: 2 }, T);
  engine.apply({ type: 'fader', deck: 2, value: null }, T);
  assert.deepEqual(state()[1], [true, null]);
  engine.apply({ type: 'onAir', deck: 1, value: null }, T);
  assert.deepEqual(state()[0], [null, 119]);
});

test('la perte de source invalide les deux indications, même après reconnexion', () => {
  const engine = new Engine(T);
  for (const online of [false, true]) {
    engine.apply({ type: 'toggleOnline', deck: 1 }, T);
    const d = deck(engine, T, 1);
    assert.deepEqual([d.online, d.onAir, d.fader], [online, null, null]);
    if (!online) assert.throws(() => engine.apply({ type: 'fader', deck: 1, value: 0 }, T));
  }
});
