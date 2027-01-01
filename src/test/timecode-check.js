const assert = require('node:assert/strict');
const Segment = require('../main/resources/web/timecode.js');
const DjSimulation = require('../main/resources/web/simulation.js');
const sim = new DjSimulation('hybrid');
const snapshot = (at, change = {}, generation = 'players') => {
  const deck = {...sim.stateAt(at).decks[0], positionAgeMs:0, transportRevision:1, ...change};
  return {at, requestedAt:at, deck, key:Segment.key(deck, generation)};
};
const sample = snapshot(0);
for (const field of ['source','trackType']) for (const value of ['NO_TRACK','UNKNOWN',null])
  assert.equal(snapshot(0,{[field]:value}).key, '', 'Cannot bind an unidentified medium');
const cfg = {key:sample.key, start:56000, end:60000, fps:25, offset:0};
const tc = new Segment();
assert.equal(tc.read(0), null);
assert.equal(tc.arm(cfg, sample, 0), true);
assert.equal(tc.read(0), '00:00:56:00');
assert.equal(tc.read(39), '00:00:56:00');
assert.equal(tc.read(40), '00:00:56:01');
assert.equal(tc.arm({...cfg, offset:2}, sample, 40), false, 'no replacement while armed');
tc.update(snapshot(120, {pitch:50}), 120);
assert.equal(tc.read(200), '00:00:56:06', 'advance from position and pitch');
tc.stop();
assert.equal(tc.read(210), null);

for (const fps of [24,25,30]) {
  const offset = fps * 3600;
  assert.ok(tc.arm({...cfg, fps, offset}, sample, 0));
  for (let at=0; at<4000; at+=100) tc.update(snapshot(at), at);
  assert.equal(tc.read(3999), '01:00:59:' + (fps-1));
  assert.equal(tc.read(4000), null);
  assert.equal(tc.reason, 'Fin du segment');
  assert.equal(tc.config, null);
  assert.equal(Segment.format(86400*fps - 1,fps), '23:59:59:' + (fps-1));
}
assert.ok(tc.arm({...cfg, offset:-1400}, sample, 0));
assert.equal(tc.read(0), '00:00:00:00');
tc.stop();
for (const bad of [{start:-1}, {start:60000}, {end:240001}, {end:NaN}, {offset:0.5},
    {fps:29.97}, {offset:-1401}, {offset:86400*25}, {key:''}, {key:'other'}])
  assert.equal(tc.arm({...cfg,...bad}, sample, 0), false);
assert.equal(tc.arm(cfg, snapshot(4000), 4000), false);
assert.ok(tc.arm({...cfg, start:56100}, sample, 0));
assert.equal(tc.read(105), null, 'must observe entry before displaying');
tc.update(snapshot(120),120);
assert.equal(tc.read(120), '00:00:56:03');
tc.stop();

for (const change of [{trackId:99}, {sourceGeneration:'new'}, {sourcePlayer:2}, {number:2},
    {trackType:'other'}, {source:'other'}, {statusAvailable:false}, {online:false}, {conflict:true},
    {reverse:true}, {slipping:true}, {emergencyLoop:true}, {looping:true}, {ended:true}, {playing:false},
    {position:30000}, {position:58000}, {position:null}, {positionPrecise:false}, {positionAgeMs:500},
    {network:{ageMs:600}}, {transportRevision:2}, {pitch:NaN}]) {
  assert.ok(tc.arm(cfg,sample,0));
  tc.update(snapshot(120,change),120);
  assert.equal(tc.config, null, JSON.stringify(change));
  tc.update(snapshot(240),240);
  assert.equal(tc.read(240), null, 'no automatic rearming');
}
for (const replacement of [null, snapshot(100, {}, 'replacement'), snapshot(600)]) {
  assert.ok(tc.arm(cfg,sample,0));
  tc.update(replacement,replacement?.at || 100);
  assert.equal(tc.config,null);
}
assert.equal(tc.arm(cfg, snapshot(0, {positionAgeMs:450}), 60), false);
assert.ok(tc.arm(cfg, snapshot(0,{positionAgeMs:200}), 0));
assert.equal(tc.read(300), null);
assert.ok(tc.arm(cfg,sample,0));
for (let t=100;t<=500;t+=100) tc.update(snapshot(t,{position:56000}),t);
assert.equal(tc.config,null,'stalled position with fresh status');
assert.ok(tc.arm(cfg,sample,0));
tc.update(snapshot(100,{master:false, onAir:false, bpm:128}),100);
assert.equal(tc.read(100),'00:00:56:02','tempo and master cannot select timecode');
console.log('OK — prepared segments, signed offset, frame boundaries, interruptions and no automatic restart.');
