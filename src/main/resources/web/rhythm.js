// One snapshot in, one independent comparison out. No predicted event survives a new snapshot.
const Rhythm = (() => {
  const clocks = new Set(['cdj', 'xdj-az', 'midi', 'link']);
  const tempo = value => Number.isFinite(value) && value >= 20 && value <= 400;
  const phase = value => Number.isFinite(value) && value >= 0 && value < 1;
  const label = value => typeof value === 'string' && value.trim() ? value.trim().slice(0, 100) : null;

  function inspect(source, state) {
    const player = source.kind === 'cdj' || source.kind === 'xdj-az';
    const deck = player ? state.decks?.find(d => source.id === source.kind + ':' + d.number) : null;
    const link = source.kind === 'link';
    const connected = source.origin !== 'bridge' || (state.bridge?.connected
      && source.id.startsWith('bridge:' + state.bridge.id + ':'));
    const available = connected && source.fresh && !source.portLost && !deck?.conflict
      && (!link || source.peers > 0) && Number.isFinite(source.ageMs)
      && source.ageMs >= 0 && source.ageMs < (link ? 1000 : 2000);
    const bpm = available && tempo(source.bpm) ? source.bpm : null;
    const running = bpm != null && source.transport === 'playing' && !deck?.reverse
      && !deck?.ended && !deck?.slipping && !deck?.emergencyLoop;
    // Deck phases are already advanced to the snapshot. Live clocks report a sample.
    // Avoid projecting a phase across a missing beat or an uncertain bridge delay.
    const elapsed = player || source.origin === 'simulation' ? 0 : source.ageMs;
    const sampled = bpm != null && phase(source.phase) ? source.phase + elapsed * bpm / 60000 : null;
    const phased = phase(sampled) && elapsed <= 150 && source.transport !== 'stopped'
      && !deck?.reverse && !deck?.slipping && !deck?.emergencyLoop && !deck?.ended;
    const quality = !connected ? 'Liaison perdue' : link && source.peers === 0 ? 'Aucun participant'
      : !available ? (source.ageMs == null && !source.portLost ? 'En attente' : 'Signal perdu')
      : source.transport === 'stopped' ? 'Arrêtée' : deck?.reverse ? 'Lecture inversée'
      : bpm == null ? 'Tempo inconnu' : !phased ? 'Tempo seul'
      : source.origin === 'bridge' ? 'Phase via Pi' : 'Phase reçue';
    // Optional explicit clip telemetry. It is never inferred from Link, a fader or a bar boundary.
    const pattern = running ? label(source.pattern) : null;
    const event = source.pending;
    const loop = source.patternLoop;
    const patternLoop = pattern && loop?.name === pattern && Number.isSafeInteger(loop.length)
      && Number.isSafeInteger(loop.beat) && loop.beat >= 1 && loop.beat <= loop.length ? loop : null;
    const confirmed = pattern && event?.confirmed === true && event.from === pattern ? label(event.name) : null;
    const timing = confirmed && event.beatIndex != null ? grid({source, deck}) : null;
    const scheduled = timing && Number.isSafeInteger(event.beatIndex) && event.beatIndex > timing.beatIndex;
    const pending = scheduled || event?.beatIndex == null ? confirmed : null;
    const pendingBar = scheduled && event.beatIndex % timing.meter === 0 ? event.beatIndex / timing.meter + 1 : null;
    return {source, deck, quality, bpm, phase: phased ? sampled : null, running, pattern, patternLoop, pending, pendingBar,
      selected:false, deltaBpm:null, deltaPhase:null};
  }

  function grid(row) {
    const {source, deck} = row;
    if (deck?.looping) return null;
    if (source.grid != null) {
      const {meter, beatIndex} = source.grid;
      if (Number.isSafeInteger(meter) && meter >= 1 && meter <= 32
          && Number.isSafeInteger(beatIndex) && beatIndex >= 0) return {meter, beatIndex};
      return null;
    }
    // Beat Link reports a 1..4 position in the rekordbox grid. Only count from beat 1
    // when the track counter and the reported downbeat agree on that origin.
    if (!deck?.statusAvailable || !deck.playing || deck.trackType !== 'REKORDBOX'
        || !deck.trackId || deck.beatAt == null || !Number.isSafeInteger(deck.beatNumber)
        || deck.beatNumber < 1 || deck.beat !== 1 + (deck.beatNumber - 1) % 4) return null;
    return {meter:4, beatIndex:deck.beatNumber - 1};
  }

  function predict(row, bars) {
    if (!row?.running || row.phase == null) return null;
    const period = 60000 / row.bpm;
    const projection = {beatMs:(1 - row.phase) * period, barMs:null, phraseMs:null, bar:null, beat:null, meter:null};
    const position = grid(row);
    if (!position) return projection;
    const {meter, beatIndex} = position;
    projection.meter = meter;
    projection.bar = Math.floor(beatIndex / meter) + 1;
    projection.beat = beatIndex % meter + 1;
    const until = length => (length - beatIndex % length - row.phase) * period;
    projection.barMs = until(meter);
    if ([4, 8, 16].includes(bars)) projection.phraseMs = until(meter * bars);
    return projection;
  }

  function analyze(state, bars = 8) {
    const rows = (state?.sources || []).filter(s => clocks.has(s.kind)).map(s => inspect(s, state));
    const choice = state?.lightReference;
    const matches = rows.filter(r => r.source.id === state.referenceId);
    let reference = matches.length === 1 ? matches[0] : null;
    if (choice?.id && (choice.id !== state.referenceId || choice.sessionId !== reference?.source.sessionId))
      reference = null;
    if (reference) {
      reference.selected = true;
      for (const row of rows) {
        if (row.bpm != null && reference.bpm != null) row.deltaBpm = row.bpm - reference.bpm;
        if (row.phase != null && reference.phase != null) {
          const distance = row.phase - reference.phase;
          row.deltaPhase = distance - Math.round(distance);
        }
      }
    }
    return {rows, reference, projection:choice?.active === false ? null : predict(reference, bars)};
  }
  return {analyze};
})();
if (typeof module !== 'undefined') module.exports = Rhythm;
