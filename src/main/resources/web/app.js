const $ = id => document.getElementById(id);
const colors = ['#52d9ff', '#b69cff', '#ffbc68', '#5be3bc', '#ff91ba', '#cdf67c'];
const simulation = location.search === '?simulation=1' || document.documentElement?.hasAttribute('data-offline');
let player;
let state, initialized = false, transportOnline = false;
const motions = new Map();
const waveCache = new WaveCache(), waves = waveCache.waves;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const bpm = value => value == null ? '—' : value.toFixed(1);
const zoomSeconds = () => 32 / 2 ** Number($('wave-zoom').value);
for (let n = 1; n <= colors.length; n++) {
  motions.set(n, new DeckMotion());
  const article = document.createElement('article');
  article.hidden = n > 4;
  article.className = 'deck'; article.style.setProperty('--deck-color', colors[n - 1]);
  article.innerHTML = `
    <div class="deck-head">
      <div class="deck-number"><span>DECK</span><b>${String(n).padStart(2, '0')}</b></div>
      <div class="track-info"><div class="track-heading"><div class="track-title empty" id="title-${n}">Deck vide</div></div><div class="artist" id="artist-${n}">Aucun morceau chargé</div></div>
      <div class="deck-data"><div class="deck-bpm"><span id="bpm-${n}">—</span><small>BPM</small></div><div class="beat-strip" id="beats-${n}" aria-label="Temps dans la mesure"><i></i><i></i><i></i><i></i></div></div>
      <div class="position-display"><span id="clock-${n}">--:--:--.---</span><small id="clock-label-${n}">Position du morceau</small></div>
      <span class="onair" id="air-${n}" title="Routage vers le master audio indiqué par le lecteur">AIR —</span>
    </div>
    <div class="wave-area">
      <div class="wave-head"><span class="badge" id="badge-${n}">Hors ligne</span><span class="play-state" id="play-${n}">Inconnu</span><span id="pitch-${n}">Pitch —</span><span id="key-${n}">Tonalité —</span><span class="band-source" id="band-source-${n}"></span><div class="deck-signals"><span id="sync-${n}"></span><span class="loop-times" id="bounds-${n}"></span><span class="loop-status" id="loop-${n}">Boucle —</span></div></div>
      <div class="wave-container"><canvas id="wave-${n}" class="wave-zoom" aria-label="Waveform détaillée du deck ${n}"></canvas><span class="wave-empty" id="wave-empty-${n}">Waveform en attente du matériel</span></div>
      <div class="mixer-row" role="group" data-mixer-deck="${n}" hidden aria-label="Mixer du deck ${n}, lecture seule">
        <div class="mixer-level" role="group" aria-label="Deck ${n}, niveau indisponible">
          <span class="mixer-demo-label" hidden>Démo</span><span>Niveau</span>
          <span class="meter" aria-hidden="true"><i></i></span><span class="mixer-value">Indisponible</span>
        </div>
        <div class="mixer-eq" role="group" aria-label="Égalisation du deck ${n}">
          ${['HI', 'MID', 'LOW'].map(band => `<div class="eq-control" role="group" aria-label="${band}, position indisponible" data-band="${band}"><span>${band}</span><span class="dial" aria-hidden="true"><i></i></span><b>—</b></div>`).join('')}
        </div>
        <div class="mixer-fx"><span>Sound Color FX <b>Indisponible</b></span><span>Beat FX <b>Indisponible</b></span></div>
      </div>
      <canvas id="overview-${n}" class="wave-overview" aria-label="Waveform complète du deck ${n}"></canvas>
      <div class="time-line"><span id="elapsed-${n}">--:--</span><span id="position-info-${n}">Position indisponible</span><div class="cue-list" id="cues-${n}"></div><button hidden class="sim-loop" id="sim-loop-${n}" type="button" data-player="${n}" aria-pressed="false" aria-label="Boucle simulée du deck ${n}">↻ Loop</button><span id="remaining-${n}">--:--</span></div>
    </div>`;
  $('decks').append(article);
}
function markBeat(id, beat, active) {
  [...$(id).children].forEach((el, i) => el.classList.toggle('current', active && beat === i + 1));
}
function hint() {
  const tap = $('midi-mode').value !== 'clock';
  $('note-settings').hidden = !tap;
  $('midi-hint').textContent = tap
    ? 'Dans grandMA2 : MIDI Remotes → même canal et note → CMD : Learn SpecialMaster 3.1.'
    : 'Dans Daslight : MIDI / Audio / BPM → MIDI Clock Sync. Active la même entrée MIDI.';
}
let portsRequest = 0;
const portError = 'Liste MIDI indisponible. Actualise les ports.';
const missingPort = 'Choisis un port MIDI disponible ou désactive explicitement la sortie MIDI.';
function selectMidi(value, identity) {
  const select = $('midi-port');
  select.querySelectorAll('option[data-unavailable]').forEach(option => option.remove());
  const id = String(value);
  const matches = [...select.options].filter(option => identity
    ? option.dataset.port === identity : option.value === id);
  if (matches.length === 1) { matches[0].selected = true; return; }
  const option = new Option('Destination MIDI indisponible ou ambiguë', id);
  option.dataset.unavailable = 'true';
  option.dataset.port = identity || '';
  select.append(option);
  option.selected = true;
}
async function ports() {
  if (simulation) return;
  const request = ++portsRequest;
  try {
    const response = await fetch('/api/midi', {signal: AbortSignal.timeout(3000)}); if (!response.ok) throw new Error('Liste MIDI indisponible.');
    const devices = await response.json(); const current = $('midi-port').value;
    if (request !== portsRequest) return;
    const select = $('midi-port'), identity = select.selectedOptions[0]?.dataset.port;
    select.replaceChildren(new Option('Désactivé', '-1'), ...devices.map(p => {
      const option = new Option(p.name, String(p.id));
      option.dataset.port = p.port || '';
      return option;
    }));
    selectMidi(current, identity);
    if ($('form-message').textContent === portError ||
        ($('form-message').textContent === missingPort && devices.some(p => String(p.id) === current))) message('');
    if (devices.length) hint();
    else $('midi-hint').textContent = 'Aucun port MIDI. Connecte une interface MIDI ou active un bus virtuel, puis actualise la liste.';
  } catch (e) { if (request === portsRequest) message(portError, true); }
}
function message(text, error = false) {
  $('form-message').textContent = text; $('form-message').classList.toggle('error', error);
}
function renderLoopDiagnostics(s) {
  const local = s.captureRemaining != null && !simulation;
  $('capture-panel').hidden = !local;
  if (!local) return;
  const capture = $('capture-loop');
  capture.disabled = s.captureRemaining > 0;
  capture.textContent = capture.disabled ? `Capture en cours · ${s.captureRemaining} s` : 'Capturer 20 s';
  if (!$('network-dialog').open) return;
  $('loop-rows').innerHTML = s.decks.map(d => {
    const packet = d.statusAvailable ? `${esc(d.statusFormat)} · ${d.statusBytes} octets` : 'Signal perdu';
    const bounds = d.loopSource === 'player' ? `${d.loopStart} – ${d.loopEnd} ms` : d.loopInferred && d.loopStart != null
      ? `≈ ${esc(d.loopStart)} – ${esc(d.loopEnd)} ms · ${d.loopSource === 'position' ? 'positions' : 'grille'}`
      : d.looping ? 'Non transmises' : '—';
    const changes = (s.loopChanges?.[d.number] || []).map(n => '0x' + n.toString(16)).join(' ');
    return `<tr><th>${d.number}</th><td>${packet}</td><td>${d.emergencyLoop ? 'Urgence' : d.looping == null ? '—' : d.looping ? 'Active' : 'Inactive'}</td><td>${bounds}</td><td class="changes">${changes || '—'}</td></tr>`;
  }).join('');
}
$('capture-loop').addEventListener('click', async () => {
  if (simulation || !transportOnline || state?.captureRemaining == null) return;
  const status = $('capture-status');
  try {
    const response = await fetch('/api/capture', {method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({seconds:20}), signal:AbortSignal.timeout(3000)});
    if (!response.ok) throw new Error();
    status.textContent = 'Capture lancée. Les éventuelles erreurs d’écriture sont indiquées ci-dessous.';
  } catch { status.textContent = 'Impossible de confirmer la capture. Vérifie le serveur local.'; }
});
let directLoops = localStorage.getItem('djlink.directLoops') === 'true';
$('direct-loops').checked = directLoops;
$('direct-loops').addEventListener('change', () => {
  directLoops = $('direct-loops').checked;
  localStorage.setItem('djlink.directLoops', String(directLoops));
});
function loopBounds(d) {
  if (!d.statusAvailable || !d.looping || d.loopStart == null || !(d.loopEnd > d.loopStart)) return '';
  const stamp = ms => formatTime(Math.round(ms)) + '.' + String(Math.round(ms) % 1000).padStart(3,'0');
  return `${d.loopInferred ? '≈ ' : ''}IN ${stamp(d.loopStart)}   OUT ${stamp(d.loopEnd)}`;
}
function loopLabel(d) {
  if (d.statusAvailable && d.emergencyLoop) return 'Boucle d’urgence';
  if (d.statusAvailable && d.slipping && !d.looping) return 'Slip';
  if (!d.statusAvailable || d.looping == null) return 'Boucle —';
  if (!d.looping) return 'Pas de boucle';
  if (d.loopStart == null || d.loopEnd == null) return d.slipping ? '↻ Boucle Slip' : '↻ Boucle active';
  const label = d.loopBeats ? (d.loopBeats === .25 ? '¼' : d.loopBeats) + (d.loopBeats <= 1 ? ' beat' : ' beats') : ((d.loopEnd-d.loopStart)/1000).toFixed(2) + ' s';
  const origin = d.model === 'XDJ-AZ' ? 'AZ' : d.model?.startsWith('CDJ-') ? 'CDJ' : 'Lecteur';
  return '↻ ' + (d.loopInferred ? (d.loopSource === 'position' ? 'Positions ≈ ' : 'Grille ≈ ') : simulation ? '' : origin + ' · ') + label;
}
// Xone channel associations live in this page only. They follow one device session, never a replacement.
const channelMap = new Map();
const signalText = source => source.portLost ? (source.origin === 'bridge' ? 'Port perdu · vérifier puis relancer la passerelle' : 'Port perdu') : source.fresh ? 'Reçu' : source.ageMs == null ? 'En attente' : 'Signal perdu';
const ageText = (ms, prefix = 'Reçu il y a') => ms == null ? 'Âge inconnu' : ms < 1000 ? `${prefix} ${Math.round(ms)} ms`
  : `${prefix} ${(ms / 1000).toFixed(1).replace('.', ',')} s`;
function liveInput(source, bridge) {
  const link = source.kind === 'link';
  const bridgeLost = source.origin === 'bridge' && (!bridge?.connected
    || link && source.id !== `bridge:${bridge.id}:link:session`);
  if (!link) {
    const input = bridgeLost ? {...source, fresh:false} : source;
    return {...input, signal:signalText(input), lost:!input.fresh && (input.ageMs != null || input.portLost)};
  }
  // A service with no peers can still report its own clock. It isn't a shared tempo.
  if (bridgeLost) return {...source, fresh:false, lost:true, signal:'Liaison perdue', ageMs:null};
  if (source.peers === 0) return {...source, fresh:false, lost:false, signal:'Aucun participant'};
  if (!source.fresh || source.peers == null) return {...source, fresh:false, lost:true, signal:'Service indisponible'};
  return {...source, lost:false, signal:`${source.peers} participant${source.peers > 1 ? 's' : ''}`};
}
function renderInputs(s, requestedAt) {
  const local = !!s && s.captureRemaining != null;
  $('inputs-open').hidden = !local;
  if (!local && $('inputs-dialog').open) resetInputsDialog(true);
  const bridge = s?.bridge || null;
  const error = local && s.inputError || '';
  const all = s?.sources || [];
  // A silent bridge makes its sources unknown, whatever they last reported.
  const inputs = all.filter(x => ['midi', 'mixer', 'link'].includes(x.kind)).map(x => liveInput(x, bridge));
  const targets = all.filter(x => ['cdj', 'xdj-az', 'midi'].includes(x.kind));
  if (s) for (const [key, link] of channelMap) {
    if (!link.id) continue;
    const mixer = all.find(x => x.id === link.mixerId), target = targets.find(x => x.id === link.id);
    if (mixer && mixer.sessionId !== link.mixerSession || target && target.sessionId !== link.sessionId)
      channelMap.set(key, {replaced:true});
  }
  globalThis.Regie?.update(s, targets, requestedAt);
  const panel = $('live-inputs');
  const hidden = !inputs.length && !bridge && !error;
  const resized = panel.hidden !== hidden;
  panel.hidden = hidden;
  $('input-error').hidden = !error;
  updateText($('input-error'), error);
  const status = $('bridge-status');
  status.hidden = !bridge;
  status.classList.toggle('lost', !!bridge && !bridge.connected);
  updateText(status, !bridge ? '' : bridge.connected
    ? `Passerelle ${bridge.id} · connectée · RTT ${bridge.rttMs == null ? 'inconnu' : Math.round(bridge.rttMs) + ' ms'}`
      + (bridge.jitterMs == null ? '' : ` · Gigue ${bridge.jitterMs.toFixed(1)} ms · Coupures ${bridge.interruptions}`)
    : `Passerelle ${bridge.id} · liaison perdue${bridge.error ? ' · ' + bridge.error : ''}`);
  const lost = inputs.filter(x => x.lost).length;
  updateText($('live-lost'), lost ? `${lost} ${lost > 1 ? 'signaux perdus' : 'signal perdu'}` : '');
  const list = $('live-sources');
  for (const card of [...list.children])
    if (!inputs.some(x => x.id === card.dataset.input && x.kind === card.dataset.kind)) card.remove();
  for (const source of inputs) {
    const mixer = source.kind === 'mixer', link = source.kind === 'link';
    let card = [...list.children].find(node => node.dataset.input === source.id);
    if (!card) {
      card = $(mixer ? 'live-mixer-template' : 'live-tempo-template').content.firstElementChild.cloneNode(true);
      card.dataset.input = source.id; card.dataset.kind = source.kind;
      list.append(card);
    }
    const text = (selector, value) => updateText(card.querySelector(selector), value);
    card.classList.toggle('lost', link ? source.lost : !source.fresh);
    const origin = source.origin === 'bridge' ? 'Pi' : link ? 'Local' : 'USB local';
    text('h3', `${source.label} · ${origin}`);
    text('.source-signal', source.signal);
    text('.source-age', (link ? 'Session partagée · ' : '') + ageText(source.ageMs));
    if (mixer) { renderMixerChannels(card, source, targets); continue; }
    text('.source-bpm', bpm(source.fresh ? source.bpm : null));
    const transport = source.fresh ? source.transport : 'unknown';
    text('.source-transport', {playing:'▶ Lecture', stopped:'■ Arrêtée'}[transport] || 'Transport inconnu');
    card.querySelector('.source-transport').classList.toggle('playing', transport === 'playing');
    const phase = source.fresh ? source.phase ?? null : null;
    const bar = card.querySelector('.source-phase');
    bar.classList.toggle('unknown', phase == null);
    bar.title = phase == null ? 'Phase inconnue' : 'Phase dans le temps';
    bar.firstElementChild.style.transform = `scaleX(${phase ?? 0})`;
  }
  if (resized) sizeDecks();
}
function renderXoneNotes(card, mixer) {
  let panel = card.querySelector('.xone-notes');
  if (!mixer.controls?.notes) { // Earlier bridges and fader-only simulations.
    if (panel) panel.replaceWith(panel.querySelector('.live-note'));
    return;
  }
  if (!panel) {
    panel = document.createElement('details');
    panel.className = 'xone-notes live-note';
    panel.innerHTML = '<summary></summary><div class="live-channels"></div>';
    for (const title of ['Entrées', 'CUE', 'Filtre 1', 'Filtre 2', 'Autres']) {
      const section = document.createElement('div');
      section.innerHTML = '<strong></strong><div></div>';
      section.firstChild.textContent = title;
      panel.lastChild.append(section);
    }
    const note = card.querySelector('.live-note');
    note.replaceWith(panel);
    panel.firstChild.after(note);
    panel.addEventListener('toggle', () => { panel.style.flexBasis = panel.open ? '100%' : ''; });
  }
  const notes = mixer.fresh ? mixer.controls.notes : {};
  const key = JSON.stringify(notes);
  if (panel.dataset.last === key) return;
  panel.dataset.last = key;
  const channels = ['1', '2', '3', '4', 'A', 'B', 'C', 'D'];
  const active = note => notes[note] === 127;
  const state = note => active(note) ? 'ON' : notes[note] === 0 ? 'OFF' : '—';
  const choice = (first, labels) => labels.find((_, i) => active(first + i)) ?? '—';
  const cues = channels.filter((_, n) => active(n));
  const summary = ['Boutons et sélecteurs MIDI'];
  if (cues.length) summary.push('CUE ' + cues.join(', '));
  if (active(0x0d)) summary.push('Filtre 1');
  if (active(0x11)) summary.push('Filtre 2');
  if (active(0x12)) summary.push('MUTE');
  if (!Object.keys(notes).length) summary.push('Aucune note reçue');
  updateText(panel.firstChild, summary.join(' · '));
  const filters = first => ['HPF', 'BPF', 'LPF', 'Actif'].map((name, i) => name + ' ' + state(first + i));
  const groups = [
    channels.slice(0, 6).map((ch, i) => ch + ' · ' + choice(0x13 + i * 4,
      i < 4 ? ['USB 1', 'Phono', 'Line', 'USB 2'] : ['USB 1', 'Mic', 'RTN', 'USB 2'])),
    channels.map((ch, i) => ch + ' · ' + state(i)),
    filters(0x0a), filters(0x0e),
    ['C · ' + state(8), 'D · ' + state(9), 'MUTE ' + state(0x12), 'Casque 2 · ' + choice(0x2b, [...channels, 'LR'])]
  ];
  groups.forEach((lines, i) => {
    const body = panel.lastChild.children[i].lastChild;
    body.replaceChildren(...lines.map(line => {
      const row = document.createElement('div');
      row.textContent = line;
      if (line.endsWith(' ON')) row.style.color = 'var(--mint)';
      return row;
    }));
  });
}
function renderMixerChannels(card, mixer, targets) {
  renderXoneNotes(card, mixer);
  for (const control of card.querySelectorAll('.live-control')) {
    const value = mixer.fresh ? mixer.controls?.[control.dataset.control] ?? null : null;
    updateText(control.querySelector('b'), value == null ? 'Inconnu' : `${value} / 127`);
    const track = control.querySelector('.source-track');
    track.classList.toggle('unknown', value == null);
    track.firstElementChild.style.left = `clamp(2px, ${(value ?? 0) / 127 * 100}%, 100% - 2px)`;
    const select = control.querySelector('select');
    if (!select) continue;
    const key = JSON.stringify([mixer.id, select.dataset.channel]);
    const link = channelMap.get(key);
    const target = targets.find(x => x.id === link?.id);
    const choices = [['', 'Non associée'], ...targets.map(x => [x.id, x.origin === 'bridge' ? `${x.label} · Pi` : x.label])];
    if (link?.id && !target) choices.push([link.id, `${link.label} · absent`]);
    const signature = JSON.stringify(choices);
    if (select.signature !== signature) {
      select.replaceChildren(...choices.map(([id, label]) => new Option(label, id)));
      select.signature = signature;
    }
    if (select.value !== (link?.id || '')) select.value = link?.id || '';
    select.onchange = () => {
      const chosen = (state.sources || []).find(x => x.id === select.value);
      if (chosen) channelMap.set(key, {id:chosen.id, sessionId:chosen.sessionId, label:chosen.label, mixerId:mixer.id, mixerSession:mixer.sessionId});
      else channelMap.delete(key);
      renderInputs(state);
    };
    updateText(control.querySelector('small'), link?.replaced ? 'Appareil remplacé · à associer'
      : !link ? '' : !target ? 'Source absente'
      : !target.fresh || target.origin === 'bridge' && state.bridge && !state.bridge.connected ? 'Signal perdu'
      : target.bpm == null ? 'Tempo inconnu' : `${bpm(target.bpm)} BPM`);
    const number = /^(?:cdj|xdj-az):([1-6])$/.exec(link?.id || '')?.[1];
    control.style.borderColor = number ? colors[number - 1] : '';
  }
}
let inputsRequest = 0;
function inputsMessage(text, error = false) {
  updateText($('inputs-message'), text); $('inputs-message').classList.toggle('error', error);
}
function resetInputsDialog(close) {
  inputsRequest++;
  for (const id of ['input-clock', 'input-xone']) { $(id).replaceChildren(); $(id).disabled = true; }
  $('inputs-apply').disabled = true; $('inputs-refresh').disabled = false;
  if (close && $('inputs-dialog').open) $('inputs-dialog').close();
}
// Without a body this only lists ports. A body is sent on explicit confirmation only.
async function inputsCall(body) {
  if (simulation || !transportOnline || state?.captureRemaining == null) {
    inputsMessage('Connexion au serveur local indisponible.', true); return;
  }
  const request = ++inputsRequest;
  $('inputs-apply').disabled = $('inputs-refresh').disabled = true;
  inputsMessage(body ? 'Application en cours…' : 'Recherche des ports…');
  try {
    const response = await fetch('/api/inputs', {signal: AbortSignal.timeout(5000),
      ...(body && {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)})});
    const data = await response.json();
    if (request !== inputsRequest) return;
    if (!response.ok) throw new Error(data.error || 'Réglage des entrées refusé.');
    for (const name of ['clock', 'xone']) {
      const select = $('input-' + name), current = data[name] || '';
      select.replaceChildren(new Option('Désactivé', ''),
        ...data.ports.map(p => new Option(p.description && p.description !== p.name ? `${p.name} · ${p.description}` : p.name, p.id)));
      if (current && !data.ports.some(p => p.id === current)) {
        const option = new Option('Port configuré indisponible', current);
        option.dataset.unavailable = 'true'; select.append(option);
      }
      select.value = current; select.disabled = false;
    }
    if (body) ports();
    inputsMessage(data.error || (body ? 'Entrées appliquées.' : data.ports.length ? '' : 'Aucun port d’entrée MIDI détecté.'), !!data.error);
  } catch (e) {
    if (request !== inputsRequest) return;
    inputsMessage(e.message || 'Réglage des entrées indisponible.', true);
  }
  $('inputs-apply').disabled = $('input-clock').disabled;
  $('inputs-refresh').disabled = false;
}
$('inputs-open').addEventListener('click', () => {
  resetInputsDialog(false); $('inputs-dialog').showModal(); inputsCall();
});
$('inputs-refresh').addEventListener('click', () => inputsCall());
$('inputs-dialog').addEventListener('click', event => { if (event.target === $('inputs-dialog')) $('inputs-dialog').close(); });
$('inputs-form').addEventListener('submit', event => {
  event.preventDefault();
  if ($('inputs-apply').disabled) return;
  const selects = [$('input-clock'), $('input-xone')];
  if (selects.some(select => select.selectedOptions[0]?.dataset.unavailable)) {
    inputsMessage('Rebranche puis actualise le port, choisis-en un autre ou désactive cette entrée.', true); return;
  }
  inputsCall({clock:selects[0].value, xone:selects[1].value});
});
function renderNetwork(s) {
  renderLoopDiagnostics(s);
  const stats = s.decks.map(d => d.network).filter(Boolean);
  const irregular = stats.some(n => n.ageMs > 500 || n.jitterMs > Math.max(40, n.intervalMs * .5));
  const conflicts = s.decks.filter(d => d.conflict).map(d => d.number);
  $('network-open').textContent = conflicts.length ? 'Réseau · conflit' : !s.connected ? 'Réseau · attente' : irregular ? 'Réseau · irrégulier' : 'Réseau · stable';
  $('network-open').classList.toggle('network-warning', irregular || conflicts.length > 0);
  $('network-summary').textContent = `${s.lightingError ? `Erreur d’envoi : ${s.lightingError} · ` : ''}${s.connected ? 'Signal reçu' : 'Signal en attente'} · lissage ${$('smoothing').selectedOptions[0].textContent} · extrapolation limitée à 1 seconde.`;
  $('network-rows').innerHTML = s.decks.map(d => {
    const n = d.network;
    const device = d.conflict ? 'Numéro en double' : d.model ? esc(d.model) + '<br>' + esc(d.address) : '—';
    return `<tr><th>${d.number}</th><td>${device}</td>${n ? `<td>${n.ageMs} ms</td><td>${n.intervalMs} ms</td><td>${n.jitterMs} ms</td><td>${n.maxGapMs} ms</td><td>${n.latePackets}</td><td>${n.sequenceAvailable ? n.sequenceSkips : 'Non disponible'}</td><td>${n.beatCount ? `${n.beatMaxGapMs} ms` : '—'}</td><td>${n.lateBeats}</td><td>${n.beatPhaseSkipsEstimate}</td>` : '<td colspan="9">Aucun état reçu</td>'}</tr>`;
  }).join('');
  $('network-log-path').textContent = s.logError ? `Erreur de log : ${s.logError}` : s.logDirectory ? `Logs locaux : ${s.logDirectory}` : 'Consulte les logs depuis l’application sur le PC serveur.';
  if (s.captureDroppedPackets != null) $('network-log-path').textContent += ` · Capture : ${s.captureDroppedPackets} paquets non enregistrés depuis le démarrage du moteur.`;
  const online = s.decks.filter(d => d.online);
  const cdjs = online.filter(d => d.model?.startsWith('CDJ-'));
  const az = online.some(d => d.model === 'XDJ-AZ');
  const count = cdjs.length + Number(az);
  const name = count > 1 ? `${count} ${az ? 'lecteurs' : 'CDJ'}` : online[0]?.model || 'Lecteur';
  $('led').classList.toggle('online', s.connected);
  $('connection').textContent = count > 1 ? `${name} détectés` : s.connected ? name + ' connecté' : online.length ? name + ' détecté' : 'Recherche de lecteurs';
  $('device').textContent = s.target ? s.target : 'Détection automatique';
  const hideNotice = s.connected && !conflicts.length && !s.lightingError;
  const noticeChanged = $('notice').hidden !== hideNotice;
  $('notice').hidden = hideNotice;
  $('notice').textContent = conflicts.length
    ? `Numéro de lecteur en double (${conflicts.join(', ')}). Attribue un Player No. différent à chaque platine. DJ Link ignore les decks en conflit.`
    : s.lightingError ? `Accès réseau du XDJ-AZ : ${s.lightingError}. Sur Mac, vérifie Confidentialité et sécurité → Réseau local → DJLink.`
    : s.linkMessage.includes('impossible') ? s.linkMessage : online.length
    ? 'En attente des états de lecture. Les BPM de beat peuvent déjà apparaître.'
    : 'Relie les CDJ-3000, CDJ-3000X ou XDJ-AZ et cet ordinateur au même réseau Ethernet. Libère les ports UDP 50000–50002.';
  if (noticeChanged) sizeDecks();
  $('packet-count').textContent = `${s.received.toLocaleString('fr-FR')} paquets reçus`;
  $('network').textContent = s.target ? `PRO DJ LINK · ${s.target} · ${s.linkMessage}` : s.linkMessage;
}
function syncDecks(decks) {
  const detected = !simulation && decks.some(d => d.model || d.conflict);
  let changed = false;
  for (const button of document.querySelectorAll('[data-deck]')) {
    const n = Number(button.dataset.deck), d = decks[n-1];
    const available = !!d && (!detected || !!d.model || d.conflict);
    if (button.hidden === !available) continue;
    button.hidden = !available;
    $(`title-${n}`).closest('.deck').hidden = !available || button.getAttribute('aria-pressed') !== 'true';
    changed = true;
  }
  if (changed) { updateLayout(); sizeDecks(); }
}
const sequences = globalThis.createSequences?.();
function render(s, requestedAt) {
  sequences?.update(s, requestedAt);
  const changedSource = waveCache.setGeneration(s.sourceGeneration);
  const previous = changedSource ? null : state;
  syncDecks(s.decks);
  for (const n of motions.keys()) {
    if (changedSource || previous?.decks[n-1]?.sourceGeneration !== s.decks[n-1]?.sourceGeneration) {
      motions.set(n, new DeckMotion());
      waveCache.clearDeck(n);
    }
  }
  const receivedAt = performance.now(); transportOnline = true;
  for (const d of s.decks) {
    const last = previous?.decks.find(p => p.number === d.number);
    if (!d.statusAvailable && last && last.sourceGeneration === d.sourceGeneration) for (const key of ['trackId','trackType','source','sourcePlayer','title','artist','duration','key','pitch','cues','loopStart','loopEnd','loopBeats','loopInferred','looping']) d[key] = last[key];
    if (directLoops && d.loopInferred) {
      d.position = d.unwrappedPosition ?? d.position;
      d.loopStart = d.loopEnd = d.loopBeats = null;
      d.loopInferred = false; d.loopSource = 'status';
    }
    motions.get(d.number).sample(d, receivedAt);
  }
  state = s;
  if (!simulation) renderNetwork(s);
  for (const d of s.decks) {
    const n = d.number;
    $(`title-${n}`).closest('.deck').classList.toggle('unloaded', !d.trackId || (d.ended && !d.title));
    $(`title-${n}`).closest('.deck').classList.toggle('looping', d.statusAvailable && (d.looping === true || d.emergencyLoop === true));
    $(`title-${n}`).closest('.deck').classList.toggle('stale', !d.statusAvailable);
    const title = d.conflict ? 'Numéro en double' : d.title || (d.ended ? 'Deck à l’arrêt' : d.trackId ? `Morceau #${d.trackId}` : d.online ? 'Deck vide' : 'En attente du deck');
    $(`title-${n}`).textContent = title;
    $(`title-${n}`).title = title;
    $(`title-${n}`).classList.toggle('empty', !d.title);
    const artist = d.artist || (d.title ? 'Artiste non renseigné' : d.trackId ? 'Métadonnées indisponibles pour ce morceau' : d.online ? 'Aucun morceau chargé' : 'Aucun morceau reçu');
    $(`artist-${n}`).textContent = artist;
    $(`artist-${n}`).title = artist;
    $(`bpm-${n}`).textContent = bpm(d.bpm);
    $(`badge-${n}`).textContent = d.master ? 'Master' : d.statusAvailable ? d.model || 'Connecté' : d.online ? 'Signal en attente' : 'Signal perdu';
    $(`badge-${n}`).title = [d.model, d.address].filter(Boolean).join(' · ');
    $(`badge-${n}`).classList.toggle('is-master', d.master);
    $(`play-${n}`).textContent = d.playing === true ? d.reverse ? '◀ Reverse' : '▶ Lecture' : d.playing === false ? d.ended ? 'Fin' : 'Pause' : 'État inconnu';
    $(`play-${n}`).classList.toggle('playing', d.playing === true);
    $(`sync-${n}`).textContent = [d.synced && 'Sync', d.trackType === 'STREAMING' && 'Streaming'].filter(Boolean).join(' · ');
    $(`air-${n}`).textContent = !d.statusAvailable || d.onAir == null ? 'AIR —' : d.onAir ? 'ON AIR' : 'OFF AIR';
    $(`air-${n}`).classList.toggle('active', d.statusAvailable && d.onAir === true);
    $(`pitch-${n}`).textContent = d.pitch == null ? 'Pitch —' : `Pitch ${d.pitch >= 0 ? '+' : ''}${d.pitch.toFixed(2)} %`;
    $(`key-${n}`).textContent = d.key ? `Tonalité ${d.key}` : 'Tonalité —';
    const bounds = loopBounds(d);
    updateText($(`bounds-${n}`), bounds);
    $(`loop-${n}`).title = bounds;
    updateText($(`loop-${n}`), loopLabel(d));
    $(`loop-${n}`).classList.toggle('active', d.statusAvailable && (d.looping === true || d.emergencyLoop === true));
    if (simulation) {
      const toggle = $(`sim-loop-${n}`);
      toggle.hidden = !(player.session instanceof DjSimulation);
      toggle.setAttribute('aria-pressed', String(!!d.looping));
      updateText(toggle, d.looping ? '↻ Sortir' : '↻ Loop');
    }
    const cueMarkup = (d.cues || []).filter(c => c.hotCue > 0).map(c => {
      const letter = String.fromCharCode(64 + c.hotCue);
      const label = esc(c.label || (c.loopEnd != null ? 'Boucle mémorisée' : 'Hot Cue'));
      const time = formatTime(c.time);
      const content = `<b>${esc(letter)}</b><span>${time}${c.loopEnd != null ? ' ↺' : ''}</span>`;
      if (simulation && player.session instanceof DjSimulation)
        return `<button class="cue" type="button" data-player="${n}" data-hot-cue="${c.hotCue}"
          title="${label} · ${time} · Simulation" aria-label="Deck ${n}, Hot Cue ${letter}, ${label}, ${time}, simulation">${content}</button>`;
      return `<span class="cue" title="${label} · ${time} · Lecture seule">${content}</span>`;
    }).join('');
    const cueList = $(`cues-${n}`);
    if (cueList.lastMarkup !== cueMarkup) { cueList.innerHTML = cueMarkup; cueList.lastMarkup = cueMarkup; }
    if (simulation) {
      const wave = player.waveFor(n);
      if (wave) waves.set(n, wave);
    } else loadWave(d);
    markBeat(`beats-${n}`, d.beat, d.playing !== false && d.beatAt != null);
  }
  if (simulation) {
    globalThis.Regie?.update(s);
    $('sim-loop-settings').hidden = !(player.session instanceof DjSimulation);
    updateText($('cue-guide'), player.session instanceof DjSimulation
      ? 'Hot Cues simulés · A – D' : 'Relecture de capture');
    $('connection').textContent = 'Simulation locale';
    $('live-output').textContent = 'Sans envoi';
    $('notice').hidden = true;
    $('packet-count').textContent = 'Simulation isolée';
    $('network').textContent = 'Les sorties du moteur en direct restent inchangées.';
    return;
  }
  const source = s.decks.find(d => d.number === s.selectedDeck);
  const choice = s.lightReference;
  const explicit = !!choice?.id;
  const reference = explicit && s.sources?.find(x => x.id === choice.id && x.sessionId === choice.sessionId);
  $('deck-select').disabled = explicit || s.captureRemaining == null;
  $('deck-override').hidden = !explicit;
  updateText($('deck-select-label'), explicit ? 'Réglage deck en attente' : 'Source du tempo');
  if (explicit || previous?.lightReference?.id) $('deck-select').value = s.settings.deck;
  $('apply').disabled = s.captureRemaining == null || applying;
  $('master-bpm').textContent = bpm(s.outputBpm);
  $('master-label').textContent = explicit
    ? `${reference?.label || choice.id}${reference?.origin === 'bridge' ? ' · Pi' : ''} · référence ${choice.locked ? 'verrouillée' : 'manuelle'}${choice.active ? '' : ' · sortie en attente'}`
    : !source ? (s.settings.deck ? `Deck ${s.settings.deck} · sortie en attente` : 'En attente du tempo master') : `Deck ${source.number}${s.settings.deck === 0 ? ' · master automatique' : ' · source manuelle'}${s.outputBpm == null ? ' · sortie en attente' : ''}`;
  markBeat('master-beats', source?.beat, s.outputBpm != null && source?.beatAt != null);
  const enabled = s.midiActive || s.settings.osc;
  $('output-indicator').textContent = s.outputError ? 'Erreur de sortie' : enabled ? s.outputBpm != null ? 'Sorties actives' : 'En attente' : 'Sorties coupées';
  $('output-indicator').classList.toggle('active', !s.outputError && enabled && s.outputBpm != null);
  $('live-output').textContent = $('output-indicator').textContent;
  $('live-output').classList.toggle('output-error', !!s.outputError);
  $('output-indicator').classList.toggle('output-error', !!s.outputError);
  $('routing-open').classList.toggle('output-active', !s.outputError && enabled && s.outputBpm != null);
  $('output-detail').textContent = s.outputError || (enabled ? `${s.sentClock.toLocaleString('fr-FR')} ticks MIDI · ${s.sentBeat.toLocaleString('fr-FR')} taps · ${s.sentOsc.toLocaleString('fr-FR')} messages OSC` : 'Les sorties s’arrêtent si la source est en pause ou perdue.');
  // Invalidate any previous track in the wave cache before the comparison view draws.
  renderInputs(s, requestedAt);
  if (!initialized) {
    $('deck-select').value = s.settings.deck; selectMidi(s.settings.midi, s.settings.midiPort);
    $('midi-mode').value = s.settings.midiMode; $('midi-channel').value = s.settings.channel;
    $('midi-note').value = s.settings.note; $('osc-enabled').checked = s.settings.osc;
    $('osc-host').value = s.settings.oscHost; $('osc-port').value = s.settings.oscPort;
    initialized = true; hint();
  }
}
// A GET started before a confirmed change must not restore the previous reference.
let referenceVersion = 0, applying = false;
function renderReference(snapshot, requestedAt) {
  referenceVersion++;
  render(snapshot, requestedAt);
}
async function poll() {
  const version = referenceVersion;
  const requestedAt = performance.now();
  try {
    const response = await fetch('/api/state', {signal: AbortSignal.timeout(2000)});
    if (!response.ok) throw new Error('Serveur indisponible');
    const snapshot = await response.json();
    if (version === referenceVersion) render(snapshot, requestedAt);
  } catch {
    if (version !== referenceVersion) return;
    transportOnline = false;
    sequences?.update(null);
    renderInputs(null);
    $('apply').disabled = $('deck-select').disabled = true;
    $('deck-override').hidden = true;
    updateText($('deck-select-label'), 'Source du tempo');
    $('capture-panel').hidden = true; $('loop-rows').innerHTML = '';
    $('led').classList.remove('online'); $('connection').textContent = 'Connexion perdue';
    $('notice').hidden = false; $('notice').textContent = 'Le serveur DJ Link ne répond plus. Relance l’application DJ Link.';
    $('network-open').textContent = 'Réseau · connexion perdue'; $('network-open').classList.add('network-warning');
    $('network-summary').textContent = 'Diagnostic indisponible : connexion au serveur perdue.';
    $('network-rows').innerHTML = ''; $('network-log-path').textContent = 'Diagnostic indisponible.';
    $('network').textContent = 'PRO DJ LINK · connexion au serveur perdue';
    $('master-bpm').textContent = '—'; $('output-indicator').textContent = 'Connexion perdue'; $('live-output').textContent = 'Connexion perdue';
    $('master-label').textContent = 'État de la source indisponible'; $('output-detail').textContent = 'État des sorties indisponible : connexion au serveur perdue.';
    $('output-indicator').classList.remove('active', 'output-error');
    $('live-output').classList.remove('output-error');
    $('routing-open').classList.remove('output-active');
    for (const n of motions.keys()) {
      motions.get(n).sample({statusAvailable:false}, performance.now());
      $(`title-${n}`).closest('.deck').classList.add('stale'); $(`title-${n}`).closest('.deck').classList.remove('looping');
      $(`bpm-${n}`).textContent = '—'; $(`badge-${n}`).textContent = 'Connexion perdue'; $(`badge-${n}`).classList.remove('is-master'); $(`play-${n}`).textContent = 'État inconnu'; $(`play-${n}`).classList.remove('playing'); $(`air-${n}`).textContent = 'AIR —'; $(`air-${n}`).classList.remove('active');
      $(`bounds-${n}`).textContent = ''; $(`loop-${n}`).title = '';
      $(`sync-${n}`).textContent = ''; $(`loop-${n}`).textContent = 'Boucle —'; $(`loop-${n}`).classList.remove('active');
      markBeat(`beats-${n}`, 0, false);
    }
    markBeat('master-beats', 0, false);
  } finally { setTimeout(poll, 60); }
}
$('output-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (simulation || !transportOnline || state?.captureRemaining == null || applying) return;
  const midi = $('midi-port');
  if (!initialized || !midi.value || midi.selectedOptions[0]?.dataset.unavailable) {
    message(missingPort, true); return;
  }
  applying = $('apply').disabled = true;
  try {
    const response = await fetch('/api/settings', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({
      deck:state.lightReference?.id ? state.settings.deck : Number($('deck-select').value),
      midi:Number(midi.value), midiPort:midi.selectedOptions[0]?.dataset.port || null, midiMode:$('midi-mode').value,
      channel:Number($('midi-channel').value), note:Number($('midi-note').value), osc:$('osc-enabled').checked,
      oscHost:$('osc-host').value.trim(), oscPort:Number($('osc-port').value)
    }), signal:AbortSignal.timeout(5000)});
    const data = await response.json(); if (!response.ok) throw new Error(data.error);
    message('Sorties appliquées.');
  } catch (e) { message(e.message, true); }
  finally { applying = false; $('apply').disabled = !transportOnline || state?.captureRemaining == null; }
});
function updateZoom(delta = 0) {
  $('wave-zoom').value = Math.max(0, Math.min(6, Number($('wave-zoom').value) + delta));
  $('zoom-value').textContent = `${zoomSeconds().toFixed(zoomSeconds() < 2 ? 2 : 1).replace(/\.0$/, '')} s`;
  localStorage.setItem('djlink.zoom', $('wave-zoom').value);
}
$('wave-zoom').value = localStorage.getItem('djlink.zoom') || '2'; updateZoom();
$('wave-zoom').addEventListener('input', () => updateZoom());
$('zoom-in').addEventListener('click', () => updateZoom(.5));
$('zoom-out').addEventListener('click', () => updateZoom(-.5));
document.querySelectorAll('.wave-container').forEach(element => element.addEventListener('wheel', event => {
  if (!event.ctrlKey) return;
  event.preventDefault(); updateZoom(event.deltaY > 0 ? -.15 : .15);
}, {passive:false}));
$('network-open').addEventListener('click', () => $('network-dialog').showModal());
$('network-dialog').addEventListener('click', event => { if (event.target === $('network-dialog')) $('network-dialog').close(); });
$('routing-open').addEventListener('click', () => $('routing-dialog').showModal());
$('routing-dialog').addEventListener('click', event => { if (event.target === $('routing-dialog')) $('routing-dialog').close(); });
document.querySelectorAll('[data-deck]').forEach(button => button.addEventListener('click', () => {
  const visible = button.getAttribute('aria-pressed') !== 'true';
  button.setAttribute('aria-pressed', String(visible));
  $(`title-${button.dataset.deck}`).closest('.deck').hidden = !visible;
  updateLayout();
}));
let mixerVisible = false, mixerDemo = false;
const mixerDemoValues = {
  1: {level: -12, eq: {HI: 65, MID: 50, LOW: 35}, color: 'Filter · 35 %', beat: 'Non assigné'},
  2: {level: -18, eq: {HI: 50, MID: 40, LOW: 60}, color: 'Filter · 50 %', beat: 'Echo · assigné ici'},
  3: {level: -9, eq: {HI: 55, MID: 65, LOW: 45}, color: 'Filter · 65 %', beat: 'Non assigné'},
  4: {level: -15, eq: {HI: 40, MID: 55, LOW: 50}, color: 'Filter · 50 %', beat: 'Non assigné'}
};
function updateMixer() {
  $('mixer-toggle').setAttribute('aria-pressed', String(mixerVisible));
  $('mixer-demo').hidden = !mixerVisible;
  $('mixer-demo').setAttribute('aria-pressed', String(mixerDemo));
  $('mixer-status').hidden = !mixerVisible;
  $('mixer-status').textContent = mixerDemo
    ? 'Démo locale · valeurs fictives, sans effet sur les sorties. Filter global · Echo sur deck 2. Master audio indisponible.'
    : 'Lecture seule · Mixer et master audio indisponibles en live. La liaison Ethernet ne fournit pas ces mesures.';
  $('decks').classList.toggle('mixer-visible', mixerVisible);
  $('decks').classList.toggle('mixer-demo', mixerDemo);
  document.querySelectorAll('.mixer-row').forEach(row => {
    const number = Number(row.dataset.mixerDeck);
    const demo = mixerDemoValues[1 + (number - 1) % 4];
    row.hidden = !mixerVisible;
    row.querySelector('.mixer-demo-label').hidden = !mixerDemo;
    row.querySelector('.mixer-value').textContent = mixerDemo ? `${demo.level} dBFS` : 'Indisponible';
    row.querySelector('.mixer-level').setAttribute('aria-label', mixerDemo ? `Deck ${number}, niveau fictif ${demo.level} dBFS` : `Deck ${number}, niveau indisponible`);
    row.querySelector('.meter i').style.width = mixerDemo ? `${(demo.level + 60) / 60 * 100}%` : '0%';
    row.querySelectorAll('.eq-control').forEach(control => {
      const band = control.dataset.band;
      const value = demo.eq[band];
      control.querySelector('b').textContent = mixerDemo ? `${value} %` : '—';
      control.querySelector('.dial').style.setProperty('--angle', `${-135 + value * 2.7}deg`);
      control.setAttribute('aria-label', mixerDemo ? `${band}, position fictive ${value} pour cent` : `${band}, position indisponible`);
    });
    const fx = row.querySelectorAll('.mixer-fx b');
    fx[0].textContent = mixerDemo ? demo.color : 'Indisponible';
    fx[1].textContent = mixerDemo ? demo.beat : 'Indisponible';
  });
  sizeDecks();
}
$('mixer-toggle').addEventListener('click', () => { mixerVisible = !mixerVisible; if (!mixerVisible) mixerDemo = false; updateMixer(); });
$('mixer-demo').addEventListener('click', () => { mixerDemo = !mixerDemo; updateMixer(); });
$('show-empty').addEventListener('change', () => $('decks').classList.toggle('show-empty', $('show-empty').checked));
$('midi-mode').addEventListener('change', hint);
$('refresh-midi').addEventListener('click', ports);
$('fullscreen').addEventListener('click', async () => {
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }
  catch { message('Le plein écran n’est pas disponible dans ce navigateur.', true); }
});
document.addEventListener('fullscreenchange', () => {
  $('fullscreen').title = document.fullscreenElement ? 'Quitter le plein écran' : 'Plein écran';
  $('fullscreen').setAttribute('aria-label', $('fullscreen').title);
});
const showTime = () => {
  const localTime = new Date().toLocaleTimeString('fr-FR');
  updateText($('time'), localTime);
  if (sequences) updateText($('seq-time'), localTime);
};
showTime(); setInterval(showTime, 1000);
wavePalette.bind();
if (!['localhost', '127.0.0.1'].includes(location.hostname)) {
  $('apply').disabled = true; message('Réglage des sorties depuis localhost:8080 sur le PC serveur.');
}
const layouts = ['grid','rows','mix'];
const savedLayout = localStorage.getItem('djlink.layout');
let layout = document.documentElement?.hasAttribute('data-mix') ? 'mix'
  : layouts.includes(savedLayout) ? savedLayout : 'grid';
function updateLayout() {
  const count = document.querySelectorAll('.deck:not([hidden])').length;
  $('all-hidden').hidden = count > 0;
  $('mix-guide').hidden = layout !== 'mix';
  $('decks').classList.toggle('mix', layout === 'mix');
  $('decks').classList.toggle('rows', layout !== 'grid');
  $('decks').classList.toggle('single', count === 1);
  $('decks').classList.toggle('many', count > 4);
  $('decks').style.setProperty('--count', Math.max(1, count));
  $('decks').style.setProperty('--grid-rows', Math.max(1, Math.ceil(count / 2)));
  for (const name of layouts) $('layout-' + name).setAttribute('aria-pressed', String(layout === name));
}
for (const name of layouts) $('layout-' + name).addEventListener('click', () => {
  layout = name; localStorage.setItem('djlink.layout', name); updateLayout(); sizeDecks();
});
updateLayout();
function sizeDecks() {
  const decks = $('decks');
  if (!decks.getBoundingClientRect) return;
  const top = decks.getBoundingClientRect().top + scrollY;
  decks.style.setProperty('--chrome', Math.ceil(top + (innerHeight <= 720 ? 10 : 38)) + 'px');
}
if (typeof ResizeObserver !== 'undefined') {
  const observer = new ResizeObserver(sizeDecks);
  for (const el of document.querySelectorAll('.topbar, #notice, #sim-controls, #hybrid, #live-inputs, .monitor-toolbar, #mix-guide, #mixer-status')) observer.observe(el);
  window.addEventListener('resize', sizeDecks);
  sizeDecks();
}
if (simulation) {
  player = new SessionPlayer();
  player.start(render); sizeDecks();
} else { ports(); poll(); }

function formatTime(ms) {
  if (ms == null || ms < 0) return '--:--';
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
function loadWave(d) { return waveCache.load(d); }
function updateText(el, value) {
  if (el.textContent !== value) el.textContent = value;
}
let lastFrame = -Infinity;
function animateWaves(now) {
  requestAnimationFrame(animateWaves);
  if (now - lastFrame < 15) return;
  lastFrame = now;
  if (player?.session.hybrid && !player.paused && !document.hidden)
    player.drawPhases(player.session.sourcesAt(player.time()));
  if (state && !document.hidden) for (const d of state.decks) {
    if ($(`title-${d.number}`).closest('.deck').hidden) continue;
    const wave = waves.get(d.number);
    const provenance = wave?.bandSource;
    updateText($(`band-source-${d.number}`), !wave || wavePalette.mode !== 'bands' ? ''
      : wave.bands?.length && wave.bands.length === wave.samples?.length
        ? (provenance === 'simulation' ? '3 bandes · démo' : '3 bandes · expérimental')
        : provenance === 'blue' ? 'Bleu · source' : provenance === 'rgb' ? 'RVB · source' : 'Original');
    let position = player?.paused ? d.position : motions.get(d.number).position(performance.now(), Number($('smoothing').value));
    const duration = d.duration ? d.duration * 1000 : wave?.duration;
    if (position != null && duration) position = Math.min(duration, Math.max(0, position));
    $(`wave-empty-${d.number}`).hidden = !!wave;
    updateText($(`wave-empty-${d.number}`), player?.session instanceof RecordedSession ? 'Wave absente de la capture' : !transportOnline ? 'Connexion perdue' : d.trackId ? 'Waveform non transmise par le matériel' : 'Waveform en attente du matériel');
    updateText($(`elapsed-${d.number}`), formatTime(position));
    updateText($(`clock-${d.number}`), position == null ? '--:--:--.---' : `${String(Math.floor(position / 3600000)).padStart(2,'0')}:${String(Math.floor(position / 60000) % 60).padStart(2,'0')}:${String(Math.floor(position / 1000) % 60).padStart(2,'0')}.${String(Math.floor(position) % 1000).padStart(3,'0')}`);
    updateText($(`clock-label-${d.number}`), position == null ? 'Position indisponible' : !transportOnline || !d.statusAvailable ? 'Signal perdu · position figée' : d.positionPrecise ? 'Position reçue' : 'Position estimée');
    updateText($(`remaining-${d.number}`), position != null && duration ? `−${formatTime(Math.max(0, duration - position))}` : '--:--');
    updateText($(`position-info-${d.number}`), position == null ? 'Position indisponible' : !transportOnline || !d.statusAvailable ? 'Signal perdu · position figée' : d.positionPrecise ? 'Position du lecteur' : 'Position estimée par la grille');
    const display = transportOnline && d.statusAvailable ? d : {...d, looping:false, emergencyLoop:false};
    drawWave($(`wave-${d.number}`), wave, display, position, true);
    drawWave($(`overview-${d.number}`), wave, display, position, false);
  }
}
requestAnimationFrame(animateWaves);
