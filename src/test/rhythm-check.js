const assert = require('node:assert/strict');
const Rhythm = require('../main/resources/web/rhythm.js');
const DjSimulation = require('../main/resources/web/simulation.js');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

const sim = new DjSimulation('hybrid');
const analyze = (ms, bars) => Rhythm.analyze(sim.stateAt(ms), bars);
assert.deepEqual(Rhythm.analyze(null), {rows:[], reference:null, projection:null});
const first = analyze(0, 4);
assert.equal(first.rows.length, 3);
assert.equal(first.reference.source.id, 'cdj:1');
assert.equal(first.rows[2].deltaBpm, -2);
assert.equal(first.rows[2].deltaPhase, null);
assert.equal(first.rows[2].quality, 'Tempo seul');
assert.deepEqual(first.projection, {beatMs:400, barMs:1600, phraseMs:1600, bar:36, beat:1, meter:4});
assert.equal(analyze(0, 8).projection.phraseMs, 8000);
assert.equal(analyze(0, 16).projection.phraseMs, 20800);
assert.equal(analyze(0, 12).projection.phraseMs, null);
near(analyze(375).projection.beatMs, 25);
near(analyze(400).projection.beatMs, 400);
for (const attrs of [{beat:2}, {beatNumber:0}, {trackType:'UNANALYZED'}, {looping:true}, {beatAt:null}]) {
  const snapshot = sim.stateAt(0);
  Object.assign(snapshot.decks[0], attrs);
  const projection = Rhythm.analyze(snapshot).projection;
  assert.equal(projection.beatMs, 400);
  assert.equal(projection.barMs, null);
  assert.equal(projection.phraseMs, null);
}
for (const flag of ['reverse','slipping','emergencyLoop','ended','conflict']) {
  const snapshot = sim.stateAt(0);
  snapshot.decks[0][flag] = true;
  assert.equal(Rhythm.analyze(snapshot).projection, null, flag);
}

assert.ok(sim.selectReference('midi:live', true, 8000));
assert.equal(sim.selectReference('cdj:1', false, 8000), false);
assert.equal(sim.stateAt(8000).lightReference.revision, 1);
assert.equal(analyze(8000).reference.pattern, 'A1');
assert.equal(analyze(8000).reference.pending, 'A2');
assert.equal(analyze(9500).reference.pending, null, 'Cancelled intent must disappear');
assert.equal(analyze(14000).reference.pending, 'B1');
assert.equal(analyze(15500).reference.pattern, 'B1');
assert.equal(analyze(15500).reference.pending, null);
const changed = sim.stateAt(14000);
changed.sources[2].pattern = 'Replacement';
assert.equal(Rhythm.analyze(changed).reference.pending, null, 'Stale intent from previous clip');
changed.sources[2].pending = {from:'Replacement', name:'Next', confirmed:false};
assert.equal(Rhythm.analyze(changed).reference.pending, null);
assert.equal(analyze(0).projection, null, 'Clock without Start');
assert.equal(analyze(18000).projection, null, 'Stopped with clock');
assert.equal(analyze(18000).reference.pattern, null);
assert.equal(analyze(18000).reference.pending, null);
assert.equal(analyze(22500).projection, null, 'Lost reference');
assert.equal(analyze(35000).reference, null, 'New session cannot inherit old selection');
assert.equal(analyze(35000).rows[0].deltaBpm, null);
assert.ok(sim.selectReference('midi:live', false, 35000));
assert.equal(analyze(35000).reference, null, 'Unlock must not implicitly rebind');
assert.ok(sim.selectReference('cdj:2', true, 35000));
assert.equal(analyze(35000).reference.source.id, 'cdj:2');
assert.equal(sim.stateAt(35000).decks[0].master, true);
assert.equal(sim.stateAt(35000).outputBpm, null);

const live = {id:'midi:live', sessionId:'s1', kind:'midi', transport:'playing', fresh:true, origin:'direct',
  ageMs:0, bpm:120, phase:.95};
const link = {...live, id:'bridge:pi:link:session', kind:'link', sessionId:'s2', peers:2, phase:.05,
  origin:'bridge', bpm:148, transport:'unknown'};
const snapshot = {referenceId:live.id, sources:[live,link], bridge:{id:'pi',connected:true}};
const view = () => Rhythm.analyze(snapshot);
near(view().rows[1].deltaPhase, .1);
assert.equal(view().rows[1].deltaBpm, 28);
assert.equal(view().projection.barMs, null, 'No time signature from MIDI');
near(view().projection.beatMs, 25);
live.ageMs = 10;
near(view().projection.beatMs, 15);
live.ageMs = 26;
assert.equal(view().projection, null, 'No invented beat after an observation gap');
live.ageMs = 0;
live.phase = .25;
live.grid = {meter:3,beatIndex:5};
near(view().projection.barMs, 375);
live.bpm = 150;
near(view().projection.barMs, 300);
snapshot.bridge.connected = false;
assert.equal(view().rows[1].deltaBpm, null);
snapshot.bridge.connected = true;
snapshot.referenceId = link.id;
assert.equal(view().projection, null, 'Transport unknown');
link.transport = 'playing';
assert.equal(view().projection.meter, null, 'No meter inferred from Link');
link.peers = 0;
assert.equal(view().projection, null);
link.peers = 1;
snapshot.sources.push({...link});
assert.equal(view().reference, null, 'Duplicate ID');
assert.equal(view().projection, null);
console.log('OK — comparison, reference lock, phase wrap, beat/bar/phrase projections and cancelled clips.');
