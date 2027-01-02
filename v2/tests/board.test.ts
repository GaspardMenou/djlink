import { Engine } from '../src/engine.ts';
import { resolveDecks, type Source } from '../src/board.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrange, initialBoard, parseBoard, vacant } from '../src/board.ts';

test('écran personnalisé : refuse les collisions et ne conserve que la présentation', () => {
  const { tiles } = initialBoard;
  const first = tiles[0];
  assert.deepEqual(
    parseBoard({ ...initialBoard, operator: 'x', tiles: [{ ...first, onAir: true }, ...tiles.slice(1)] }),
    initialBoard
  );
  for (const field of [
    { x: -1 },
    { x: 1 },
    { w: 0 },
    { y: 48 },
    { h: 0 },
    { kind: 'constructor' },
    { id: 2 },
    { deck: 0 },
    { x: 0.1 },
  ]) {
    assert.throws(() => parseBoard({ revision: 0, tiles: [{ ...first, ...field }, ...tiles.slice(1)] }));
  }
  assert.throws(() => parseBoard({ revision: 0, tiles: [] }));
});

test('déplacement, échange et agrandissement sans recouvrement', () => {
  const { tiles } = initialBoard;
  const swapped = arrange(tiles, { ...tiles[0], y: 2 })!;
  assert.equal(swapped[1].y, 0);
  assert.equal(swapped[0].y, 2);
  const larger = arrange(tiles, { ...tiles[0], w: 12, h: 3 })!;
  assert.equal(parseBoard({ revision: 0, tiles: larger }).tiles.length, tiles.length);
  assert.equal(tiles[0].w, 8);
  assert.equal(vacant([{ ...tiles[0], w: 12, h: 48 }], tiles[0]), undefined);
});

test('formats compacts et voies du mixeur sans doublon', () => {
  const mixer = { ...initialBoard.tiles[2], w: 2, h: 2 };
  const board = { revision: 0, tiles: [mixer] };
  for (const visible of ['auto', [1, 3], [4]]) {
    assert.deepEqual(parseBoard({ revision: 0, tiles: [{ ...mixer, visible }] }).tiles[0].visible, visible);
  }
  for (const visible of ['bad', [], [0], [1, 1], [5], true]) {
    assert.throws(() => parseBoard({ revision: 0, tiles: [{ ...mixer, visible }] }));
  }
  const duplicate = { revision: 0, tiles: [mixer, { ...mixer, id: 9, x: 0 }] };
  assert.throws(() => parseBoard(duplicate));
  assert.deepEqual(parseBoard(duplicate, true), board);
  for (const tile of initialBoard.tiles.filter((t) => ['time', 'air', 'master'].includes(t.kind))) {
    assert.equal(parseBoard({ revision: 0, tiles: [{ ...tile, w: 1, h: 1 }] }).tiles[0].h, 1);
  }
});

test('sources dynamiques : deux groupes, fondu, reprise et perte de signal', () => {
  const decks = new Engine(0).snapshot(0);
  const ids = (source: Source) => resolveDecks({ ...initialBoard.tiles[0], source }, decks).map((d) => d.id);
  assert.deepEqual(ids('pair12'), [1]);
  assert.deepEqual(ids('pair34'), [3]);
  decks[3].playing = true;
  assert.deepEqual(ids('pair34'), [4]);
  decks[1].onAir = decks[2].onAir = true;
  assert.deepEqual(ids('allAir'), [1, 2, 3]);
  assert.deepEqual(ids('pair34'), [3]);
  decks[0].onAir = false;
  assert.deepEqual(ids('pair12'), [2]);
  assert.deepEqual(ids('air1'), [2]);
  assert.deepEqual(ids('air2'), [3]);
  decks[0].master = false;
  decks[2].master = true;
  assert.deepEqual(ids('air1'), [3]);
  assert.deepEqual(ids('air2'), [2]);
  decks[2].online = false;
  decks[1].onAir = null;
  assert.deepEqual(ids('allAir'), []);
  assert.deepEqual(ids('air1'), []);
  assert.deepEqual(ids('air2'), []);
  assert.deepEqual(ids('master'), []);
  assert.deepEqual(ids('pair34'), [4]);
  decks[3].online = false;
  assert.deepEqual(ids('pair34'), []);
});

test('la source est conservée à la sauvegarde, une affectation fixe reste fixe', () => {
  const single = (fields: object) =>
    parseBoard({ revision: 0, tiles: [{ ...initialBoard.tiles[0], ...fields }] }).tiles[0];
  for (const source of ['pair12', 'pair34', 'air1', 'air2', 'master'])
    assert.equal(single({ source }).source, source);
  assert.equal(single({ source: undefined, deck: 4 }).source, undefined);
  for (const source of [null, '', 'other', 'allAir', 1, {}]) assert.throws(() => single({ source }));
  assert.throws(() => single({ kind: 'mixer' }));
  assert.throws(() => single({ kind: 'master' }));
});
