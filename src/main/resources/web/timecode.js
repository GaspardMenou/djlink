// Display only. The sample comes from the chosen track, never the light reference or a BPM.
class TimecodeSegment {
  static key(deck, generation) {
    const known = value => typeof value === 'string' && value && value !== 'NO_TRACK' && value !== 'UNKNOWN';
    if (!deck || !generation || !Number.isInteger(deck.number) || !Number.isInteger(deck.sourcePlayer)
        || deck.sourcePlayer <= 0 || !known(deck.source) || !known(deck.trackType)
        || !Number.isSafeInteger(deck.trackId) || deck.trackId <= 0) return '';
    return JSON.stringify([generation, deck.sourceGeneration, deck.number, deck.sourcePlayer,
      deck.source, deck.trackType, deck.trackId]);
  }

  static format(frame, fps) {
    const seconds = Math.floor(frame / fps);
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60, frame % fps]
      .map(value => String(value).padStart(2, '0')).join(':');
  }

  static unavailable(d, latency) {
    if (!d || d.conflict || !d.online || !d.statusAvailable) return 'Signal du lecteur perdu';
    if (d.ended) return 'Fin de piste';
    if (!d.playing) return 'Lecture interrompue';
    if (d.looping || d.emergencyLoop) return 'Boucle en cours';
    if (d.reverse || d.slipping) return 'Lecture inversée ou Slip';
    if (!d.positionPrecise || !Number.isFinite(d.position) || d.position < 0
        || !Number.isFinite(d.pitch) || d.pitch <= -100 || !Number.isSafeInteger(d.transportRevision))
      return 'Position précise requise';
    if (!Number.isFinite(d.positionAgeMs) || d.positionAgeMs < 0 || !Number.isFinite(latency) || latency < 0
        || Math.max(d.positionAgeMs, d.network?.ageMs ?? 0) + latency >= 500) return 'Position périmée';
    return '';
  }

  static validate({start, end, fps, offset}, duration) {
    if (![24, 25, 30].includes(fps) || !Number.isSafeInteger(offset)) return 'Cadence ou décalage invalide';
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start
        || end > 86400000 || (duration > 0 && end > duration * 1000)) return 'Vérifie les bornes du segment';
    if (Math.floor(start * fps / 1000) + offset < 0 || Math.ceil(end * fps / 1000) + offset > 86400 * fps)
      return 'Le timecode doit rester entre 0 et 24 h';
    return '';
  }

  config = null;
  reason = '';
  stop(reason = '') {
    this.config = null;
    this.reason = reason;
    return null;
  }

  arm(config, sample, now) {
    if (this.config) return false;
    const d = sample?.deck;
    const reason = !config.key || config.key !== sample?.key ? 'Choisis un morceau'
      : TimecodeSegment.unavailable(d, now - sample.requestedAt)
        || TimecodeSegment.validate(config, d.duration)
        || (d.position >= config.end ? 'Segment déjà terminé' : '');
    if (reason) { this.stop(reason); return false; }
    this.config = {...config, revision:d.transportRevision};
    this.reason = '';
    this.sample = sample;
    this.lastMove = sample.at;
    this.frame = null;
    this.read(now);
    return !!this.config;
  }

  update(sample, now) {
    if (!this.config) return;
    if (!sample || this.config.key !== sample.key) return this.stop('Lecteur ou morceau remplacé');
    const d = sample.deck;
    const reason = TimecodeSegment.unavailable(d, now - sample.requestedAt);
    if (reason) return this.stop(reason);
    if (d.transportRevision !== this.config.revision) return this.stop('Transport interrompu');
    const previous = this.sample;
    const elapsed = sample.at - previous.at;
    if (elapsed < 0 || TimecodeSegment.unavailable(previous.deck, now - previous.requestedAt))
      return this.stop('Réception interrompue');
    const advance = d.position - previous.deck.position;
    const expected = elapsed * (1 + previous.deck.pitch / 100);
    if (advance < 0 || Math.abs(advance - expected) > 160) return this.stop('Saut de position');
    if (advance > 0) this.lastMove = sample.at;
    this.sample = sample;
    this.read(now);
  }

  read(now) {
    if (!this.config) return null;
    const {deck, at, requestedAt} = this.sample;
    const reason = TimecodeSegment.unavailable(deck, now - requestedAt);
    if (reason || now - this.lastMove >= 500) return this.stop(reason || 'Position figée');
    const {start, end, fps, offset} = this.config;
    // TimeFinder has already advanced the position to the snapshot. Do not add packet age twice.
    const ms = deck.position + Math.max(0, now - at) * (1 + deck.pitch / 100);
    if (ms >= end) return this.stop('Fin du segment');
    if (deck.position < start && this.frame == null) return null;
    this.frame = Math.max(this.frame ?? 0, Math.floor(ms * fps / 1000) + offset);
    return TimecodeSegment.format(this.frame, fps);
  }
}
if (typeof module !== 'undefined') module.exports = TimecodeSegment;

globalThis.createSequences = function createSequences() {
  const offline = location.protocol === 'file:' && document.documentElement.hasAttribute('data-offline');
  const loopback = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (!offline && !loopback) return null;
  const dialog = $('seq-dialog'), open = $('seq-open'), root = $('local-player'), picker = $('tc-deck');
  const segment = new TimecodeSegment();
  let audio, playing = false, choices = [], signature = '', timer;
  const selected = () => choices.find(s => s.key === picker.value);
  const title = d => `${d.model || 'Deck'} · ${d.number} — ${d.title || 'Morceau #' + d.trackId}`;
  const config = () => ({
    key:picker.value, fps:Number($('tc-fps').value),
    start:Math.round($('tc-in').valueAsNumber * 1000), end:Math.round($('tc-out').valueAsNumber * 1000),
    offset:$('tc-offset').valueAsNumber
  });
  const blocked = (sample, now) => !sample ? 'Choisis un lecteur et un morceau chargé'
    : simulation && player.paused ? 'Simulation en pause'
    : TimecodeSegment.unavailable(sample.deck, now - sample.requestedAt);

  function draw() {
    clearTimeout(timer);
    const now = performance.now(), sample = selected(), d = sample?.deck;
    const value = segment.read(now), armed = !!segment.config;
    const cfg = segment.config || config();
    const source = d ? `Deck ${d.number} · ${cfg.fps} i/s · ${cfg.offset >= 0 ? '+' : ''}${Number.isFinite(cfg.offset) ? cfg.offset : '—'} im` : '';
    const status = armed ? value ? 'Actif' : 'Armé · attente de l’entrée' : 'Désarmé';
    const indicator = $('seq-indicator');
    indicator.hidden = !armed && !playing;
    updateText(indicator, [playing && '▶ Audio', armed && (value || 'TC armé')].filter(Boolean).join(' · '));
    $('regie-tc').hidden = !armed;
    updateText($('regie-tc-value'), value || (armed ? 'En attente' : ''));
    updateText($('regie-tc-source'), armed ? 'TC · ' + source : '');
    updateText($('tc-counter'), value || 'N/D');
    updateText($('tc-state'), status);
    $('segment').dataset.mode = value ? 'active' : armed ? 'armed' : 'off';
    $('tc-fields').disabled = armed;
    $('tc-stop').hidden = !armed;
    $('tc-arm').hidden = armed;
    if (dialog.open) {
      const unavailable = blocked(sample, now);
      const invalid = unavailable || TimecodeSegment.validate(cfg, d.duration)
        || (d.position >= cfg.end ? 'Segment déjà terminé' : '');
      $('tc-arm').disabled = !!invalid;
      $('tc-now').disabled = !!unavailable;
      updateText($('tc-source'), source);
      updateText($('tc-elapsed'), 'Écoulé ' + formatTime(d?.position));
      updateText($('tc-remaining'), 'Restant ' + formatTime(d?.duration && d.position != null
        ? Math.max(0, d.duration * 1000 - d.position) : null));
      updateText($('tc-reason'), armed ? title(d) : segment.reason || invalid || 'Prêt à armer');
      if (simulation) {
        updateText($('tc-pause'), player.paused ? 'Reprendre' : 'Pause');
        updateText($('tc-loss'), player.positionsLost ? 'Rétablir les positions' : 'Couper les positions');
      }
    }
    // A stalled poll must expire the display even if no more samples arrive.
    if (armed || dialog.open) timer = setTimeout(draw, armed ? 25 : 250);
  }

  function disarm(reason) {
    segment.stop(reason);
    draw();
  }
  $('tc-stop').onclick = $('regie-tc-stop').onclick = () => disarm('Désarmé manuellement');
  $('tc-arm').onclick = () => {
    const sample = selected(), now = performance.now();
    if (segment.config || !dialog.open || blocked(sample, now)) return;
    segment.arm(config(), sample, now);
    draw();
  };
  $('tc-now').onclick = () => {
    const d = selected()?.deck;
    if (!d || segment.config) return;
    $('tc-in').value = Math.floor(d.position) / 1000;
    $('tc-out').value = Math.min(d.duration || 86400, Number($('tc-in').value) + 10);
    disarm('');
  };
  $('tc-fields').oninput = () => { if (!segment.config) disarm(''); };
  picker.onchange = () => {
    $('tc-in').value = '0';
    $('tc-out').value = '';
    $('tc-offset').value = '0';
    disarm('');
  };
  $('tc-pause').onclick = () => { if (simulation) $('sim-play').click(); };
  $('tc-loss').onclick = () => {
    if (!simulation || !(player.session instanceof DjSimulation)) return;
    player.positionsLost = !player.positionsLost;
    player.redraw(true);
  };
  $('tc-jump').onclick = () => {
    if (!simulation) return;
    const seek = $('sim-seek');
    seek.value = (player.time() + 5000) % player.session.durationMs;
    seek.dispatchEvent(new Event('input'));
  };
  root.addEventListener('playback', event => { playing = event.detail.playing; draw(); });
  open.onclick = () => {
    if (!audio || dialog.open) return;
    dialog.showModal();
    draw();
  };
  dialog.onclose = draw;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && segment.config) disarm('Page masquée');
  });
  function close() {
    clearTimeout(timer);
    segment.stop();
    if (dialog.open) dialog.close();
    audio?.destroy();
    audio = null;
    playing = false;
    open.hidden = true;
    draw();
  }
  window.addEventListener('pagehide', close);

  function update(s, requestedAt) {
    // A disconnected console can still stop or play its own file. A LAN copy never mounts it.
    if (!simulation && s && s.captureRemaining == null) { if (audio) close(); return; }
    if (!audio && (s || simulation)) {
      audio = LocalPlayer.mount(root);
      open.hidden = false;
      updateText($('seq-mode'), simulation ? 'Simulation · audio local réel' : 'Poste local');
    }
    if (!audio) return;
    const now = performance.now();
    const demo = simulation && player.session instanceof DjSimulation;
    $('tc-demo').hidden = !demo;
    choices = (s?.decks || []).filter(d => d.statusAvailable && !d.conflict && (!simulation || demo))
      .map(deck => ({deck, key:TimecodeSegment.key(deck, s.sourceGeneration), at:now, requestedAt:requestedAt ?? now}))
      .filter(sample => sample.key);
    const next = JSON.stringify(choices.map(c => [c.key, title(c.deck)]));
    if (next !== signature) {
      const previous = picker.value;
      picker.replaceChildren(new Option('Choisir un morceau', ''),
        ...choices.map(c => new Option(title(c.deck), c.key)));
      picker.value = choices.some(c => c.key === previous) ? previous : '';
      signature = next;
    }
    if (segment.config) {
      if (!s) segment.stop('Connexion perdue');
      else if (simulation && player.paused) segment.stop('Simulation en pause');
      else segment.update(selected(), now);
    }
    if (dialog.open || segment.config || !$('regie-tc').hidden) draw();
  }
  return {update};
};
