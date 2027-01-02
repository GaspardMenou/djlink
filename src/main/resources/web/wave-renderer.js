// Each visible canvas owns at most one overview bitmap and one previous-frame key.
const drawWave = (() => {
  const canvases = new WeakMap();
  // The cache follows the lifetime of the wave, not the lifetime of the page.
  const palettes = new WeakMap();

  function colorsFor(wave, deck) {
    let entry = palettes.get(wave);
    if (!entry || entry.rev !== wavePalette.revision || entry.deck !== deck) {
      entry = {rev:wavePalette.revision, deck, colors:wavePalette.colors(wave,deck)};
      palettes.set(wave,entry);
    }
    return entry.colors;
  }

  function base(ctx, width, height, ratio) {
    ctx.fillStyle = '#080c12';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(177,208,229,.10)';
    ctx.lineWidth = Math.max(1, ratio);
    ctx.beginPath();
    for (const fraction of [.25, .5, .75]) {
      const y = Math.round(height * fraction) + .5;
      ctx.moveTo(0, y); ctx.lineTo(width, y);
    }
    ctx.stroke();
  }

  // Keep the peak of each band, even if a short transient lands between two bass peaks.
  function drawBands(ctx, bands, from, to, x, height, ratio) {
    let low = 0, mid = 0, high = 0;
    for (let i = from; i < to; i++) {
      low = Math.max(low, bands[i][0]);
      mid = Math.max(mid, bands[i][1]);
      high = Math.max(high, bands[i][2]);
    }
    const total = low + mid + high;
    if (!total) return;
    // The strongest band sets the envelope. Divide its height in proportion to the three peaks.
    const unit = Math.max(low, mid, high) * height * .47 / (31 * total);
    const colors = WavePalette.presets.bands[1];
    let h = total * unit;
    if (high) {
      ctx.fillStyle = colors[2]; ctx.fillRect(x, height / 2 - h, ratio, h * 2);
      h -= high * unit;
    }
    if (mid) {
      ctx.fillStyle = colors[1]; ctx.fillRect(x, height / 2 - h, ratio, h * 2);
      h -= mid * unit;
    }
    if (low) {
      ctx.fillStyle = colors[0]; ctx.fillRect(x, height / 2 - h, ratio, h * 2);
    }
  }

  function waveform(ctx, wave, width, height, ratio, start, span, deck) {
    if (!wave?.samples?.length || !(wave.duration > 0) || !(span > 0)) return;
    const samples = wave.samples, count = samples.length;
    const bands = (wavePalette.mode === 'bands' || wave.bandSource === 'local') && wave.bands?.length === count ? wave.bands : null;
    const colors = bands ? null : colorsFor(wave, deck);
    for (let x = 0; x < width; x += Math.max(1, ratio)) {
      const time = start + x / width * span;
      const index = Math.floor(time / wave.duration * count);
      if (index < 0 || index >= count) continue;
      const end = Math.min(count, Math.max(index + 1, Math.floor((time + span / width * ratio) / wave.duration * count)));
      if (bands) {
        drawBands(ctx, bands, index, end, x, height, ratio);
        continue;
      }
      let peak = index;
      for (let i = index + 1; i < end; i++) if (samples[i][0] > samples[peak][0]) peak = i;
      const h = Math.max(1, samples[peak][0] / 31 * height * .47);
      ctx.fillStyle = colors[peak];
      ctx.fillRect(x, height / 2 - h, ratio, h * 2);
    }
  }

  return function drawWave(canvas, wave, d, position, zoom) {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const width = Math.round(canvas.clientWidth * ratio), height = Math.round(canvas.clientHeight * ratio);
    if (!width || !height) return;
    let cache = canvases.get(canvas);
    if (!cache) { cache = {}; canvases.set(canvas, cache); }
    if (cache.revision !== wavePalette.revision || cache.deck !== d.number) {
      cache.key = null; cache.overview = null;
      cache.revision = wavePalette.revision; cache.deck = d.number;
    }
    const resized = canvas.width !== width || canvas.height !== height;
    if (resized) { canvas.width = width; canvas.height = height; }
    const duration = wave?.duration || 0;
    const span = zoom ? zoomSeconds() * 1000 : duration;
    const start = zoom && position != null ? position - span / 3 : 0;
    // Values, not object identity: state snapshots are recreated on every poll.
    const cues = d.cues || [];
    const cueKey = cues.map(cue => `${cue.time}:${cue.hotCue || 0}`).join(',');
    const key = `${width}|${height}|${ratio}|${zoom}|${start}|${span}|${position}|${d.looping}|${d.emergencyLoop}|${d.loopStart}|${d.loopEnd}|${d.loopInferred}|${d.loopBeats}|${cueKey}`;
    if (!resized && cache.key === key && cache.wave === wave) return;
    cache.key = key; cache.wave = wave;
    const ctx = canvas.getContext('2d');
    if (!zoom && wave?.samples?.length && duration > 0) {
      if (!cache.overview || cache.overviewWave !== wave || cache.overviewWidth !== width || cache.overviewHeight !== height || cache.overviewRatio !== ratio) {
        const bitmap = document.createElement('canvas');
        bitmap.width = width; bitmap.height = height;
        const background = bitmap.getContext('2d');
        base(background, width, height, ratio);
        waveform(background, wave, width, height, ratio, 0, duration, d.number);
        cache.overview = bitmap; cache.overviewWave = wave;
        cache.overviewWidth = width; cache.overviewHeight = height; cache.overviewRatio = ratio;
      }
      ctx.drawImage(cache.overview, 0, 0);
    } else {
      // A canvas previously used for overview releases its one bitmap when switching modes.
      cache.overview = null; cache.overviewWave = null;
      base(ctx, width, height, ratio);
      waveform(ctx, wave, width, height, ratio, start, span, d.number);
    }
    if (!(span > 0) || !wave?.samples?.length) return;
    const xAt = time => (time - start) / span * width;
    if (!zoom && position != null) {
      ctx.fillStyle = 'rgba(8,12,18,.48)';
      ctx.fillRect(0, 0, Math.max(0, Math.min(width, xAt(position))), height);
    }
    if (d.looping && d.loopStart != null && d.loopEnd != null) {
      const left = xAt(d.loopStart), right = xAt(d.loopEnd);
      ctx.fillStyle = 'rgba(255,176,45,.24)'; ctx.fillRect(left, 0, right - left, height);
      if (zoom) {
        ctx.save();
        ctx.beginPath(); ctx.rect(left, 0, right - left, height); ctx.clip();
        ctx.strokeStyle = 'rgba(255,200,75,.40)'; ctx.lineWidth = ratio;
        ctx.beginPath();
        for (let x = Math.max(left, 0) - height; x < Math.min(width, right); x += 9 * ratio) {
          ctx.moveTo(x, height); ctx.lineTo(x + height, 0);
        }
        ctx.stroke(); ctx.restore();
      }
      ctx.strokeStyle = '#edb95b'; ctx.lineWidth = 2 * ratio;
      ctx.setLineDash(d.loopInferred ? [5 * ratio, 3 * ratio] : []);
      ctx.strokeRect(left, ratio, right - left, Math.max(0, height - 2 * ratio)); ctx.setLineDash([]);
      if (zoom && right > 0 && left < width) {
        ctx.font = `600 ${12 * ratio}px sans-serif`;
        const label = `${d.loopInferred ? '≈ ' : ''}LOOP ${d.loopBeats === .25 ? '¼' : d.loopBeats || ''}`;
        const x = Math.max(3 * ratio, left + 4 * ratio);
        ctx.fillStyle = '#edb95b'; ctx.fillRect(x, 3 * ratio, ctx.measureText(label).width + 10 * ratio, 18 * ratio);
        ctx.fillStyle = '#171711'; ctx.fillText(label, x + 5 * ratio, 16 * ratio);
      }
    }
    for (const cue of cues) {
      const x = xAt(cue.time);
      if (x < 0 || x > width) continue;
      const color = cue.hotCue ? '#8df4dc' : '#d7c3ff';
      ctx.fillStyle = color; ctx.fillRect(x, 0, Math.max(1, ratio), height);
      if (zoom && cue.hotCue) {
        const label = String.fromCharCode(64 + cue.hotCue);
        ctx.font = `700 ${11 * ratio}px sans-serif`;
        const labelWidth = ctx.measureText(label).width + 8 * ratio;
        const labelX = Math.min(Math.max(0, x + 2 * ratio), Math.max(0, width - labelWidth));
        const top = d.looping && d.loopStart != null ? height - 18 * ratio : 2 * ratio;
        ctx.fillStyle = '#09141a'; ctx.fillRect(labelX, top, labelWidth, 16 * ratio);
        ctx.fillStyle = color; ctx.fillText(label, labelX + 4 * ratio, top + 12 * ratio);
      }
    }
    if (position != null) {
      const x = xAt(position);
      if (x >= 0 && x <= width) {
        ctx.fillStyle = zoom ? '#ff5269' : '#fff'; ctx.fillRect(x - ratio, 0, 2 * ratio, height);
        ctx.beginPath(); ctx.moveTo(x - 5 * ratio, 0); ctx.lineTo(x + 5 * ratio, 0);
        ctx.lineTo(x, 7 * ratio); ctx.closePath(); ctx.fill();
      }
    }
  };
})();
