// The host owns session authorization and dialog visibility. Only this module owns the audio.
globalThis.LocalPlayer = (() => {
  function clock(n) {
    const pad = value => String(value).padStart(2, '0');
    return (n >= 3600 ? Math.floor(n / 3600) + ':' : '') + pad(Math.floor(n / 60) % 60) + ':' + pad(n % 60);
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
    const controls = new AbortController();
    const {signal} = controls;
    let audio = null, url = null, length = 0, attempt = 0, state;
    const active = () => state === 'starting' || state === 'playing';
    const canPlay = () => state === 'armed' || state === 'paused';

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
      release();
      setState('empty', '');
      root.replaceChildren();
    }};
  }

  return {mount};
})();
