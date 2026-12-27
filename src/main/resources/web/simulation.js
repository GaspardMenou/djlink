// A deterministic, offline session. Times and cue positions are in milliseconds.
let djSimulationSequence = 0;
class DjSimulation {
  constructor(count = 4) {
    if (![2, 4, 6].includes(count)) throw new RangeError('Unsupported simulation setup');
    this.count = count;
    this.durationMs = count * 30000;
    this.sourceGeneration = `simulation-${Date.now()}-${++djSimulationSequence}`;
    this.waveforms = new Map();
  }

  stateAt(ms) {
    if (!Number.isFinite(ms)) throw new TypeError('Simulation time must be finite');
    const t = ((ms % this.durationMs) + this.durationMs) % this.durationMs;
    const master = Math.floor(t / 30000) + 1;
    const tracks = [
      ['Glass Horizon', 'Mira Sol', '8A'],
      ['Night Transit', 'Arden Vale', '9A'],
      ['Soft Signal', 'Luma Coast', '10A'],
      ['Afterglow Circuit', 'Niko Vela', '8B'],
      ['Low Tide', 'Iris Westbrook', '9B'],
      ['Signal Garden', 'Theo Lune', '10B']
    ].slice(0, this.count);
    const beatLength = 60000 / 126;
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
      const number = index + 1, position = positions[index];
      const playing = t >= starts[index] && !(number === 4 && t >= 85000 && t < 90000);
      const model = this.count === 4 ? 'XDJ-AZ' : number % 2 ? 'CDJ-3000' : 'CDJ-3000X';
      const sourcePlayer = this.count === 4 ? 1 : number - index % 2;
      const beatNumber = Math.floor(position / beatLength) + 1;
      const looping = number === 3 && t >= 65000 && t < 77000;
      const onAir = t < 30000 ? number <= 2 : t < 60000 ? number === 2 || number === 3
        : t < 90000 ? number === 3 || (number === 4 && playing)
        : number === master || (number === master + 1 && playing);
      return {
        number, title, artist, key, model, sourcePlayer, trackId: 1001 + index, trackType: 'REKORDBOX', source: 'USB_SLOT',
        online: true, statusAvailable: true, master: number === master, onAir, playing, ended: false,
        synced: number !== master, reverse: false, bpm: 126, pitch: 0, beat: (beatNumber - 1) % 4 + 1,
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
    return {
      sourceGeneration: this.sourceGeneration, target: 'Simulation locale', connected: true,
      linkMessage: 'Session fictive', lightingError: '', outputError: '', logError: '', logDirectory: '',
      received: 0, decks, selectedDeck: master, outputBpm: null, midiActive: false,
      sentClock: 0, sentBeat: 0, sentOsc: 0,
      settings: {deck: 0, midi: -1, midiMode: 'clock', channel: 1, note: 60, osc: false, oscHost: '127.0.0.1', oscPort: 9000}
    };
  }

  waveFor(number) {
    if (!Number.isInteger(number) || number < 1 || number > this.count) return null;
    if (this.waveforms.has(number)) return this.waveforms.get(number);
    const duration = 240000, step = 10, beatLength = 60000 / 126;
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
