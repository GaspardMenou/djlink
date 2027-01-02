// A deterministic, offline session. Times and cue positions are in milliseconds.
let djSimulationSequence = 0;
// Hybrid stage session, from docs/regie-hybride.md. Events are spread out five times, tempos are real.
const HYBRID = {
  durationMs: 40000, cdjBpm: 150,
  clocks: [
    {from: 0, to: 12500, bpm: 148, session: 1},
    {from: 12500, to: 22500, bpm: 132, session: 1},
    {from: 35000, to: 40000, bpm: 148, session: 2}
  ],
  start: 6250, stop: 17500, resume: 20000, liveLost: 22500, liveBack: 35000,
  fader: [[2500, 0], [7500, 127]], crossfader: [[10000, 64]], mixerLost: 25000,
  steps: [
    [0, 'Clock live à 148 BPM, transport inconnu'],
    [2500, 'Xone:96 · fader 1 reçu à 0'],
    [6250, 'Machine live · Start reçu'],
    [7500, 'Xone:96 · fader 1 ouvert'],
    [10000, 'Xone:96 · crossfader à mi-course'],
    [12500, 'Machine live · passage à 132 BPM'],
    [17500, 'Machine live · Stop reçu, la clock continue'],
    [20000, 'Machine live · Continue reçu'],
    [22500, 'Machine live · signal perdu'],
    [25000, 'Machine live et Xone:96 · signaux perdus'],
    [35000, 'Machine live · clock revenue à 148 BPM, sans transport']
  ]
};
// Synthetic demo material, not an analysis of audio. Sections are [sound, bars] on the 4/4 grid of the track.
const ARRANGEMENTS = [
  [['intro',8], ['groove',8], ['build',8], ['drop',16], ['break',8], ['build',4], ['uptempo',16]],
  [['intro',4], ['groove',12], ['break',8], ['build',8], ['drop',16], ['uptempo',8], ['groove',8]],
  [['intro',8], ['build',4], ['drop',16], ['groove',8], ['break',12], ['build',4], ['uptempo',16]],
  [['groove',8], ['break',8], ['build',8], ['drop',8], ['uptempo',16], ['break',4], ['drop',16]],
  [['intro',12], ['groove',8], ['build',4], ['drop',12], ['break',8], ['uptempo',12], ['groove',8]],
  [['intro',8], ['groove',4], ['break',4], ['build',8], ['drop',12], ['uptempo',12], ['break',8]]
];
const HOT_CUES = [['build','Montée'], ['drop','Drop'], ['break','Break'], ['uptempo','Kick uptempo']];
const BAND_COLORS = [[53,121,255], [255,153,63], [234,250,255]];
// Sixteenth notes carrying the synth line, one bar per track.
const RIFFS = ['..x...x...x..x..', 'x..x..x...x.x...', '...x..x....x..xx',
  '.x..x..x.x..x...', 'x.....x.x.....x.', '..xx....x..x..x.'];

// Assign letters in track order to the first occurrence of each section.
function hotCues(number, beatLength) {
  const starts = {};
  let bar = 0;
  for (const [sound, bars] of ARRANGEMENTS[number - 1]) {
    starts[sound] ??= bar;
    bar += bars;
  }
  return HOT_CUES.map(([sound, label]) => ({sound, label, time: Math.ceil(starts[sound] * 4 * beatLength)}))
    .sort((a, b) => a.time - b.time)
    .map(({label, time}, index) => ({hotCue: index + 1, time, loopEnd: null, label}));
}

// Returns [low, mid, high] between 0 and 1 for one instant of one section.
function synthBands(number, sound, progress, beat, beatLength) {
  const inBeat = beat % 1, count = Math.floor(beat) % 4;
  const sixteenth = Math.floor(beat * 4) % 16;
  const since = period => (beat % period) * beatLength;
  const hit = (ms, decay) => Math.exp(-ms / decay);
  const kick = hit(since(1), 75);
  const clap = count % 2 ? hit(since(1), 60) : 0;
  const offbeat = inBeat >= .5 ? hit((inBeat - .5) * beatLength, 55) : 0;
  const tick = hit(since(.25), 18);
  const stab = RIFFS[number - 1][sixteenth] === 'x' ? hit(since(.25), 70) : 0;
  const bass = inBeat > .3 ? .42 + .1 * ((Math.floor(beat) + number) % 3) : .08;

  if (sound === 'intro') return [kick * .86, clap * .22, offbeat * .42 + tick * .1];
  if (sound === 'groove') return [Math.max(kick * .9, bass),
    .1 + stab * .52 + clap * .45, offbeat * .6 + tick * .18 + clap * .3];
  if (sound === 'drop') return [Math.max(kick, bass * 1.25),
    .18 + stab * .74 + clap * .62, offbeat * .76 + tick * .28 + clap * .44];
  if (sound === 'break') {
    const swell = .5 - .5 * Math.cos(beat * Math.PI / 4);
    return [.04 + .06 * swell, .3 + .36 * swell + stab * .2, .06 + (sixteenth === 0 ? hit(since(.25), 160) * .35 : 0)];
  }
  if (sound === 'build') {
    // The roll doubles twice, then the last beat goes silent before the next section.
    const roll = hit(since(progress < .5 ? 1 : progress < .75 ? .5 : .25), 45);
    return [progress < .5 ? kick * .55 : 0, .16 + roll * (.35 + .5 * progress), .05 + progress * .6 + roll * .25 * progress];
  }
  // Uptempo: two long saturated kicks per beat, their distortion fills the mids.
  const hard = since(.5);
  return [.22 + .78 * hit(hard, 150), .14 + .5 * hit(Math.max(0, hard - 35), 90) + stab * .25,
    hit(hard, 14) * .8 + offbeat * .3];
}

class DjSimulation {
  constructor(count = 4) {
    const uptempo = count === 'uptempo';
    if (uptempo) count = 4;
    this.hybrid = count === 'hybrid';
    if (!this.hybrid && ![2, 4, 6].includes(count)) throw new RangeError('Unsupported simulation setup');
    this.count = this.hybrid ? 2 : count;
    this.durationMs = this.hybrid ? HYBRID.durationMs : count * 30000;
    this.bpm = this.hybrid ? HYBRID.cdjBpm : uptempo ? 200 : 126;
    this.referenceId = this.hybrid ? 'cdj:1' : null;
    this.referenceLocked = false;
    this.referenceRevision = 0;
    this.sourceGeneration = `simulation-${Date.now()}-${++djSimulationSequence}`;
    this.waveforms = new Map();
    this.jumps = new Map();
    this.loops = new Map();
  }

  wrapTime(ms) {
    if (!Number.isFinite(ms)) throw new TypeError('Simulation time must be finite');
    return ((ms % this.durationMs) + this.durationMs) % this.durationMs;
  }

  // Only the operator calls this. The timeline never changes the reference.
  selectReference(id, locked = false, at = 0) {
    if (!this.hybrid || !['cdj:1', 'cdj:2', 'midi:live'].includes(id)) throw new RangeError('Unsupported light reference');
    if (this.referenceLocked && id !== this.referenceId) return false;
    if (!this.referenceLocked)
      this.referenceSession = this.sourcesAt(at).find(source => source.id === id).sessionId;
    this.referenceId = id;
    this.referenceLocked = locked;
    this.referenceRevision++;
    return true;
  }

  static referenceStatus(sources, id, sessionId) {
    const source = sources.find(s => s.id === id) || null;
    const reason = !source ? 'Source absente'
      : !source.fresh ? source.ageMs == null ? 'Signal en attente' : 'Signal perdu'
      : source.transport === 'stopped' ? 'Source arrêtée'
      : source.transport !== 'playing' ? 'Transport inconnu'
      : sessionId && sessionId !== source.sessionId ? 'Session remplacée'
      : source.bpm == null ? 'Tempo inconnu' : null;
    return {source, reason, bpm: reason ? null : source.bpm};
  }

  stepAt(ms) {
    if (!this.hybrid) return null;
    const t = this.wrapTime(ms);
    return HYBRID.steps.findLast(([at]) => at <= t)[1];
  }

  sourcesAt(ms) {
    if (!this.hybrid) return [];
    const t = this.wrapTime(ms);
    const source = (id, kind, label, values) => {
      const capabilities = [];
      if (values.bpm != null) capabilities.push('tempo');
      if (values.phase != null) capabilities.push('phase');
      if (values.transport && values.transport !== 'unknown') capabilities.push('transport');
      if (values.position != null) capabilities.push('position');
      if (values.controls && values.fresh) capabilities.push('controls');
      return {
        id, kind, label, sessionId: `${this.sourceGeneration}:${id}:1`, origin: 'simulation', capabilities,
        observedMs: values.ageMs == null ? null : Math.floor(t) - values.ageMs,
        fresh: true, ageMs: null, sequence: 0, bpm: null, phase: null, transport: 'unknown',
        position: null, unit: null, controls: null, grid:null, pattern:null, patternLoop:null, pending:null, ...values
      };
    };
    const cdjs = [1, 2].map(number => {
      const position = this.hybridPosition(number, t);
      return source(`cdj:${number}`, 'cdj', `CDJ ${number}`, {
        ageMs: Math.floor(t % 200), sequence: Math.floor(t / 200) + 1, bpm: this.bpm,
        phase: position * this.bpm / 60000 % 1, transport: 'playing', position, unit: 'ms'
      });
    });
    return [...cdjs,
      source('midi:live', 'midi', 'Machine live', this.liveAt(t)),
      source('xone', 'mixer', 'Xone:96', this.mixerAt(t))];
  }

  // Temporary transports live only in this offline scene. A seek or restart restores the script.
  jump(number, letter, ms) {
    if (!Number.isInteger(number) || number < 1 || number > this.count) return false;
    const cue = hotCues(number, 60000 / this.bpm).find(c => c.hotCue === letter);
    if (!cue) return false;
    this.loops.delete(number);
    this.jumps.set(number, cue.time - this.wrapTime(ms));
    return true;
  }
  resetTransports() {
    this.jumps.clear();
    this.loops.clear();
  }
  toggleLoop(number, size, ms) {
    const t = this.wrapTime(ms);
    const deck = this.stateAt(t).decks[number - 1];
    if (!deck || ![4, 1, .25, 'unknown'].includes(size)) return false;
    this.jumps.set(number, deck.position - t);
    if (deck.looping) this.loops.delete(number);
    else {
      const length = (size === 'unknown' ? 4 : size) * 60000 / this.bpm;
      this.loops.set(number, {size, length, start:Math.min(deck.position, 240000 - length)});
    }
    return true;
  }
  jumpPosition(number, t) {
    const loop = this.loops.get(number), pos = this.jumps.get(number) + t;
    return loop ? loop.start + (pos - loop.start) % loop.length : (pos + 240000) % 240000;
  }
  hybridPosition(number, t) {
    return this.jumps.has(number) ? this.jumpPosition(number, t) : (number === 1 ? 56000 : 32000) + t;
  }

  liveAt(t) {
    const h = HYBRID, clock = h.clocks.find(c => t >= c.from && t < c.to);
    const session = t >= h.liveBack ? 2 : 1;
    let sequence = 0, last = 0;
    for (const c of h.clocks) {
      if (c.session !== session || t < c.from) continue;
      const rate = 24 * c.bpm / 60000;
      const ticks = t < c.to ? Math.floor((t - c.from) * rate) + 1 : Math.ceil((c.to - c.from) * rate);
      sequence += ticks;
      last = c.from + (ticks - 1) / rate;
    }
    if (session === 1) for (const at of [h.start, h.stop, h.resume]) if (t >= at) {
      sequence++;
      last = Math.max(last, at);
    }
    const transport = !clock || session === 2 || t < h.start ? 'unknown'
      : t >= h.stop && t < h.resume ? 'stopped' : 'playing';
    // Clock alone has no beat origin. Continue resumes where Stop left off.
    let phase = null, grid = null, pattern = null, patternLoop = null, pending = null;
    if (transport === 'playing') {
      const beats = h.clocks.filter(c => c.session === 1).reduce((sum, c) => {
        const run = (from, to) => Math.max(0, Math.min(t, to, c.to) - Math.max(from, c.from));
        return sum + (run(h.start, h.stop) + run(h.resume, h.liveLost)) * c.bpm / 60000;
      }, 0);
      phase = beats % 1;
      // The demo supplies a separate, explicit grid and clip feed. Clock alone has neither.
      grid = {meter:4, beatIndex:Math.floor(beats)};
      pattern = beats < 20 ? 'A1' : 'B1';
      const length = pattern === 'A1' ? 8 : 4;
      patternLoop = {name:pattern, beat:grid.beatIndex % length + 1, length};
      if (t >= 7500 && t < 9500) pending = {confirmed:true, from:'A1', name:'A2', beatIndex:12};
      if (t >= 13000 && beats < 20) pending = {confirmed:true, from:'A1', name:'B1', beatIndex:20};
    }
    return {sessionId: `${this.sourceGeneration}:midi:live:${session}`, fresh: !!clock, ageMs: Math.floor(t - last),
      sequence, bpm: clock?.bpm ?? null, phase, transport, grid, pattern, patternLoop, pending};
  }

  mixerAt(t) {
    const h = HYBRID, received = [...h.fader, ...h.crossfader].map(([at]) => at).filter(at => at <= t);
    // Control changes are sent on movement only, so a growing age does not mean a loss.
    const fresh = received.length > 0 && t < h.mixerLost;
    const value = changes => fresh ? changes.findLast(([at]) => at <= t)?.[1] ?? null : null;
    return {fresh, ageMs: received.length ? Math.floor(t - Math.max(...received)) : null, sequence: received.length,
      controls: {fader1: value(h.fader), crossfader: value(h.crossfader)}};
  }

  stateAt(ms) {
    const t = this.wrapTime(ms);
    const master = this.hybrid ? 1 : Math.floor(t / 30000) + 1;
    const tracks = [
      ['Glass Horizon', 'Mira Sol', '8A'],
      ['Night Transit', 'Arden Vale', '9A'],
      ['Soft Signal', 'Luma Coast', '10A'],
      ['Afterglow Circuit', 'Niko Vela', '8B'],
      ['Low Tide', 'Iris Westbrook', '9B'],
      ['Signal Garden', 'Theo Lune', '10B']
    ].slice(0, this.count);
    const beatLength = 60000 / this.bpm;
    const loopStart = 144000, loopLength = 4 * beatLength;
    const third = t < 20000 ? 43000 : t < 55000 ? 43000 + t - 20000
      : t < 65000 ? 134000 + t - 55000
      : t < 77000 ? loopStart + (t - 65000) % loopLength
      : loopStart + 12000 % loopLength + t - 77000;
    const starts = [0, 0, 20000, 70000, 110000, 140000];
    const positions = [58000 + t, 27000 + t, third,
      t < 70000 ? 23000 : t < 85000 ? 23000 + t - 70000 : t < 90000 ? 38000 : 38000 + t - 90000,
      12000 + Math.max(0, t - starts[4]), 32000 + Math.max(0, t - starts[5])];
    const decks = tracks.map(([title, artist, key], index) => {
      const number = index + 1, jumped = this.jumps.has(number);
      const position = this.hybrid ? this.hybridPosition(number, t)
        : jumped ? this.jumpPosition(number, t) : positions[index];
      const playing = jumped || (t >= starts[index] && !(number === 4 && t >= 85000 && t < 90000));
      const model = this.count === 4 ? 'XDJ-AZ' : number % 2 ? 'CDJ-3000' : 'CDJ-3000X';
      const sourcePlayer = this.count === 4 ? 1 : number - index % 2;
      const beatNumber = Math.floor(position / beatLength) + 1;
      const manual = this.loops.get(number);
      const looping = !!manual || (!jumped && number === 3 && t >= 65000 && t < 77000);
      const bounded = looping && manual?.size !== 'unknown';
      // The Xone does not report on-air over PRO DJ LINK.
      const onAir = this.hybrid ? null : t < 30000 ? number <= 2 : t < 60000 ? number === 2 || number === 3
        : t < 90000 ? number === 3 || (number === 4 && playing)
        : number === master || (number === master + 1 && playing);
      return {
        number, title, artist, key, model, sourcePlayer, trackId: 1001 + index, trackType: 'REKORDBOX', source: 'USB_SLOT',
        online: true, statusAvailable: true, master: number === master, onAir, playing, ended: false,
        synced: number !== master, reverse: false, bpm: this.bpm, pitch: 0, beat: (beatNumber - 1) % 4 + 1,
        beatAt: playing ? t : null, beatNumber, position, positionPrecise: true, duration: 240,
        looping, loopStart: bounded ? manual?.start ?? loopStart : null,
        loopEnd: bounded ? manual ? manual.start + manual.length : loopStart + loopLength : null,
        loopBeats: bounded ? manual?.size ?? 4 : null, loopInferred: false,
        cues: hotCues(number, beatLength),
        network: null
      };
    });
    const state = {
      sourceGeneration: this.sourceGeneration, target: 'Simulation locale', connected: true,
      linkMessage: 'Session fictive', lightingError: '', outputError: '', logError: '', logDirectory: '',
      received: 0, decks, selectedDeck: master, outputBpm: null, midiActive: false,
      sentClock: 0, sentBeat: 0, sentOsc: 0,
      settings: {deck: 0, midi: -1, midiMode: 'clock', channel: 1, note: 60, osc: false, oscHost: '127.0.0.1', oscPort: 9000}
    };
    if (this.hybrid) {
      state.sources = this.sourcesAt(t);
      state.referenceId = this.referenceId;
      const selection = DjSimulation.referenceStatus(state.sources, this.referenceId, this.referenceSession);
      state.lightReference = {id:this.referenceId, sessionId:this.referenceSession ?? selection.source.sessionId,
        revision:this.referenceRevision, locked:this.referenceLocked, active:selection.reason === null};
      state.selectedDeck = {'cdj:1': 1, 'cdj:2': 2}[this.referenceId] ?? null;
    }
    return state;
  }

  waveFor(number) {
    if (!Number.isInteger(number) || number < 1 || number > this.count) return null;
    if (this.waveforms.has(number)) return this.waveforms.get(number);
    const duration = 240000, step = 10, beatLength = 60000 / this.bpm;
    const samples = [], bands = [];
    const sections = ARRANGEMENTS[number - 1];
    let section = 0, firstBeat = 0;
    for (let i = 0; i < duration / step; i++) {
      const beat = i * step / beatLength;
      // The arrangement starts over until the end of the track.
      while (beat >= firstBeat + sections[section % sections.length][1] * 4)
        firstBeat += sections[section++ % sections.length][1] * 4;
      const [sound, bars] = sections[section % sections.length];
      const silent = sound === 'build' && beat - firstBeat >= bars * 4 - 1;
      const grain = .9 + .1 * (Math.abs(Math.sin((i + number * 7919) * 12.9898) * 43758.5453) % 1);
      const levels = silent ? [0, 0, 0]
        : synthBands(number, sound, (beat - firstBeat) / (bars * 4), beat, beatLength)
          .map(level => Math.max(0, Math.min(31, Math.round(31 * level * grain))));
      bands.push(levels);
      // The color depends on the spectrum alone, never on the deck.
      const weights = levels.map(level => level ** 3), total = weights[0] + weights[1] + weights[2];
      const color = total ? [0, 1, 2].map(c => Math.round(
        weights.reduce((sum, weight, band) => sum + weight * BAND_COLORS[band][c], 0) / total)) : BAND_COLORS[0];
      const peak = Math.max(...levels);
      samples.push([Math.min(31, Math.round(peak + (levels[0] + levels[1] + levels[2] - peak) * .2)), ...color]);
    }
    const wave = {samples, duration, bands, bandSource: 'simulation'};
    this.waveforms.set(number, wave);
    return wave;
  }
}
if (typeof module !== 'undefined') module.exports = DjSimulation;
