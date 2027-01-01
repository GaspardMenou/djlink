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

const sandbox = {
  Audio:FakeAudio, AbortController,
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

check().then(() => console.log('Local audio player checks passed.')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
