// The player has no transport. Imported frames supply deck data only, never settings.
class RecordedSession {
  constructor(data) {
    const frames = data?.frames;
    if (data?.version !== 1 || !Array.isArray(frames) || !frames.length || frames.length > 20000)
      throw new Error('Format de session inconnu');
    let previous = -1;
    this.frames = frames.map(({at, state}) => {
      if (!Number.isSafeInteger(at) || at <= previous || at > 3_600_000 || !Array.isArray(state?.decks)
          || state.decks.length < 4 || state.decks.length > 6)
        throw new Error('Chronologie invalide');
      previous = at;
      const decks = state.decks.map((d,i) => {
        if (d.number !== i+1 || typeof d.statusAvailable !== 'boolean') throw new Error('Deck invalide');
        const deck = {number:d.number, cues:[], network:null};
        for (const key of ['statusAvailable','online','onAir','master','playing','ended','reverse','synced','looping','loopInferred','positionPrecise','emergencyLoop','slipping'])
          deck[key] = typeof d[key] === 'boolean' ? d[key] : null;
        for (const key of ['trackId','sourcePlayer','position','pitch','beat','beatNumber','beatAt','duration','bpm','loopStart','loopEnd','loopBeats'])
          deck[key] = Number.isFinite(d[key]) ? d[key] : null;
        for (const key of ['model','trackType','source','key','title','artist'])
          deck[key] = typeof d[key] === 'string' ? d[key].slice(0,200) : null;
        return deck;
      });
      return {at, decks};
    });
    if (this.frames[0].at !== 0) throw new Error('Début de session manquant');
    this.durationMs = previous + 100;
    this.sourceGeneration = 'capture-' + performance.now();
  }
  waveFor() { return null; }
  stateAt(t) {
    let a = 0, b = this.frames.length;
    while (a+1 < b) {
      const m = (a+b) >> 1;
      if (this.frames[m].at <= t) a = m;
      else b = m;
    }
    const decks = this.frames[a].decks.map(d => ({...d}));
    return {sourceGeneration:this.sourceGeneration, decks, connected:decks.some(d=>d.statusAvailable),
      received:0, linkMessage:'Relecture', target:'Capture locale', selectedDeck:decks.find(d=>d.master)?.number,
      settings:{deck:0,osc:false}, outputBpm:null, midiActive:false};
  }
}

class SessionPlayer {
  offset = 0;
  paused = false;
  waveFor(number) { return this.session.waveFor(number); }
  time() {
    return (this.offset + (this.paused ? 0 : performance.now()-this.origin)) % this.session.durationMs;
  }
  start(renderFrame) {
    document.body.classList.add('simulation');
    $('sim-controls').hidden = false;
    $('mode').textContent = 'Retour au direct';
    $('mode').href = location.pathname;
    $('apply').disabled = true;
    const seek = $('sim-seek');
    const draw = (reset = false) => {
      const t = this.time();
      const s = this.session.stateAt(t);
      if (reset || t < this.last) for (const d of s.decks) motions.set(d.number, new DeckMotion());
      this.last = t;
      renderFrame(s);
      seek.value = t;
      $('sim-time').textContent = formatTime(t) + ' / ' + formatTime(this.session.durationMs);
      $('sim-play').textContent = this.paused ? 'Reprendre' : 'Pause';
    };
    const setup = $('sim-setup');
    const load = session => {
      this.session = session;
      this.offset = 0; this.origin = performance.now(); this.paused = false;
      seek.max = session.durationMs - 1;
      setup.hidden = session instanceof RecordedSession;
      $('sim-name').hidden = $('sim-reset').hidden = !setup.hidden;
      $('sim-error').hidden = true;
      draw(true);
    };
    $('sim-play').onclick = () => {
      this.offset = this.time(); this.origin = performance.now(); this.paused = !this.paused;
      draw(true);
    };
    seek.oninput = () => {
      this.offset = Number(seek.value); this.origin = performance.now(); draw(true);
    };
    $('sim-import').onclick = () => $('sim-file').click();
    $('sim-file').onchange = async event => {
      const file = event.target.files[0]; if (!file) return;
      try {
        if (file.size > 16 * 1024 * 1024) throw new Error();
        load(new RecordedSession(JSON.parse(await file.text())));
      } catch {
        $('sim-error').hidden = false;
        $('sim-error').textContent = 'Session invalide. Choisis un export JSON de ReplayExport de 16 Mo maximum.';
      } finally { event.target.value = ''; }
    };
    const demo = () => load(new DjSimulation(Number(setup.value)));
    $('sim-reset').onclick = demo;
    setup.onchange = demo;
    demo();
    setInterval(() => { if (!this.paused && !document.hidden) draw(); }, 100);
  }
}
if (typeof module !== 'undefined') module.exports = RecordedSession;
