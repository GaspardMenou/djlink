// The host owns session authorization and dialog visibility. Only this module owns the audio.
globalThis.LocalPlayer = (() => {
  function clock(n) {
    const pad = value => String(value).padStart(2, '0');
    return (n >= 3600 ? Math.floor(n / 3600) + ':' : '') + pad(Math.floor(n / 60) % 60) + ':' + pad(n % 60);
  }

  // Local overview: one column per 20 ms, peaks of three bands split at 200 Hz and 2.5 kHz.
  const WAVE = {rate:22050, low:200, high:2500, columnFrames:441, chunkColumns:1500, warmupColumns:12,
    maxSeconds:600, maxBytes:64 * 1024 * 1024};
  const BAND_COLORS = [[53,121,255], [255,153,63], [234,250,255]];
  const WAVE_DECK = {number:1, cues:[]};
  // Decoding cannot be aborted: a newer analysis waits so two decoded files never coexist.
  let lastAnalysis = Promise.resolve();

  // Renders silently, in 30 s chunks, so filtered audio never holds more than one chunk in memory.
  async function analyse(file, cancelled) {
    const encoded = await file.arrayBuffer();
    if (cancelled()) return null;
    const decoded = await new OfflineAudioContext(1, 1, WAVE.rate).decodeAudioData(encoded);
    if (cancelled()) return null;
    // Metadata can be wrong, notably for a variable bitrate MP3.
    if (decoded.duration > WAVE.maxSeconds) throw new RangeError('Decoded audio is too long');
    const size = WAVE.columnFrames, count = Math.ceil(decoded.length / size);
    const peaks = new Float32Array(count * 3);
    for (let first = 0; first < count; first += WAVE.chunkColumns) {
      const last = Math.min(count, first + WAVE.chunkColumns);
      // Filters settle on the audio just before the chunk, so chunk boundaries stay invisible.
      const from = Math.max(0, first - WAVE.warmupColumns) * size;
      const frames = Math.min(decoded.length, last * size) - from;
      const context = new OfflineAudioContext(3, frames, WAVE.rate);
      const source = context.createBufferSource(), merger = context.createChannelMerger(3);
      source.buffer = decoded;
      // Two Butterworth stages per cutoff, 24 dB per octave. Q is in dB for these filter types.
      const split = (input, type, frequency) => {
        for (let stage = 0; stage < 2; stage++) {
          const filter = context.createBiquadFilter();
          filter.type = type;
          filter.frequency.value = frequency;
          filter.Q.value = -3.0103;
          filter.channelCount = 1;
          filter.channelCountMode = 'explicit';
          input.connect(filter);
          input = filter;
        }
        return input;
      };
      split(source, 'lowpass', WAVE.low).connect(merger, 0, 0);
      split(split(source, 'highpass', WAVE.low), 'lowpass', WAVE.high).connect(merger, 0, 1);
      split(source, 'highpass', WAVE.high).connect(merger, 0, 2);
      merger.connect(context.destination);
      source.start(0, from / WAVE.rate);
      const rendered = await context.startRendering();
      if (cancelled()) return null;
      for (let band = 0; band < 3; band++) {
        const data = rendered.getChannelData(band);
        for (let i = first * size - from; i < frames; i++) {
          const at = Math.floor((from + i) / size) * 3 + band, level = Math.abs(data[i]);
          if (level > peaks[at]) peaks[at] = level;
        }
      }
    }
    // One scale for all bands keeps their balance. Below -40 dBFS, noise is not blown up.
    let loudest = .01;
    for (const level of peaks) if (level > loudest) loudest = level;
    const samples = [], bands = [];
    for (let i = 0; i < count; i++) {
      const levels = [0,1,2].map(band => peaks[i * 3 + band] / loudest);
      const total = levels[0] + levels[1] + levels[2];
      const color = [0,1,2].map(c => total
        ? Math.round(levels.reduce((sum, level, band) => sum + level * BAND_COLORS[band][c], 0) / total) : 0);
      const heights = levels.map(level => Math.round(level * 31));
      bands.push(heights);
      samples.push([Math.max(...heights), ...color]);
    }
    return {samples, bands, bandSource:'local', duration:decoded.duration * 1000};
  }

  function mount(root) {
    root.innerHTML = `
      <h3>Lecteur local</h3>
      <p id="local-status" role="status"></p>
      <div class="local-track"><strong id="local-name" dir="auto">Aucun fichier</strong><span id="local-duration"></span></div>
      <div class="local-timeline">
        <span id="local-elapsed"></span>
        <input id="local-seek" type="range" min="0" step="any" aria-label="Position dans le fichier audio">
        <span id="local-remaining"></span>
      </div>
      <div class="local-wave">
        <canvas id="local-wave" role="img" aria-label="Forme d’onde du fichier local : grave, médium, aigu" hidden></canvas>
        <div class="local-wave-actions">
          <button type="button" class="quiet" id="local-analyse">Analyser la forme d’onde</button>
          <span class="local-wave-legend" id="local-wave-legend" hidden><span class="local-wave-low">Grave</span> <span class="local-wave-mid">Médium</span> <span class="local-wave-high">Aigu</span></span>
          <small id="local-wave-status" role="status"></small>
        </div>
      </div>
      <div class="local-actions">
        <button type="button" class="quiet" id="local-open">Ouvrir un audio</button>
        <input type="file" id="local-file" accept="audio/*" hidden>
        <button type="button" class="quiet" id="local-arm">Armer</button>
        <button type="button" class="primary" id="local-play">Lire</button>
        <button type="button" class="quiet" id="local-pause">Pause</button>
        <button type="button" class="quiet" id="local-stop" title="Arrêter et désarmer">Stop</button>
      </div>
      <small class="local-note">Son sur cet ordinateur uniquement. La lecture continue à la fermeture du panneau.</small>`;

    const element = id => root.querySelector('#local-' + id);
    const status = element('status'), file = element('file'), name = element('name');
    const seek = element('seek'), elapsed = element('elapsed'), remaining = element('remaining');
    const duration = element('duration'), arm = element('arm'), play = element('play');
    const pause = element('pause'), stop = element('stop');
    const canvas = element('wave'), analyseButton = element('analyse');
    const legend = element('wave-legend'), waveStatus = element('wave-status');
    const controls = new AbortController();
    const {signal} = controls;
    let audio = null, url = null, length = 0, attempt = 0, state;
    let selection = null, wave = null, analysis = null, waveError = '';
    // The dialog can be closed while the analysis ends: draw once the canvas gets a size.
    const resize = globalThis.ResizeObserver ? new ResizeObserver(drawLocalWave) : null;
    resize?.observe(canvas);
    const active = () => state === 'starting' || state === 'playing';
    const canPlay = () => state === 'armed' || state === 'paused';

    function drawLocalWave() {
      if (wave && audio) drawWave(canvas, wave, WAVE_DECK, audio.currentTime * 1000, false);
    }

    function updateWave() {
      const refusal = !length ? ''
        : !globalThis.OfflineAudioContext ? 'Analyse indisponible dans ce navigateur.'
        : length > WAVE.maxSeconds ? 'Analyse limitée à 10 minutes.'
        : selection.size > WAVE.maxBytes ? 'Analyse limitée à 64 Mo.' : '';
      analyseButton.disabled = !length || !!refusal || !!analysis || !!wave;
      canvas.hidden = legend.hidden = !wave;
      const message = wave ? '' : analysis ? 'Analyse en cours…' : refusal || waveError;
      if (waveStatus.textContent !== message) waveStatus.textContent = message;
      waveStatus.dataset.state = wave ? 'ready' : analysis ? 'analysing' : refusal || waveError ? 'error' : 'empty';
    }

    async function startAnalysis() {
      if (analyseButton.disabled) return;
      const request = analysis = {}, source = selection;
      const cancelled = () => analysis !== request;
      waveError = '';
      updateWave();
      const task = lastAnalysis.then(() => cancelled() ? null : analyse(source, cancelled));
      lastAnalysis = task.then(() => {}, () => {});
      let result = null, error = '';
      try {
        result = await task;
      } catch (reason) {
        error = reason instanceof RangeError ? 'Fichier trop long pour l’analyse.'
          : 'Analyse impossible pour ce fichier.';
      }
      if (cancelled()) return;
      analysis = null;
      wave = result;
      waveError = error;
      updateWave();
      drawLocalWave();
    }

    function updateTime() {
      const t = length ? Math.max(0, Math.min(audio.currentTime, length)) : 0;
      const total = Math.ceil(length);
      const seconds = t === length ? total : Math.floor(t);
      elapsed.textContent = clock(seconds);
      remaining.textContent = length ? '−' + clock(total - seconds) : '−--:--';
      duration.textContent = length ? clock(total) : '--:--';
      seek.max = length || 1;
      seek.value = t;
      seek.setAttribute('aria-valuetext', length ? clock(seconds) + ' sur ' + clock(total) : 'Aucun fichier');
      updateWave();
      drawLocalWave();
    }

    function setState(next, message) {
      const wasPlaying = state === 'playing';
      state = next;
      status.dataset.state = state;
      status.textContent = message;
      arm.disabled = state !== 'ready' && state !== 'ended';
      play.disabled = !canPlay();
      pause.disabled = !active();
      seek.disabled = !length;
      stop.disabled = !length || (state === 'ready' && !audio.currentTime);
      updateTime();
      if (wasPlaying !== (state === 'playing')) {
        root.dispatchEvent(new CustomEvent('playback', {detail:{playing:state === 'playing'}}));
      }
    }

    function silence() {
      // A late rejection from a cancelled play() must not interrupt a newer request.
      attempt++;
      if (audio) {
        audio.muted = true;
        audio.pause();
      }
    }

    function release() {
      silence();
      if (audio) {
        const previous = audio;
        audio = null;
        previous.removeAttribute('src');
        previous.load();
      }
      if (url) URL.revokeObjectURL(url);
      url = null;
      length = 0;
      selection = wave = analysis = null;
      waveError = '';
    }

    function fail(message) {
      release();
      setState('error', message);
    }

    function finish() {
      silence();
      setState('ended', 'Lecture terminée · désarmé');
    }

    function loadFile() {
      const selected = file.files[0];
      file.value = '';
      if (!selected) return;
      release();
      name.textContent = selected.name;
      // Do not hand a playlist or an external URL to the browser's media loader.
      if (!selected.size || !/\.(mp3|wav|wave|aif|aiff|m4a|aac|ogg|oga|opus|flac|weba|webm|mp4)$/i.test(selected.name)
          || /mpegurl|scpls|playlist/i.test(selected.type)
          || (selected.type && !selected.type.startsWith('audio/') && selected.type !== 'application/ogg')) {
        fail('Choisis un fichier audio non vide, par exemple un MP3 ou un WAV.');
        return;
      }
      setState('loading', 'Ouverture du fichier…');
      try {
        const track = audio = new Audio();
        track.preload = 'metadata';
        track.muted = true;
        track.disableRemotePlayback = true;
        track.setAttribute('x-webkit-airplay', 'deny');
        // Use a separate element per file so queued media events cannot cross selections.
        function on(event, handler) {
          track.addEventListener(event, () => {
            if (audio === track) handler();
          });
        }
        function readDuration() {
          if (!Number.isFinite(track.duration) || track.duration <= 0) {
            fail('Durée inconnue. Choisis un autre fichier audio.');
            return;
          }
          length = track.duration;
          if (state === 'loading') setState('ready', 'Prêt à armer');
          else updateTime();
        }
        on('loadedmetadata', readDuration);
        on('durationchange', () => { if (length) readDuration(); });
        on('timeupdate', updateTime);
        on('error', () => fail('Fichier illisible ou format non pris en charge.'));
        on('play', () => { if (!active()) silence(); });
        on('playing', () => {
          if (!active()) silence();
          else if (!track.paused) setState('playing', 'Lecture en cours');
        });
        on('pause', () => {
          if (active() && track.paused && !track.ended) pausePlayback();
        });
        on('ended', () => { if (track.ended) finish(); });
        selection = selected;
        url = URL.createObjectURL(selected);
        track.src = url;
      } catch {
        fail('Impossible d’ouvrir ce fichier audio.');
      }
    }

    function moveTo(seconds) {
      try {
        audio.currentTime = seconds;
        return true;
      } catch {
        fail('Position inaccessible. Rouvre le fichier.');
        return false;
      }
    }

    function pausePlayback() {
      silence();
      setState('paused', 'En pause · armé');
    }

    element('open').addEventListener('click', () => file.click(), {signal});
    file.addEventListener('change', loadFile, {signal});
    seek.addEventListener('input', () => {
      const t = Number(seek.value);
      if (!length || !Number.isFinite(t) || !moveTo(Math.max(0, Math.min(t, length)))) return;
      if (t >= length) finish();
      else if (state === 'ended' || state === 'ready') setState('ready', 'Prêt à armer');
      else updateTime();
    }, {signal});
    analyseButton.addEventListener('click', startAnalysis, {signal});
    arm.addEventListener('click', () => {
      if (arm.disabled || ((state === 'ended' || audio.currentTime >= length) && !moveTo(0))) return;
      setState('armed', 'Armé · appuie sur Lire pour démarrer');
    }, {signal});
    play.addEventListener('click', async () => {
      if (!canPlay()) return;
      const request = ++attempt;
      setState('starting', 'Démarrage…');
      audio.muted = false;
      try {
        await audio.play();
      } catch {
        if (request !== attempt) return;
        silence();
        setState('ready', 'Lecture refusée · vérifie la sortie audio et réarme le lecteur.');
      }
    }, {signal});
    pause.addEventListener('click', () => { if (active()) pausePlayback(); }, {signal});
    stop.addEventListener('click', () => {
      if (stop.disabled) return;
      silence();
      if (moveTo(0)) setState('ready', 'Arrêté · désarmé');
    }, {signal});

    setState('empty', 'Choisis un fichier audio local.');
    return {destroy() {
      if (signal.aborted) return;
      controls.abort();
      resize?.disconnect();
      release();
      setState('empty', '');
      root.replaceChildren();
    }};
  }

  return {mount};
})();
