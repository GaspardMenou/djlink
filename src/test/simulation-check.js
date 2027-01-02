const assert = require('node:assert/strict');
const DjSimulation = require('../main/resources/web/simulation.js');

const simulation = new DjSimulation();
const initial = simulation.stateAt(0);
assert.equal(simulation.durationMs, 120000);
assert.notEqual(simulation.sourceGeneration, new DjSimulation().sourceGeneration);
assert.deepEqual(simulation.stateAt(120000), initial, 'The session repeats after two minutes');
assert.deepEqual(simulation.stateAt(-1), simulation.stateAt(119999));
assert.throws(() => simulation.stateAt(NaN), TypeError);
assert.notStrictEqual(simulation.stateAt(0), initial);
assert.notStrictEqual(simulation.stateAt(0).decks[0], initial.decks[0]);
initial.decks[0].title = 'mutated';
assert.notEqual(simulation.stateAt(0).decks[0].title, 'mutated');

for (const time of [0, 19999, 20000, 30000, 55000, 60000, 65000, 70000, 77000, 85000, 90000, 119999]) {
  const state = simulation.stateAt(time);
  assert.equal(state.decks.length, 4);
  assert.equal(state.decks.filter(d => d.master).length, 1);
  assert.equal(state.decks.find(d => d.master).number, state.selectedDeck);
  assert.equal(state.settings.midi, -1);
  assert.equal(state.settings.osc, false);
  assert.equal(state.midiActive, false);
  assert.equal(state.outputBpm, null);
  assert.equal(typeof state.linkMessage, 'string');
  for (const deck of state.decks) {
    assert.ok(deck.trackId && deck.title && deck.artist && deck.statusAvailable);
    assert.ok(deck.position >= 0 && deck.position <= deck.duration * 1000);
    assert.ok(deck.beat >= 1 && deck.beat <= 4);
    assert.ok(deck.cues.length > 0);
    if (deck.looping) assert.ok(deck.position >= deck.loopStart && deck.position < deck.loopEnd);
  }
}
assert.deepEqual(simulation.stateAt(0).decks.filter(d => d.onAir).map(d => d.number), [1, 2]);
assert.deepEqual([0, 30000, 60000, 90000].map(t => simulation.stateAt(t).selectedDeck), [1, 2, 3, 4]);
assert.equal(simulation.stateAt(19999).decks[2].playing, false);
assert.equal(simulation.stateAt(20000).decks[2].playing, true);
assert.ok(simulation.stateAt(55000).decks[2].position - simulation.stateAt(54999).decks[2].position > 10000, 'Seek jumps forward');
assert.equal(simulation.stateAt(65000).decks[2].looping, true);
assert.equal(simulation.stateAt(77000).decks[2].looping, false);
assert.ok(Math.abs(simulation.stateAt(77000).decks[2].position - simulation.stateAt(76999).decks[2].position - 1) < 0.001);
assert.equal(simulation.stateAt(85000).decks[3].playing, false);
assert.equal(simulation.stateAt(90000).decks[3].playing, true);
assert.equal(simulation.waveFor(0), null);
for (let number = 1; number <= 4; number++) {
  const wave = simulation.waveFor(number);
  assert.equal(wave.duration, 240000);
  assert.equal(wave.samples.length, 24000);
  assert.ok(wave.samples.length * 8000 / wave.duration >= 700, 'At least 700 samples in an eight-second window');
  assert.ok(wave.samples.some(sample => sample[0] === 0));
  assert.ok(wave.samples.some(sample => sample[0] >= 28));
  const colors = new Set();
  for (const sample of wave.samples) {
    assert.equal(sample.length, 4);
    assert.ok(Number.isInteger(sample[0]) && sample[0] >= 0 && sample[0] <= 31);
    assert.ok(sample.slice(1).every(channel => Number.isInteger(channel) && channel >= 0 && channel <= 255));
    colors.add(sample.slice(1).join(','));
  }
  assert.ok(colors.size >= 4);
}
assert.notDeepEqual(simulation.waveFor(1).samples.slice(0, 500), simulation.waveFor(2).samples.slice(0, 500));
// Bands are parallel to the samples, and one spectrum always has one color, whatever the track.
const full = new DjSimulation(6), spectra = new Map();
for (let number = 1; number <= 6; number++) {
  const wave = full.waveFor(number);
  assert.equal(wave.bandSource, 'simulation');
  assert.equal(wave.bands.length, wave.samples.length);
  wave.bands.forEach((levels, i) => {
    assert.ok(levels.length === 3 && levels.every(v => Number.isInteger(v) && v >= 0 && v <= 31));
    const key = levels.join(), color = wave.samples[i].slice(1).join();
    if (!spectra.has(key)) spectra.set(key, color);
    assert.equal(color, spectra.get(key));
  });
}
assert.deepEqual(new DjSimulation(6).waveFor(3), full.waveFor(3), 'Deterministic material');

// Hot cues A to D start audibly different sections, on a bar, in both tempos.
for (const session of [full, new DjSimulation('hybrid')]) {
  for (const deck of session.stateAt(0).decks) {
    const wave = session.waveFor(deck.number), bar = 240000 / session.bpm;
    assert.deepEqual(deck.cues.map(c => c.hotCue), [1,2,3,4]);
    assert.deepEqual(deck.cues.map(c => c.label).sort(), ['Break','Drop','Kick uptempo','Montée']);
    deck.cues.forEach((cue, i) => {
      assert.ok(cue.time > (deck.cues[i-1]?.time ?? -1) && cue.time < wave.duration);
      assert.ok(cue.time % bar < 1 || bar - cue.time % bar < 1, 'On a bar');
    });
    // Mean level per band over the first two bars after a cue.
    const energy = label => {
      const from = Math.ceil(deck.cues.find(c => c.label === label).time / 10);
      const part = wave.bands.slice(from, from + Math.floor(bar / 5));
      return [0,1,2].map(band => part.reduce((sum, levels) => sum + levels[band], 0) / part.length);
    };
    const drop = energy('Drop'), pause = energy('Break'), hard = energy('Kick uptempo');
    assert.ok(drop[0] > pause[0] * 3, 'A break has no bass');
    assert.ok(hard[0] > drop[0], 'Uptempo kicks carry more bass');
    assert.ok(pause[1] > pause[0] && pause[1] > pause[2], 'A break is mostly mids');
  }
}
assert.throws(() => new DjSimulation(3), RangeError);
for (const count of [2,6]) {
  const cdjs = new DjSimulation(count);
  assert.equal(cdjs.durationMs, count * 30000);
  assert.deepEqual(cdjs.stateAt(cdjs.durationMs), cdjs.stateAt(0));
  assert.equal(cdjs.waveFor(count + 1), null);
  for (let n = 1; n <= count; n++) {
    const s = cdjs.stateAt((n-1)*30000);
    const d = s.decks[n-1];
    assert.equal(s.decks.length,count);
    assert.equal(s.selectedDeck,n);
    assert.ok(d.master && d.playing && d.onAir);
    assert.equal(d.model, n%2 ? 'CDJ-3000' : 'CDJ-3000X');
    assert.equal(d.sourcePlayer, n%2 ? n : n-1);
    assert.ok(!s.midiActive && !s.settings.osc && s.outputBpm === null);
    assert.ok(cdjs.waveFor(n).samples.some(sample => sample[0] > 0));
  }
}
const hybrid = new DjSimulation('hybrid');
const sourcesAt = t => Object.fromEntries(hybrid.stateAt(t).sources.map(s => [s.id, s]));
const referenceAt = t => {
  const s = hybrid.stateAt(t);
  return DjSimulation.referenceStatus(s.sources, s.referenceId);
};
assert.equal(hybrid.durationMs, 40000);
assert.deepEqual(hybrid.stateAt(40000), hybrid.stateAt(0));
assert.equal(new DjSimulation(2).stateAt(0).sources, undefined, 'Existing setups are unchanged');
for (const [time, bpm, transport, fresh] of [
  [0,148,'unknown',true], [6249,148,'unknown',true], [6250,148,'playing',true], [12499,148,'playing',true],
  [12500,132,'playing',true], [17499,132,'playing',true], [17500,132,'stopped',true], [19999,132,'stopped',true],
  [20000,132,'playing',true], [22499,132,'playing',true], [22500,null,'unknown',false], [34999,null,'unknown',false],
  [35000,148,'unknown',true], [39999,148,'unknown',true]
]) {
  const live = sourcesAt(time)['midi:live'];
  assert.deepEqual([live.bpm, live.transport, live.fresh], [bpm, transport, fresh], `Live at ${time}`);
  assert.equal(live.phase !== null, transport === 'playing', `Live phase at ${time}`);
}
for (const [time, fader1, crossfader] of [[0,null,null], [2499,null,null], [2500,0,null], [7499,0,null],
  [7500,127,null], [9999,127,null], [10000,127,64], [24999,127,64], [25000,null,null], [39999,null,null]])
  assert.deepEqual(sourcesAt(time).xone.controls, {fader1, crossfader}, `Mixer at ${time}`);
assert.equal(sourcesAt(0).xone.ageMs, null);
assert.equal(sourcesAt(0)['midi:live'].sequence, 1);
assert.equal(sourcesAt(6250)['midi:live'].phase, 0, 'Start is a beat');
assert.ok(Math.abs(sourcesAt(20000)['midi:live'].phase - sourcesAt(17499.999)['midi:live'].phase) < .001, 'Continue keeps the stopped phase');
assert.equal(sourcesAt(22499)['midi:live'].sequence, 740 + 528 + 3, 'Clock and transport messages are counted');
assert.equal(sourcesAt(35000)['midi:live'].sequence, 1, 'No catch-up after the return');
assert.notEqual(sourcesAt(35000)['midi:live'].sessionId, sourcesAt(0)['midi:live'].sessionId);
assert.ok(sourcesAt(30000)['midi:live'].ageMs >= 7500);
const fields = ['ageMs','bpm','capabilities','controls','fresh','grid','id','kind','label','observedMs','origin','pattern','patternLoop','pending','phase','position','sequence','sessionId','transport','unit'];
// The timeline alone never moves the reference, whichever source the operator chose.
for (const id of ['cdj:1','cdj:2','midi:live']) {
  hybrid.selectReference(id);
  for (let time = 0; time <= 80000; time += 250) {
    const s = hybrid.stateAt(time);
    assert.equal(s.referenceId, id);
    assert.deepEqual([s.outputBpm, s.midiActive, s.settings.midi, s.settings.osc], [null, false, -1, false]);
    assert.deepEqual(s.sources.map(x => x.id), ['cdj:1','cdj:2','midi:live','xone']);
    for (const source of s.sources) {
      assert.deepEqual(Object.keys(source).sort(), fields);
      assert.ok(source.phase === null || source.phase >= 0 && source.phase < 1);
      assert.ok(source.ageMs === null || source.ageMs >= 0);
      assert.equal(source.observedMs, source.ageMs == null ? null : time % hybrid.durationMs - source.ageMs);
      assert.equal(source.capabilities.includes('tempo'), source.bpm != null);
      assert.equal(source.capabilities.includes('phase'), source.phase != null);
      if (!source.fresh) assert.deepEqual(source.capabilities, []);
    }
    for (const deck of s.decks) {
      const source = s.sources[deck.number - 1];
      assert.deepEqual([deck.bpm, deck.position, deck.playing, deck.onAir], [150, source.position, true, null]);
      assert.equal(deck.master, deck.number === 1, 'Player master is separate from the light reference');
    }
    if (id !== 'midi:live') assert.equal(referenceAt(time).bpm, 150);
  }
}
assert.deepEqual([0,7000,13000,18000,21000,23000,36000].map(t => [referenceAt(t).bpm, referenceAt(t).reason]), [
  [null,'Transport inconnu'], [148,null], [132,null], [null,'Source arrêtée'], [132,null], [null,'Signal perdu'], [null,'Transport inconnu']
]);
for (const id of ['xone','cdj:3',null]) assert.throws(() => hybrid.selectReference(id), RangeError);
assert.equal(hybrid.referenceId, 'midi:live');
assert.ok(hybrid.stepAt(18000).includes('Stop'));
assert.throws(() => new DjSimulation('2'), RangeError);
console.log('Simulation checks passed');

const RecordedSession = require('../main/resources/web/player.js');
const frames = [{at:0, state:simulation.stateAt(0)}, {at:150, state:simulation.stateAt(35000)}];
const replay = new RecordedSession({version:1,frames});
assert.equal(replay.stateAt(149).selectedDeck, 1);
assert.equal(replay.stateAt(150).selectedDeck, 2);
assert.equal(replay.stateAt(150).settings.osc, false);
assert.equal(replay.waveFor(1), null);
assert.throws(() => new RecordedSession({version:1,frames:frames.reverse()}));
assert.throws(() => new RecordedSession({version:1,frames:[]}));
const six = new DjSimulation(6).stateAt(150000);
const recorded = () => new RecordedSession({version:1,frames:[{at:0,state:six}]}).stateAt(0);
assert.equal(recorded().selectedDeck, 6);
assert.equal(recorded().decks[5].model, 'CDJ-3000X');
six.decks.push({...six.decks[0],number:7});
assert.throws(recorded);
console.log('Replay checks passed');

for (const scene of ['hybrid','uptempo']) {
  const local = new DjSimulation(scene);
  assert.equal(local.jump(0, 1, 0), false);
  assert.equal(local.jump(1, 99, 0), false);
  const second = local.stateAt(1000).decks[1];
  assert.ok(local.jump(1, 4, 1000));
  const first = local.stateAt(1000).decks[0];
  assert.equal(first.position, first.cues[3].time);
  assert.deepEqual(local.stateAt(1000).decks[1],second);
  assert.ok(local.toggleLoop(1,.25,1000));
  const lap = local.stateAt(1300), d = lap.decks[0];
  assert.equal(d.loopEnd-d.loopStart,15000 / local.bpm);
  assert.equal(d.position,d.loopStart);
  if (local.hybrid) assert.equal(lap.sources[0].position,d.position);
  local.jump(1,1,1300);
  assert.equal(local.stateAt(1300).decks[0].looping,false);
  local.resetTransports();
  assert.equal(local.stateAt(1000).decks[0].position,local.hybrid ? 57000 : 59000);
}
