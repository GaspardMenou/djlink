const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// No browser, sound device, real file or network in this test.
class Element extends EventTarget {
  dataset = {};
  attributes = {};
  children = new Map();
  clicks = 0;
  set innerHTML(html) {
    for (const [, id] of html.matchAll(/id="([^"]+)"/g)) {
      assert(!this.children.has(id));
      this.children.set('#' + id, new Element());
    }
  }
  querySelector(selector) { return this.children.get(selector); }
  setAttribute(name, value) { this.attributes[name] = value; }
  replaceChildren() { this.children.clear(); }
  emit(type) { this.dispatchEvent(new Event(type)); }
  click() {
    if (this.disabled) return;
    this.clicks++;
    this.emit('click');
  }
}

const tracks = [], blobs = new Map();
class FakeAudio extends Element {
  currentTime = 0;
  paused = true;
  ended = false;
  plays = 0;
  constructor() {
    super();
    tracks.push(this);
  }
  metadata(duration) {
    this.duration = duration;
    this.emit('loadedmetadata');
  }
  play() {
    this.plays++;
    this.paused = false;
    this.emit('play');
    return new Promise((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
  }
  start() {
    this.emit('playing');
    this.resolve();
  }
  pause() { this.paused = true; }
  removeAttribute(name) {
    assert.equal(name, 'src');
    delete this.src;
  }
  load() {
    assert(this.paused && this.muted && !this.src);
    this.released = true;
  }
}

// Minimal offline graph using the Web Audio biquad formulas. Input is always synthetic.
const contexts = [], decodes = [], draws = [], observers = [];
class FakeOfflineAudioContext {
  constructor(channels, length, sampleRate) {
    Object.assign(this, {channels, length, sampleRate, destination:this.node()});
    contexts.push(this);
  }
  node(extra) {
    const inputs = [];
    return {inputs, connect(target, output = 0, input = 0) { target.inputs[input] = this; return target; }, ...extra};
  }
  decodeAudioData(encoded) {
    return new Promise((resolve, reject) => decodes.push({encoded, resolve, reject}));
  }
  createBufferSource() {
    return this.node({start(when, offset) { assert.equal(when, 0); this.offset = offset; }});
  }
  createChannelMerger(count) { return this.node({count}); }
  createBiquadFilter() { return this.node({frequency:{}, Q:{}}); }
  signal(node) {
    if (node.buffer) {
      const from = Math.round(node.offset * this.sampleRate);
      return node.buffer.data.subarray(from, from + this.length);
    }
    const input = this.signal(node.inputs[0]), output = new Float32Array(this.length);
    const w = 2 * Math.PI * node.frequency.value / this.sampleRate, cos = Math.cos(w);
    const alpha = Math.sin(w) / 2 / 10 ** (node.Q.value / 20);
    const low = node.type === 'lowpass';
    assert(low || node.type === 'highpass');
    const b1 = low ? 1 - cos : -1 - cos, b0 = Math.abs(b1) / 2, a0 = 1 + alpha;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < output.length; i++) {
      const x = input[i], y = (b0 * x + b1 * x1 + b0 * x2 + 2 * cos * y1 - (1 - alpha) * y2) / a0;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      output[i] = y;
    }
    return output;
  }
  async startRendering() {
    const merger = this.destination.inputs[0];
    assert.equal(merger.count, this.channels);
    const channels = merger.inputs.map(input => this.signal(input));
    return {getChannelData:band => channels[band]};
  }
}

const sandbox = {
  Audio:FakeAudio, AbortController, OfflineAudioContext:FakeOfflineAudioContext,
  drawWave:(...args) => draws.push(args),
  ResizeObserver:class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.target = target; }
    disconnect() { this.disconnected = true; }
  },
  CustomEvent:class extends Event {
    constructor(type, {detail}) { super(type); this.detail = detail; }
  },
  URL:{
    createObjectURL(file) {
      const url = 'blob:local/' + tracks.length;
      blobs.set(url, file);
      return url;
    },
    revokeObjectURL(url) { assert(blobs.delete(url)); }
  }
};
vm.runInNewContext(fs.readFileSync(require.resolve('../main/resources/web/local-player.js'), 'utf8'), sandbox);

async function check() {
  const root = new Element(), events = [];
  root.addEventListener('playback', event => events.push(event.detail.playing));
  const player = sandbox.LocalPlayer.mount(root);
  const get = id => root.querySelector('#local-' + id);
  const [open, file, arm, play, pause, stop, seek, status] =
    ['open','file','arm','play','pause','stop','seek','status'].map(get);
  const state = expected => assert.equal(status.dataset.state, expected);
  function select(name, type = 'audio/mpeg', size = 123) {
    file.files = name ? [{name, type, size}] : [];
    file.emit('change');
    assert.equal(file.value, '');
    return tracks.at(-1);
  }
  function jump(value) {
    seek.value = String(value);
    seek.emit('input');
  }

  state('empty');
  assert(arm.disabled && play.disabled && pause.disabled && stop.disabled && seek.disabled);
  open.click();
  assert.equal(file.clicks, 1);
  select('index.m3u8', 'audio/x-mpegurl');
  select('index.mp3', 'audio/x-mpegurl');
  select('image.png', 'image/png');
  select('vide.wav', 'audio/wav', 0);
  state('error');
  assert.equal(tracks.length, 0);
  const filename = '<b>essai</b>.mp3';
  const first = select(filename);
  assert.equal(get('name').textContent, filename);
  assert.equal(blobs.get(first.src), file.files[0]);
  state('loading');
  arm.click();
  play.click();
  first.metadata(3723);
  assert.equal(get('duration').textContent, '1:02:03');
  state('ready');
  assert(first.muted && !arm.disabled && play.disabled);
  jump(10);
  assert.equal(first.currentTime, 10);
  arm.click();
  state('armed');
  assert.equal(first.plays, 0);
  assert.deepEqual(events, []);
  play.click();
  play.click();
  state('starting');
  assert.equal(first.plays, 1);
  assert(!first.muted && !pause.disabled);
  first.start();
  first.emit('playing');
  state('playing');
  root.hidden = true;
  select(null); // Cancelling the picker cannot change the active track.
  first.currentTime = 62;
  first.emit('timeupdate');
  assert.equal(get('elapsed').textContent, '01:02');
  assert.equal(get('remaining').textContent, '−1:01:01');
  assert.equal(Number(seek.value), 62);
  assert.deepEqual(events, [true]);
  root.hidden = false;
  pause.click();
  state('paused');
  assert(first.paused && first.muted && !play.disabled);
  jump(79);
  play.click();
  first.start();
  assert.equal(first.currentTime, 79);
  stop.click();
  assert(first.paused && first.muted && play.disabled);
  assert.equal(first.currentTime, 0);
  assert.deepEqual(events, [true, false, true, false]);
  first.paused = false;
  first.emit('play'); // Native transport cannot bypass explicit arming and play.
  assert(first.paused && first.muted);
  arm.click();
  play.click();
  first.start();
  first.currentTime = first.duration;
  first.ended = first.paused = true;
  first.emit('pause');
  first.emit('ended');
  state('ended');
  assert(play.disabled && !arm.disabled && first.muted);
  assert.equal(get('remaining').textContent, '−00:00');
  arm.click();
  assert.equal(first.currentTime, 0);
  assert.equal(first.plays, 3);

  first.ended = false;
  play.click();
  first.reject(new Error('blocked'));
  await new Promise(resolve => setImmediate(resolve));
  state('ready');
  assert(play.disabled && first.muted);
  arm.click();
  play.click();
  const cancelled = first.reject;
  pause.click();
  play.click();
  first.start();
  cancelled(new Error('interrupted'));
  await new Promise(resolve => setImmediate(resolve));
  state('playing');

  const next = select('nouveau.wav', '');
  assert(first.released && first.muted && first.paused);
  assert.equal(blobs.size, 1);
  first.emit('error');
  first.emit('playing');
  state('loading');
  assert.equal(events.at(-1), false);
  next.metadata(Infinity);
  state('error');
  assert.equal(blobs.size, 0);
  const broken = select('illisible.mp3');
  broken.metadata(45);
  arm.click();
  play.click();
  broken.start();
  broken.emit('error');
  state('error');
  assert(broken.released && seek.disabled && play.disabled && arm.disabled);
  assert.equal(blobs.size, 0);
  assert.equal(events.at(-1), false);

  const last = select('dernier.mp3');
  last.metadata(74.8);
  assert.equal(get('duration').textContent, '01:15');
  assert.equal(get('remaining').textContent, '−01:15');
  jump(74.8);
  state('ended');
  assert.equal(get('elapsed').textContent, '01:15');
  assert.equal(get('remaining').textContent, '−00:00');
  arm.click();
  play.click();
  last.start();
  player.destroy();
  assert(last.released && last.muted && last.paused);
  assert.equal(blobs.size, 0);
  assert.equal(root.children.size, 0);
  assert.deepEqual(events.slice(-2), [true, false]);
  const count = tracks.length;
  const remounted = sandbox.LocalPlayer.mount(root);
  player.destroy();
  select('après.mp3');
  last.emit('playing');
  assert.equal(tracks.length, count);
  assert.equal(get('status').dataset.state, 'empty');
  assert.equal(events.at(-1), false);
  const picker = get('file');
  picker.files = [{name:'en attente.mp3', type:'audio/mpeg', size:123}];
  picker.emit('change');
  const pending = tracks.at(-1);
  pending.metadata(20);
  get('arm').click();
  get('play').click();
  assert.equal(get('status').dataset.state, 'starting');
  const before = events.length;
  remounted.destroy();
  pending.reject(new Error('authorization lost'));
  pending.emit('playing');
  await new Promise(resolve => setImmediate(resolve));
  assert(pending.released && pending.muted && pending.paused);
  assert.equal(events.length, before);
  assert.equal(blobs.size, 0);
  assert.equal(root.children.size, 0);
}

async function checkWave() {
  const rate = 22050, root = new Element();
  const player = sandbox.LocalPlayer.mount(root);
  const get = id => root.querySelector('#local-' + id);
  const button = get('analyse'), canvas = get('wave'), status = get('wave-status');
  const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); };
  let reads = 0;
  function select(seconds, size = 1000) {
    get('file').files = [{name:'signal.wav', type:'audio/wav', size,
      async arrayBuffer() { reads++; return new ArrayBuffer(8); }}];
    get('file').emit('change');
    tracks.at(-1).metadata(seconds);
    return tracks.at(-1);
  }
  const buffer = (seconds, signal) => {
    const data = Float32Array.from({length:Math.round(seconds * rate)}, (_, i) => signal(i / rate));
    return {data, length:data.length, duration:data.length / rate};
  };
  const tone = (frequency, level = .8) => t => level * Math.sin(2 * Math.PI * frequency * t);
  async function analyse(seconds, signal) {
    const track = select(seconds);
    button.click();
    button.click();
    assert(button.disabled);
    assert.equal(status.dataset.state, 'analysing');
    await settle();
    decodes.at(-1).resolve(buffer(seconds, signal));
    await settle();
    assert.equal(status.dataset.state, 'ready', status.textContent);
    assert(!canvas.hidden && !get('wave-legend').hidden && button.disabled);
    assert.equal(track.plays, 0);
    return draws.at(-1)[1];
  }

  assert(button.disabled && canvas.hidden);
  select(5);
  await settle();
  assert(!button.disabled && reads === 0 && contexts.length === 0, 'analysis must stay voluntary');

  const colors = [[53,121,255], [255,153,63], [234,250,255]];
  for (const [frequency, band] of [[60,0], [700,1], [6000,2]]) {
    const wave = await analyse(2, tone(frequency));
    assert.equal(wave.bandSource, 'local');
    assert.equal(wave.duration, 2000);
    assert.equal(wave.samples.length, 100);
    assert.equal(wave.bands.length, 100);
    for (let i = 5; i < 95; i++) {
      const levels = wave.bands[i];
      assert(levels[band] >= 28, `${frequency} Hz: ${levels}`);
      assert(levels.every((level, other) => other === band || level <= 1), `${frequency} Hz leaks: ${levels}`);
      assert.equal(wave.samples[i][0], levels[band]);
      wave.samples[i].slice(1).forEach((value, c) => assert(Math.abs(value - colors[band][c]) <= 12));
    }
  }
  // At a cutoff, both neighbours sit at -6 dB and share the signal equally.
  for (const [frequency, pair] of [[200,[0,1]], [2500,[1,2]]]) {
    const levels = (await analyse(1, t => tone(frequency, .4)(t) + tone(60, .0001)(t))).bands[25];
    assert(Math.abs(levels[pair[0]] - levels[pair[1]]) <= 2, `${frequency} Hz: ${levels}`);
  }
  const quiet = await analyse(1, () => 0);
  assert(quiet.samples.flat().every(value => value === 0) && quiet.bands.flat().every(value => value === 0));
  const faint = await analyse(1, tone(700, .001));
  assert(faint.bands.every(levels => Math.max(...levels) <= 4), 'noise must not be blown up');

  // Chunk boundaries cannot show, and each render stays short.
  const before = contexts.length;
  const long = await analyse(61, tone(60));
  assert.equal(contexts.length - before, 4); // One decoder, three chunks.
  assert(contexts.slice(before).every(context => context.length <= 30.24 * rate));
  assert.equal(long.bands.length, 3050);
  assert(long.bands.slice(5, -5).every(levels => levels[0] >= 30 && levels[1] <= 1 && levels[2] === 0));

  const track = tracks.at(-1);
  track.currentTime = 12.5;
  track.emit('timeupdate');
  assert.equal(JSON.stringify(draws.at(-1).slice(2)), '[{"number":1,"cues":[]},12500,false]');
  assert.equal(draws.at(-1)[0], canvas);
  const drawn = draws.length;
  observers.at(-1).callback();
  assert.equal(draws.length, drawn + 1);

  // Refusals happen before the file is read or decoded.
  const readCount = reads;
  select(601);
  assert(button.disabled && canvas.hidden && /10 minutes/.test(status.textContent));
  select(60, 64 * 1024 * 1024 + 1);
  assert(button.disabled && /64 Mo/.test(status.textContent) && !get('arm').disabled);
  button.click();
  await settle();
  assert.equal(reads, readCount);

  select(5);
  button.click();
  await settle();
  decodes.at(-1).resolve({length:601 * rate, duration:601});
  await settle();
  assert(!button.disabled && canvas.hidden && /trop long/.test(status.textContent));
  button.click();
  await settle();
  decodes.at(-1).reject(new Error('unsupported'));
  await settle();
  assert.equal(get('status').dataset.state, 'ready'); // Playback does not depend on the analysis.
  assert(!button.disabled && /impossible/.test(status.textContent));

  // A new selection drops the old result and waits for the old decoder before starting its own.
  button.click();
  await settle();
  const stale = decodes.at(-1), count = decodes.length, drawCount = draws.length;
  select(2);
  assert(!button.disabled && canvas.hidden && status.textContent === '');
  button.click();
  await settle();
  assert.equal(decodes.length, count);
  stale.resolve(buffer(5, tone(60)));
  await settle();
  assert.equal(decodes.length, count + 1);
  assert.equal(draws.length, drawCount);
  assert.equal(status.dataset.state, 'analysing');

  const contextCount = contexts.length;
  player.destroy();
  decodes.at(-1).resolve(buffer(2, tone(60)));
  await settle();
  assert.equal(draws.length, drawCount);
  assert.equal(contexts.length, contextCount);
  assert(observers.at(-1).disconnected);
  assert.equal(blobs.size, 0);
}

check().then(checkWave).then(() => console.log('Local audio player checks passed.')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
