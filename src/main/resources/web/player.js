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
  transportRevision = 0;
  positionsLost = false;
  offset = 0;
  paused = false;
  waveFor(number) { return this.session.waveFor(number); }
  time() {
    return (this.offset + (this.paused ? 0 : performance.now()-this.origin)) % this.session.durationMs;
  }
  setLightReference(id, locked) {
    if (!this.session.hybrid || !this.session.selectReference(id, locked, this.time())) return false;
    this.redraw();
    return true;
  }
  // Sources come from the simulation only. A recorded session has none.
  renderSources(s, t, select) {
    const sources = s.sources || [];
    $('hybrid').hidden = !sources.length;
    if (!sources.length) return;
    const list = $('hybrid-sources');
    for (const source of sources) {
      let card = [...list.children].find(node => node.dataset.source === source.id);
      if (!card) {
        card = $('source-template').content.firstElementChild.cloneNode(true);
        card.dataset.source = source.id;
        card.querySelector('.source-select').onclick = () => select(source.id);
        list.append(card);
      }
      const text = (selector, value) => updateText(card.querySelector(selector), value);
      const mixer = source.kind === 'mixer', selected = source.id === s.referenceId;
      card.classList.toggle('lost', !source.fresh);
      card.classList.toggle('selected', selected);
      text('h3', source.label);
      text('.source-signal', source.fresh ? 'Reçu' : source.ageMs == null ? 'En attente' : 'Signal perdu');
      card.querySelector('.source-tempo').hidden = card.querySelector('.source-select').hidden = mixer;
      card.querySelector('.source-controls').hidden = !mixer;
      if (mixer) {
        for (const name of ['fader1', 'crossfader']) {
          const value = source.controls?.[name] ?? null;
          const control = card.querySelector(`[data-control=${name}]`);
          updateText(control.querySelector('b'), value == null ? 'Inconnu' : `${value} / 127`);
          const track = control.querySelector('.source-track');
          track.classList.toggle('unknown', value == null);
          track.firstElementChild.style.left = `${(value ?? 0) / 127 * 100}%`;
        }
        continue;
      }
      text('.source-bpm', bpm(source.bpm));
      text('.source-transport', {playing:'▶ Lecture', stopped:'■ Stop'}[source.transport] || 'Transport inconnu');
      card.querySelector('.source-transport').classList.toggle('playing', source.transport === 'playing');
      const button = card.querySelector('.source-select');
      button.disabled = s.lightReference.locked;
      button.setAttribute('aria-pressed', String(selected));
      button.setAttribute('aria-label', `${source.label} comme référence lumière`);
      updateText(button, selected ? '✓ Référence' : 'Choisir');
    }
    const reference = DjSimulation.referenceStatus(sources, s.referenceId, s.lightReference.sessionId);
    updateText($('reference-name'), reference.source?.label || 'Aucune source');
    updateText($('reference-bpm'), bpm(reference.bpm));
    updateText($('reference-status'), reference.reason ? `Suspendue · ${reference.reason.toLowerCase()}` : 'Référence active');
    $('reference').classList.toggle('suspended', !!reference.reason);
    updateText($('hybrid-step'), this.session.stepAt(t));
    this.drawPhases(sources);
  }
  drawPhases(sources) {
    for (const card of $('hybrid-sources').children) {
      const phase = sources.find(s => s.id === card.dataset.source)?.phase ?? null;
      const bar = card.querySelector('.source-phase');
      bar.classList.toggle('unknown', phase == null);
      bar.title = phase == null ? 'Phase inconnue' : 'Phase dans le temps';
      bar.firstElementChild.style.transform = `scaleX(${phase ?? 0})`;
    }
  }
  start(renderFrame) {
    document.body.classList.add('simulation');
    $('sim-controls').hidden = false;
    $('mode').textContent = 'Retour au direct';
    $('mode').href = location.pathname;
    $('apply').disabled = true;
    const seek = $('sim-seek');
    const draw = this.redraw = (reset = false) => {
      const t = this.time();
      if (t < this.last && this.session instanceof DjSimulation) this.session.resetTransports();
      const s = this.session.stateAt(t);
      if (reset || t < this.last) {
        this.transportRevision++;
        for (const d of s.decks) motions.set(d.number, new DeckMotion());
      }
      if (this.session instanceof DjSimulation) {
        for (const d of s.decks) {
          d.positionAgeMs = this.positionsLost ? null : 0;
          d.transportRevision = this.transportRevision;
          if (this.positionsLost) { d.position = null; d.positionPrecise = false; }
        }
        if (this.positionsLost) for (const source of s.sources || []) {
          source.position = source.unit = null;
          source.capabilities = source.capabilities.filter(c => c !== 'position');
        }
      }
      this.last = t;
      renderFrame(s);
      this.renderSources(s, t, id => this.setLightReference(id, false));
      seek.value = t;
      $('sim-time').textContent = formatTime(t) + ' / ' + formatTime(this.session.durationMs);
      $('sim-play').textContent = this.paused ? 'Reprendre' : 'Pause';
    };
    const setup = $('sim-setup');
    const load = session => {
      this.session = session;
      this.positionsLost = false;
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
    $('decks').addEventListener('click', event => {
      const button = event.target.closest('button[data-player]');
      if (!button || !(this.session instanceof DjSimulation)) return;
      const n = Number(button.dataset.player), size = $('sim-loop-size').value;
      const changed = button.hasAttribute('data-hot-cue')
        ? this.session.jump(n, Number(button.dataset.hotCue), this.time())
        : this.session.toggleLoop(n, size === 'unknown' ? size : Number(size), this.time());
      if (changed) draw(true);
    });
    seek.oninput = () => {
      if (this.session instanceof DjSimulation) this.session.resetTransports();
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
    const demo = () => load(new DjSimulation(['hybrid','uptempo'].includes(setup.value) ? setup.value : Number(setup.value)));
    $('sim-reset').onclick = demo;
    setup.onchange = demo;
    demo();
    setInterval(() => { if (!this.paused && !document.hidden) draw(); }, 100);
  }
}
if (typeof module !== 'undefined') module.exports = RecordedSession;
