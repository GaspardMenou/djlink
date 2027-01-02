// The set timer belongs to this page. Neither the player nor the light reference drives it.
globalThis.Regie = (() => {
  const el = id => document.getElementById('regie-' + id);
  const dialog = el('dialog'), confirm = el('confirm-dialog');
  const text = (id, value) => updateText(el(id), value);
  const pad = n => String(n).padStart(2, '0');
  const duration = ms => [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60,
    Math.floor(ms / 1000) % 60].map(pad).join(':');
  let started = null, elapsed = 0, timer, forecastTimer, sampledAt;
  function tick() {
    text('time', new Date().toLocaleTimeString('fr-FR'));
    text('duration', duration(elapsed + (started == null ? 0 : performance.now() - started)));
    text('start', started != null ? 'Pause' : elapsed ? 'Reprendre' : 'Démarrer');
    el('reset').disabled = started == null && !elapsed;
  }
  el('start').onclick = () => {
    if (started == null) started = performance.now();
    else { elapsed += performance.now() - started; started = null; }
    tick();
  };
  el('reset').onclick = () => { elapsed = 0; started = null; tick(); };

  let snapshot = null, analysis, pending = null, request = null, channelTargets = [];
  const writable = () => !!snapshot?.lightReference && (simulation ? player.session.hybrid : snapshot.captureRemaining != null);
  const same = (a, b) => a.id === b.id && a.sessionId === b.sessionId;
  const label = s => s.label + (s.origin === 'bridge' ? ' · Pi' : '');
  const origin = s => s.origin === 'bridge' ? 'Pi' : s.origin === 'simulation' ? 'Simulation'
    : s.origin === 'replay' ? 'Rejeu' : s.kind === 'link' ? 'Local' : s.kind === 'midi' || s.kind === 'mixer' ? 'USB local' : 'Ethernet';
  const signed = (n, digits) => n == null ? '—' : (n > 0 ? '+' : '') + n.toFixed(digits);
  const delay = ms => ms == null ? '—' : (ms / 1000).toFixed(2).replace('.', ',') + ' s';
  const deckName = () => snapshot?.settings?.deck ? 'Deck ' + snapshot.settings.deck : 'Deck master automatique';
  const observation = s => liveInput(s, snapshot.bridge);
  const selectable = s => s.sessionId && observation(s).fresh && !s.portLost
    && (simulation || s.transport === 'playing' && s.bpm > 0);
  function outputs() {
    if (simulation) return 'Simulation sans envoi · direct inchangé';
    if (!snapshot) return 'État des sorties inconnu';
    const routes = [snapshot.midiActive && 'MIDI', snapshot.settings?.osc && 'OSC'].filter(Boolean).join(' + ');
    if (snapshot.outputError) return 'Erreur de sortie · ' + snapshot.outputError;
    return !routes ? 'Sorties coupées' : (snapshot.outputBpm == null ? 'Sorties en attente · ' : 'Sorties actives · ') + routes;
  }

  function clock(card, row, signal) {
    const s = row.source, choice = snapshot.lightReference;
    const set = (selector, value) => updateText(card.querySelector(selector), value);
    const deck = row.deck;
    const track = deck ? [deck.title, deck.artist].filter(Boolean).join(' · ') || 'Titre indisponible'
      : s.kind === 'link' ? 'Session Ableton Link' : 'Horloge MIDI';
    const tempo = row.bpm, phase = row.phase;
    const transport = signal.fresh ? s.transport : 'unknown';
    card.classList.toggle('selected', row.selected);
    card.classList.toggle('lost', !signal.fresh);
    set('h3', s.label);
    set('.regie-origin', (row.selected && !writable() ? 'Référence · ' : '') + origin(s));
    set('.regie-track', track);
    card.querySelector('.regie-track').title = track;
    set('.regie-signal', signal.signal);
    set('.regie-age', ageText(signal.ageMs, 'Âge'));
    set('.regie-tempo', bpm(tempo));
    set('.regie-transport', {playing:'▶ Lecture', stopped:'■ Arrêt'}[transport] || 'Transport inconnu');
    card.querySelector('.regie-transport').classList.toggle('playing', transport === 'playing');
    const strip = card.querySelector('.source-phase');
    strip.classList.toggle('unknown', phase == null);
    strip.firstElementChild.style.transform = `scaleX(${phase ?? 0})`;
    set('.regie-delta-bpm', signed(row.deltaBpm, 1));
    set('.regie-delta-phase', signed(row.deltaPhase, 2));
    set('.regie-quality', row.quality);
    const canvas = card.querySelector('.regie-wave');
    const wave = signal.fresh && deck?.statusAvailable && waves.get(deck.number);
    canvas.hidden = !wave;
    if (wave) drawWave(canvas, wave, deck, deck.position, false);
    const activeLoop = signal.fresh && deck?.statusAvailable && (deck.looping || deck.emergencyLoop);
    card.classList.toggle('has-loop', !!activeLoop);
    const flags = deck && signal.fresh && deck.statusAvailable ? [
      deck.position == null ? 'Position inconnue' : (deck.positionPrecise ? '' : '≈ ') + formatTime(deck.position),
      deck.master && 'Master', deck.synced && 'Sync', deck.onAir && 'On air',
      activeLoop && [loopLabel(deck), loopBounds(deck)].filter(Boolean).join(' · '), deck.reverse && 'Reverse'
    ].filter(Boolean).join(' · ') : '';
    const loop = row.patternLoop;
    const position = loop ? ` · boucle, temps ${loop.beat}/${loop.length}` : '';
    set('.regie-pattern', deck ? flags : row.pattern ? 'En cours · ' + row.pattern + position : 'Motif inconnu');
    const at = row.pendingBar ? ' · mesure ' + row.pendingBar : '';
    set('.regie-pending', row.pending ? 'En attente confirmée · ' + row.pending + at : '');
    const button = card.querySelector('button');
    button.hidden = !writable();
    button.disabled = !!request || !!choice?.locked || !selectable(s) || row.selected && !!choice?.id;
    const action = row.selected ? choice?.id ? '✓ Référence' : 'Fixer la référence' : 'Choisir';
    updateText(button, action);
    button.setAttribute('aria-label', action + ' · ' + label(s));
    button.onclick = () => propose(s, false);
  }

  // Keep the controls stable across polls. Never put source or track names into markup.
  function cardFor(list, source, mixer) {
    let card = [...list.children].find(node => node.dataset.regieId === source.id);
    if (!card) {
      const template = mixer ? $('live-mixer-template') : el('source-template');
      card = template.content.firstElementChild.cloneNode(true);
      card.dataset.regieId = source.id;
      if (mixer) {
        if (simulation) card.querySelectorAll('select,small').forEach(node => node.remove());
        card.querySelector('.live-note').textContent = 'Positions MIDI uniquement · aucun niveau audio';
      }
      list.append(card);
    }
    return card;
  }
  function sources() {
    const rows = analysis.rows, mixers = (snapshot?.sources || []).filter(s => s.kind === 'mixer');
    const list = el('sources'), mixerList = el('mixers');
    for (const card of [...list.children])
      if (!rows.some(r => r.source.id === card.dataset.regieId)) card.remove();
    for (const card of [...mixerList.children])
      if (!mixers.some(s => s.id === card.dataset.regieId)) card.remove();
    let lost = 0;
    for (const row of rows) {
      const signal = observation(row.source);
      if (signal.lost) lost++;
      clock(cardFor(list, row.source, false), row, signal);
    }
    for (const s of mixers) {
      const signal = observation(s), card = cardFor(mixerList, s, true);
      if (signal.lost) lost++;
      card.classList.toggle('lost', !signal.fresh);
      updateText(card.querySelector('h3'), s.label + ' · ' + origin(s));
      updateText(card.querySelector('.source-signal'), signal.signal);
      updateText(card.querySelector('.source-age'), ageText(signal.ageMs, 'Âge'));
      renderMixerChannels(card, signal, channelTargets);
    }
    el('empty').hidden = !!rows.length || !snapshot;
    text('loss', !snapshot ? 'Connexion perdue' : lost > 1 ? lost + ' signaux perdus' : lost ? '1 signal perdu' : '');
  }

  function reference() {
    const {reference, projection} = analysis, choice = snapshot?.lightReference;
    const s = reference?.source, locked = !!choice?.locked;
    const active = s && choice?.active && observation(s).fresh;
    const name = s ? label(s) : choice?.id || (snapshot ? deckName() : 'Indisponible');
    text('name', name);
    text('status', !snapshot ? 'Hors ligne' : active ? 'Active' : !s && choice?.id ? 'Session perdue'
      : !s ? 'En attente' : !observation(s).fresh ? 'Signal perdu' : s.transport === 'stopped' ? 'Arrêt'
      : s.transport !== 'playing' ? 'Transport inconnu' : 'Suspendue');
    el('status').classList.toggle('playing', !!active);
    text('bpm', bpm(active ? s.bpm : null));
    text('position', s?.fresh && s.unit === 'ms' && s.position != null ? 'Position ' + duration(s.position) : '');
    text('follow', !choice ? '' : locked ? 'Verrouillée' : choice.id ? 'Manuelle' : deckName());
    el('deck').hidden = !writable() || simulation || !choice?.id;
    el('deck').disabled = !!request || locked;
    el('lock').hidden = !writable();
    el('lock').disabled = !!request || !locked && (!s || !selectable(s));
    text('lock', locked ? 'Déverrouiller' : 'Verrouiller');
    forecast(active ? projection : null, s?.bpm);
  }

  function forecast(projection, tempo) {
    clearTimeout(forecastTimer);
    const frozen = simulation && player.paused;
    const age = frozen ? 0 : performance.now() - sampledAt;
    // Keep only the four boundaries estimated from this sample. Don't extend a stalled feed.
    const p = age < 250 ? projection : null;
    const remaining = ms => ms > age ? delay(ms - age) : '—';
    el('pulses').classList.toggle('available', !!p);
    for (const [i, pulse] of [...el('pulses').children].entries()) {
      const due = p && p.beatMs + i * 60000 / tempo;
      updateText(pulse, due > age ? '+' + remaining(due) : '—');
      pulse.classList.toggle('downbeat', due > age && !!p?.meter && (p.beat + i) % p.meter === 0);
    }
    text('meter', !p ? 'Projection indisponible' : p.beatMs <= age ? 'En attente du temps suivant'
      : p.meter ? `Mesure ${p.bar} · temps ${p.beat}/${p.meter}` : 'Métrique inconnue');
    text('bar', remaining(p?.barMs));
    text('phrase', remaining(p?.phraseMs));
    if (p && !frozen && dialog.open) forecastTimer = setTimeout(() => forecast(p, tempo), 32);
  }

  function draw() {
    if (!dialog.open && snapshot) return;
    analysis = snapshot ? Rhythm.analyze(snapshot, Number(el('bars').value)) : {rows:[]};
    text('mode', simulation ? 'Simulation hybride' : !snapshot ? 'Hors ligne' : writable() ? 'Direct local' : 'Direct · lecture seule');
    const bridge = snapshot?.bridge;
    text('bridge', bridge ? `Pi ${bridge.id} · ${bridge.connected ? 'connecté' : 'liaison perdue'}` : '');
    el('bridge').classList.toggle('lost', !!bridge && !bridge.connected);
    text('outputs', outputs());
    reference();
    sources();
    if (pending) {
      text('confirm-outputs', outputs());
      if (!valid(pending)) {
        cancel();
        text('message', 'La sélection a changé ou la source a été perdue. Vérifie la référence.');
      }
    }
  }

  // The confirmation belongs to one exact revision and one source session.
  function valid(change) {
    if (!writable() || request || !dialog.open) return false;
    const choice = snapshot.lightReference;
    if (choice.revision !== change.revision) return false;
    if (choice.locked) return !change.locked && same(change, choice);
    if (!change.id) return !simulation && change.deck === snapshot.settings.deck;
    return analysis.rows.some(({source}) => same(change, source) && selectable(source));
  }
  function propose(target, locked) {
    if (!writable() || !target) return;
    const choice = snapshot.lightReference;
    const change = {id:target.id, sessionId:target.sessionId, locked, revision:choice.revision, deck:snapshot.settings.deck};
    if (!valid(change)) return;
    pending = change;
    const name = target.label ? label(target) : target.id || deckName();
    text('question', choice.locked ? 'Déverrouiller la référence actuelle ?' : locked ? `Verrouiller sur ${name} ?`
      : change.id ? `Utiliser ${name} comme référence lumière ?` : `Revenir au réglage deck · ${name} ?`);
    text('confirm-outputs', outputs());
    text('message', '');
    confirm.showModal();
  }
  function cancel() {
    pending = null;
    if (confirm.open) confirm.close();
  }
  el('lock').onclick = () => {
    const choice = snapshot?.lightReference;
    if (choice) propose(choice.locked ? choice : analysis.reference?.source, !choice.locked);
  };
  el('deck').onclick = () => propose({id:'', sessionId:''}, false);
  el('cancel').onclick = cancel;
  confirm.oncancel = () => { pending = null; };
  el('confirm').onclick = async () => {
    const change = pending;
    cancel();
    if (!change || !valid(change)) return;
    const {id, sessionId, locked, revision} = change;
    if (simulation) {
      if (!player.setLightReference(id, locked)) text('message', 'Référence simulée indisponible.');
      return;
    }
    const token = request = {at:performance.now()};
    draw();
    try {
      const response = await fetch('/api/reference', {method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id, sessionId, locked, revision}), signal:AbortSignal.timeout(3000)});
      const result = await response.json();
      if (request !== token) return;
      if (!response.ok) text('message', result.error || 'Réglage refusé. Vérifie la référence.');
      else if (snapshot.lightReference.revision === revision) renderReference(result, token.at);
    } catch {
      if (request === token) text('message', 'Modification non confirmée. Vérifie la référence reçue.');
    } finally {
      if (request === token) { request = null; draw(); }
    }
  };

  function update(s, targets = [], requestedAt = performance.now()) {
    if (s !== snapshot) sampledAt = requestedAt;
    channelTargets = targets;
    const hide = simulation && !player?.session.hybrid;
    el('open').hidden = hide;
    if (hide && !snapshot) return;
    if (hide) s = null;
    snapshot = s;
    if (!writable()) { request = null; cancel(); }
    if (!s) text('message', '');
    draw();
    if (hide && dialog.open) dialog.close();
  }
  el('open').onclick = () => {
    if (dialog.open || el('open').hidden) return;
    dialog.showModal();
    clearInterval(timer);
    tick();
    timer = setInterval(tick, 250);
    draw();
  };
  el('bars').onchange = draw;
  dialog.onclose = () => {
    if (dialog.open) return;
    clearInterval(timer);
    clearTimeout(forecastTimer);
    cancel();
    text('message', '');
  };
  return {update};
})();
