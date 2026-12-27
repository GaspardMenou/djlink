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
