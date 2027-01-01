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
class DjSimulation {
  constructor(count = 4) {
    this.hybrid = count === 'hybrid';
    if (!this.hybrid && ![2, 4, 6].includes(count)) throw new RangeError('Unsupported simulation setup');
    this.count = this.hybrid ? 2 : count;
    this.durationMs = this.hybrid ? HYBRID.durationMs : count * 30000;
    this.bpm = this.hybrid ? HYBRID.cdjBpm : 126;
    this.referenceId = this.hybrid ? 'cdj:1' : null;
    this.referenceLocked = false;
    this.referenceRevision = 0;
    this.sourceGeneration = `simulation-${Date.now()}-${++djSimulationSequence}`;
    this.waveforms = new Map();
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

  hybridPosition(number, t) { return (number === 1 ? 56000 : 32000) + t; }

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
      const number = index + 1, position = this.hybrid ? this.hybridPosition(number, t) : positions[index];
      const playing = t >= starts[index] && !(number === 4 && t >= 85000 && t < 90000);
      const model = this.count === 4 ? 'XDJ-AZ' : number % 2 ? 'CDJ-3000' : 'CDJ-3000X';
      const sourcePlayer = this.count === 4 ? 1 : number - index % 2;
      const beatNumber = Math.floor(position / beatLength) + 1;
      const looping = number === 3 && t >= 65000 && t < 77000;
      // The Xone does not report on-air over PRO DJ LINK.
      const onAir = this.hybrid ? null : t < 30000 ? number <= 2 : t < 60000 ? number === 2 || number === 3
        : t < 90000 ? number === 3 || (number === 4 && playing)
        : number === master || (number === master + 1 && playing);
      return {
        number, title, artist, key, model, sourcePlayer, trackId: 1001 + index, trackType: 'REKORDBOX', source: 'USB_SLOT',
        online: true, statusAvailable: true, master: number === master, onAir, playing, ended: false,
        synced: number !== master, reverse: false, bpm: this.bpm, pitch: 0, beat: (beatNumber - 1) % 4 + 1,
        beatAt: playing ? t : null, beatNumber, position, positionPrecise: true, duration: 240,
        looping, loopStart: looping ? loopStart : null, loopEnd: looping ? loopStart + loopLength : null,
        loopBeats: looping ? 4 : null, loopInferred: false,
        cues: [
          {hotCue: 1, time: 16000, loopEnd: null, label: 'Intro'},
          {hotCue: 2, time: 48000, loopEnd: null, label: 'Drop'},
          {hotCue: 3, time: 144000, loopEnd: null, label: 'Transition'}
        ],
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
    const samples = [];
    for (let i = 0; i < duration / step; i++) {
      const time = i * step;
      const phrase = (time + [0,35000,3200,6700,56000,21000,47000][number]) % 64000;
      const phase = (time % beatLength) / beatLength;
      // A low-energy break and rising build lead into each dense drop.
      const envelope = phrase < 2000 ? 0.06 : phrase < 12000 ? 0.30
        : phrase < 24000 ? 0.30 + (phrase - 12000) / 12000 * 0.58
        : phrase < 50000 ? 1 : phrase < 57000 ? 0.68 : 0.25;
      const hash = Math.abs(Math.sin((i + number * 7919) * 12.9898) * 43758.5453) % 1;
      const kick = Math.exp(-phase * 16);
      const hatPhase = (time % (beatLength / 2)) / (beatLength / 2);
      const hat = Math.exp(-hatPhase * 22);
      const texture = 0.12 + hash * 0.34 + Math.abs(Math.sin(i * 0.071 + number)) * 0.15;
      const accent = .63 + .37 * Math.sin(time / (670 + number * 93)) ** 2;
      const amplitude = Math.max(0, Math.min(31, Math.round(31 * envelope * (texture * accent + kick * 0.84 + hat * 0.26))));
      let color;
      if (kick > 0.50) color = hash > .58 ? [255,170,60] : [255,84,108];
      else if (hat > 0.45 && hash > 0.32) color = hash > 0.68 ? [255, 91, 150] : [255, 174, 55];
      else if (number === 2) color = hash > .58 ? [194,131,255] : [99,92,245];
      else if (number === 3) color = hash > .55 ? [255,194,88] : [255,99,62];
      else if (number === 4) color = hash > .55 ? [99,241,199] : [21,158,174];
      else if (number === 5) color = hash > .55 ? [255,145,186] : [192,78,152];
      else if (number === 6) color = hash > .55 ? [205,246,124] : [110,190,75];
      else color = hash > 0.55 ? [17, 205, 239] : [31, 129, 255];
      samples.push([amplitude, ...color]);
    }
    const wave = {samples, duration};
    this.waveforms.set(number, wave);
    return wave;
  }
}
if (typeof module !== 'undefined') module.exports = DjSimulation;
