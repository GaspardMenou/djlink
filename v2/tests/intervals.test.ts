import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Intervals } from '../web/intervals.ts';

test('le maximum des intervalles expire après 30 s, même sans autre échantillon', () => {
  const values = new Intervals();
  values.sample(0);
  assert.equal(values.peak(0), null);
  for (const t of [100, 800, 800, 820, 1100, 1200]) values.sample(t);
  assert.equal(values.peak(1200), 700);
  assert.equal(values.peak(30800), 280);
  assert.equal(values.peak(31100), 100);
  assert.equal(values.peak(31200), null);
});

test('la veille ne crée pas une fausse coupure et les mesures sont indépendantes', () => {
  const frames = new Intervals();
  const states = new Intervals();
  for (const t of [100, 116.6, 133.3]) frames.sample(t);
  for (const t of [100, 200]) states.sample(t);
  assert.equal(frames.peak(200), 17);
  assert.equal(states.peak(200), 100);
  frames.reset();
  frames.sample(60000);
  assert.equal(frames.peak(60000), null);
  frames.sample(60008);
  assert.equal(frames.peak(60008), 8);
});
