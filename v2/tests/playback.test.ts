import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine.ts';
import { observe, positionAt, signalTimeout, type Timing } from '../web/playback.ts';

const stamp = (at: number, seq: number) => ({ session: 'pi', at, seq });

test('défilement à 60 et 120 Hz malgré les retards, rafales et états manquants', () => {
  for (const rate of [60, 120]) {
    const engine = new Engine(0);
    // One clock starts on the Pi well before the client loads. Multiple frames arrive together.
    const arrivals = [
      [0, 0],
      [100, 130],
      [200, 202],
      [300, 984],
      [400, 984],
      [500, 984],
      [900, 984],
      [1000, 1011],
      [1100, 1100],
    ];
    let timing: Timing | undefined;
    let deck = engine.snapshot(0)[0];
    const initial = deck.position;
    let previous = initial;
    let i = 0;
    for (let n = 0; n < rate * 2; n++) {
      const wall = (n * 1000) / rate;
      while (i < arrivals.length && arrivals[i][1] <= wall) {
        const [at, received] = arrivals[i++];
        timing = observe(timing, stamp(at + 7200000, i), received)!;
        deck = engine.snapshot(at)[0];
      }
      const position = positionAt({ ...deck, timing: timing! }, wall);
      assert.ok(Math.abs(position - initial - wall) < 1);
      if (n) assert.ok(Math.abs(position - previous - 1000 / rate) < 0.4);
      previous = position;
    }
  }
});

test('correction progressive sans marche arrière quand le premier paquet a pris du retard', () => {
  const engine = new Engine(0);
  const start = observe(undefined, stamp(0, 1), 250)!;
  const next = observe(start, stamp(300, 2), 310)!;
  const before = positionAt({ ...engine.snapshot(0)[0], timing: start }, 310);
  const d = { ...engine.snapshot(300)[0], timing: next };
  assert.equal(positionAt(d, 310), before);
  assert.ok(Math.abs(positionAt(d, 810) - before - 510) < 0.001);
  assert.ok(positionAt(d, 810) > positionAt(d, 809));
});

test('boucle de 75 ms, sortie, cue, pause, fin, signal perdu et boucle inconnue', () => {
  const engine = new Engine(0);
  engine.apply({ type: 'loop', deck: 2, size: 0.25 }, 0);
  const timing = observe(undefined, stamp(0, 1), 15000)!;
  const d = { ...engine.snapshot(0)[1], timing };
  assert.equal(positionAt(d, 15000 + 75 * 12 + 12), d.position + 12);
  assert.equal(
    positionAt({ ...d, loop: { size: 'unknown', start: null, end: null } }, 15100),
    d.position + 100
  );
  assert.equal(positionAt({ ...d, online: false }, 15200), d.position);
  engine.apply({ type: 'exit', deck: 2 }, 912);
  const exit = { ...engine.snapshot(912)[1], timing: observe(timing, stamp(912, 2), 15950)! };
  assert.ok(Math.abs(positionAt(exit, 15950) - exit.position - 38) < 0.01);
  engine.apply({ type: 'cue', deck: 2, index: 1 }, 1000);
  const cue = { ...engine.snapshot(1000)[1], timing: observe(exit.timing, stamp(1000, 3), 16000)! };
  assert.ok(Math.abs(positionAt(cue, 16000) - d.cues[1]) < 1);
  assert.equal(positionAt({ ...cue, playing: false }, 16800), cue.position);
  assert.equal(positionAt({ ...cue, position: cue.duration - 5 }, 16800), cue.duration);
});

test('un état périmé ne prolonge pas le signal, une nouvelle session repart de son propre temps', () => {
  const timing = observe(undefined, stamp(4400, 12), 100)!;
  assert.equal(observe(timing, stamp(4500, 12), 201), undefined);
  assert.equal(observe(timing, stamp(4300, 13), 201), undefined);
  assert.equal(observe(timing, stamp(4500, 14), 2000), undefined);
  const d = { ...new Engine(0).snapshot(0)[0], timing };
  assert.equal(positionAt(d, 10000), d.position + signalTimeout);
  const reset = observe(timing, { session: 'new', at: 10, seq: 1 }, 3000)!;
  assert.equal(positionAt({ ...d, timing: reset }, 3010), d.position + 10);
});

test('au réveil de la tablette, le temps écoulé sur le serveur ne se rattrape pas au ralenti', () => {
  const first = observe(undefined, stamp(0, 1), 200)!;
  const awake = observe(first, stamp(60000, 601), 300)!;
  const deck = new Engine(0).snapshot(60000)[0];
  assert.equal(positionAt({ ...deck, timing: awake }, 310), deck.position + 10);
});
