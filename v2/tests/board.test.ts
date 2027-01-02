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
    { h: 1 },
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
