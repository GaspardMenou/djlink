import { useEffect, useRef, useLayoutEffect } from 'react';
import { LogOut, Repeat2 } from 'lucide-react';
import { positionAt, type DisplayDeck } from './playback.ts';

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const noise = (n: number, seed: number) => {
  const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const smooth = (n: number, seed: number) => {
  const i = Math.floor(n);
  const a = noise(i, seed);
  return a + (noise(i + 1, seed) - a) * (n - i);
};
const mod = (n: number, by: number) => ((n % by) + by) % by;

export type Palette = '3band' | 'rgb' | 'contrast';
const bass = '#0a6cff',
  middle = '#ffa114',
  treble = '#ffffff',
  loopInk = '#ffd23f',
  night = '#07090d';

/** Deterministic arrangement of one track: drum pattern, bass line and stabs. */
function voiceOf(title: string) {
  let hash = 2166136261;
  for (const c of title) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  const seed = (hash >>> 0) % 9973;
  const roll = (n: number) => noise(n, seed);
  return {
    seed,
    kickDecay: 2.6 + roll(1) * 4,
    clapDecay: 5 + roll(2) * 8,
    cycles: 11 + roll(3) * 9,
    busy: roll(4) > 0.45,
    ghost: 2 + Math.floor(roll(5) * 13),
    bass: Array.from({ length: 16 }, (_, i) =>
      i % 4 === 0 || roll(20 + i) < 0.34 ? 0 : 0.5 + roll(40 + i) * 0.4
    ),
    stabs: Array.from({ length: 16 }, (_, i) => (roll(60 + i) < 0.27 ? 0.45 + roll(80 + i) * 0.55 : 0)),
  };
}
type Voice = ReturnType<typeof voiceOf>;

const sections = ['intro', 'groove', 'build', 'drop', 'groove', 'drop', 'break', 'drop'] as const;

/** Peak of each band over the slice [beat, beat + width], so no attack is ever skipped. */
function energy(beat: number, width: number, v: Voice): [number, number, number] {
  const end = beat + width;
  const since = (period: number, offset = 0) => Math.max(0, mod(end - offset, period) - width);
  const section = sections[mod(Math.floor(beat / 32), sections.length)]!;
  const progress = mod(beat, 32) / 32;
  const step = Math.floor(end * 4);
  const stepAge = Math.max(0, end - step / 4 - width);
  const count = Math.floor(beat);
  const hit = 0.86 + 0.14 * noise(count, v.seed + 1);
  const playsKick = section !== 'break' && !(section === 'build' && progress > 0.75);

  const kickAge = since(1);
  let kick = playsKick ? hit * Math.exp(-Math.max(0, kickAge - 0.045) * v.kickDecay) : 0;
  if (playsKick && mod(step, 16) === v.ghost) kick = Math.max(kick, 0.55 * Math.exp(-stepAge * 9));
  const duck = playsKick ? 1 - 0.85 * Math.exp(-kickAge * 5) : 1;
  const note = section === 'intro' ? 0 : v.bass[mod(step, 16)]! * Math.exp(-stepAge * 1.3) * duck;
  const line = section === 'break' ? note * 0.35 : note;
  // Individual cycles appear only once the zoom is close enough to resolve them.
  const merged = clamp(width * v.cycles * 2.5, 0, 1);
  const cycle = Math.abs(Math.sin(Math.PI * (kickAge * v.cycles + 2.5 * (1 - Math.exp(-kickAge * 14)))));
  const low =
    Math.max(kick, line, 0.035) *
    (merged + (1 - merged) * (0.3 + 0.7 * cycle)) *
    (0.88 + 0.12 * smooth(beat * 53, v.seed));

  const clapAge = since(2, 1);
  const clap = section === 'intro' ? 0 : Math.exp(-clapAge * v.clapDecay);
  const stab = section === 'intro' ? 0 : v.stabs[mod(step, 16)]! * Math.exp(-stepAge * 8);
  const pad =
    section === 'break'
      ? 0.25 + 0.14 * smooth(beat / 2, v.seed + 5)
      : 0.17 + 0.09 * smooth(beat * 3, v.seed + 6);
  const rollEvery = progress < 0.5 ? 1 : progress < 0.75 ? 0.5 : progress < 0.875 ? 0.25 : 0.125;
  const snares = section === 'build' ? (0.2 + 0.32 * progress) * Math.exp(-since(rollEvery) * 11) : 0;
  const mid = Math.max(clap * 0.52, stab * 0.5, snares, pad) * (0.6 + 0.4 * smooth(beat * 97, v.seed + 2));

  const off = 0.34 * Math.exp(-since(1, 0.5) * 13);
  const ticks = v.busy ? 0.17 * Math.exp(-since(0.25) * 24) : 0.12 * Math.exp(-since(0.5) * 20);
  const click = playsKick ? 0.46 * Math.exp(-kickAge * 38) : 0;
  const riser = section === 'build' ? progress * progress * 0.34 : 0;
  const high =
    Math.max(click, section === 'intro' ? off * 0.5 : off, ticks, clap * 0.3, riser, 0.025) *
    (0.55 + 0.45 * smooth(beat * 211, v.seed + 3));

  const level = section === 'drop' ? 1 : section === 'intro' ? 0.78 : 0.9;
  return [Math.min(1, low * level), Math.min(0.52, mid * level), Math.min(0.4, high * level)];
}

// Custom high-contrast three bands: vivid red lows, yellow mids, blue highs.
const contrast = ['#ff1f35', '#ffd500', '#008cff'] as const;

type Tint = readonly [number, number, number];
/** Weighted light mix, scaled to a chosen brightness. */
function blend(value: number, weights: number[], tints: Tint[]) {
  const rgb = [0, 1, 2].map((c) => tints.reduce((sum, tint, i) => sum + weights[i]! * tint[c]!, 0));
  const peak = Math.max(...rgb, 0.0001);
  return `rgb(${rgb.map((n) => Math.round((value * n) / peak)).join(',')})`;
}

/** RGB colours: an outer body for the whole mix and a core for what sits above the bass. */
function tone(low: number, mid: number, high: number) {
  const red = low ** 2.3;
  const green = (mid * 1.6) ** 2;
  // A kick click must not turn the whole kick purple: highs count once they stand out.
  const blue = (Math.max(0, high - low * 0.26) * 4.2) ** 2;
  const greenShare = green / Math.max(red + green + blue, 0.0001);
  const body = blend(
    255 - 55 * greenShare,
    [red, green, blue],
    [
      [255, 38, 24],
      [150, 200, 58],
      [24, 112, 255],
    ]
  );
  const air = (high * 3.6) ** 2;
  const core = blend(
    255,
    [red * 0.07, green, air],
    [
      [255, 70, 30],
      [255, 190, 48],
      [60, 170, 255],
    ]
  );
  return { body, core };
}

/** One column of signal, mirrored around y. */
function spectrum(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  h: number,
  [low, mid, high]: [number, number, number],
  palette: Palette
) {
  const bar = (value: number, color: string) => {
    const size = Math.max(1, Math.round(value * h));
    ctx.fillStyle = color;
    ctx.fillRect(x, y - size, 1, 2 * size);
  };
  if (palette !== 'rgb') {
    const [a, b, c] = palette === 'contrast' ? contrast : [bass, middle, treble];
    bar(low, a);
    bar(mid, b);
    bar(high, c);
    return;
  }
  const { body, core } = tone(low, mid, high);
  const height = Math.min(1, Math.max(low, mid * 1.25, high * 1.7));
  bar(height, body);
  bar(Math.min(height * 0.7, Math.max(mid * 0.7, high * 0.95)), core);
}

// Only the moving detail updates each frame. The rest of the UI renders on snapshots.
export function usePlayhead(deck: DisplayDeck | undefined, render: (ms: number) => void) {
  const tick = useRef<(now: number) => void>(() => {});
  useLayoutEffect(() => {
    tick.current = (now) => render(deck ? positionAt(deck, now) : 0);
    if (!deck?.playing) tick.current(performance.now());
  });
  const running = !!deck?.playing;
  useEffect(() => {
    if (!running) return;
    let frame = requestAnimationFrame(draw);
    function draw(now: number) {
      tick.current(now);
      frame = requestAnimationFrame(draw);
    }
    return () => cancelAnimationFrame(frame);
  }, [running]);
}

type Seek = (position: number) => void;

export function Overview({
  deck,
  onSeek,
  palette = '3band',
}: {
  deck: DisplayDeck;
  onSeek?: Seek;
  palette?: Palette;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const played = useRef<HTMLDivElement>(null);
  const { title, duration, bpm, position, cues, loop } = deck;
  usePlayhead(deck, (ms) => {
    if (played.current)
      played.current.style.transform = 'translateX(' + ((100 * ms) / Math.max(1, duration) - 100) + '%)';
  });
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const observer = new ResizeObserver(() => {
      const ratio = window.devicePixelRatio || 1;
      const { width, height } = canvas.getBoundingClientRect();
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      const voice = voiceOf(title);
      const center = Math.round(canvas.height / 2);
      const slice = (duration * (bpm > 0 ? bpm : 120)) / (60000 * Math.max(1, canvas.width));
      for (let x = 0; x < canvas.width; x++) {
        // Short probes keep breaks and drops readable at whole-track scale.
        const probe = Math.min(slice, 0.12);
        const beat = x * slice + noise(x, voice.seed) * Math.max(0, slice - probe);
        spectrum(ctx, x, center, center - 1, energy(beat, probe, voice), palette);
      }
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [title, duration, bpm, palette]);
  const percent = (ms: number) => 100 * clamp(ms / Math.max(1, duration), 0, 1) + '%';
  return (
    <>
      <canvas ref={ref} aria-hidden="true" />
      {cues.map((cue, i) => (
        <span key={i} style={{ left: percent(cue) }} />
      ))}
      {loop?.start != null && loop.end != null && (
        <b style={{ left: percent(loop.start), width: percent(loop.end - loop.start) }} />
      )}
      <div className="played" ref={played} />
      <input
        type="range"
        min={0}
        max={duration}
        step={1}
        value={Math.round(position)}
        aria-label={'Position de ' + title}
        disabled={!onSeek}
        onChange={(event) => onSeek?.(event.currentTarget.valueAsNumber)}
        onKeyDown={(event) => {
          if (onSeek && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
            event.preventDefault();
            onSeek(clamp(position + (event.key === 'ArrowLeft' ? -1000 : 1000), 0, duration));
          }
        }}
      />
    </>
  );
}

// One clock per display. All canvases read the same scale for a given animation frame.
export function createZoom(base: number) {
  let from = base,
    target = base,
    started = 0;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  function seconds(now: number) {
    const gap = (from - target) * Math.exp(-Math.max(0, now - started) / 48);
    return reduced.matches || Math.abs(gap) < target * 0.002 ? target : target + gap;
  }
  function move(next: number) {
    const now = performance.now();
    from = seconds(now);
    started = now;
    target = next;
  }
  return {
    seconds,
    reset: () => move(base),
    adjust: (delta: number) => move(clamp(target * Math.exp(clamp(delta, -300, 300) / 400), 0.1, 32)),
  };
}

type Props = {
  deck: DisplayDeck;
  zoom: ReturnType<typeof createZoom>;
  onExit?: () => void;
  palette?: Palette;
};

export function Wave(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const current = useRef(props);
  useLayoutEffect(() => {
    current.current = props;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    // Cache one viewport plus look-ahead.
    const texture = document.createElement('canvas');
    const ink = texture.getContext('2d')!;
    let frame = 0,
      rowWidth = 0,
      width = 0,
      height = 0,
      ratio = 1;
    let origin = 0,
      previous = '',
      cache = '';
    const reset = () => current.current.zoom.reset();
    const adjust = (delta: number) => current.current.zoom.adjust(delta);
    const wheel = (event: WheelEvent) => {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        !event.deltaY ||
        Math.abs(event.deltaX) > Math.abs(event.deltaY)
      )
        return;
      event.preventDefault();
      adjust(event.deltaY * (event.deltaMode === 1 ? 24 : event.deltaMode === 2 ? 300 : 1));
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === '0') reset();
      else if (event.key === '+' || event.key === '=') adjust(-100);
      else if (event.key === '-') adjust(100);
      else return;
      event.preventDefault();
    };
    // Keep vertical scrolling for one finger. Only a pinch changes the shared scale.
    let distance = 0;
    let tap: { x: number; y: number; at: number } | undefined;
    let lastTap: typeof tap;
    const touch = (event: TouchEvent) => {
      const [a, b] = event.targetTouches;
      if (event.type === 'touchstart' && event.touches.length === 1 && a) {
        tap = { x: a.clientX, y: a.clientY, at: performance.now() };
        return;
      }
      tap = lastTap = undefined;
      if (!a || !b || event.touches.length !== 2) {
        distance = 0;
        return;
      }
      if (event.cancelable) event.preventDefault();
      const next = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (distance && next) adjust(400 * Math.log(distance / next));
      distance = next;
    };
    const endTouch = (event: TouchEvent) => {
      distance = 0;
      if (event.type === 'touchend' && tap && !event.touches.length && performance.now() - tap.at < 300) {
        if (lastTap && tap.at - lastTap.at < 350 && Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) < 32) {
          reset();
          lastTap = undefined;
        } else lastTap = tap;
      } else lastTap = undefined;
      tap = undefined;
    };
    canvas.addEventListener('touchstart', touch, { passive: false });
    canvas.addEventListener('touchmove', touch, { passive: false });
    canvas.addEventListener('touchend', endTouch);
    canvas.addEventListener('touchcancel', endTouch);
    const surface = canvas.parentElement!;
    // Different-sized modules on a custom screen share one pixel scale.
    const ruler = surface.closest<HTMLElement>('.boardGrid, .lanes') ?? surface;
    surface.addEventListener('wheel', wheel, { passive: false });
    canvas.addEventListener('dblclick', reset);
    canvas.addEventListener('keydown', keydown);

    function paint(now: number) {
      frame = requestAnimationFrame(paint);
      if (!ctx || !rowWidth || !width || !height) return;
      const { deck: d, palette = '3band' } = current.current;
      const zoom = current.current.zoom.seconds(now);
      const { loop, title, duration } = d;
      const bpm = d.bpm > 0 ? d.bpm : 120;
      const beat = 60000 / bpm;
      const bounds =
        loop?.start != null && loop.end != null && loop.end > loop.start
          ? { start: loop.start, length: loop.end - loop.start }
          : null;
      const position = positionAt(d, now);
      // A fader crops the right edge, never the number of pixels per second.
      const span = zoom * 1000;
      const scale = rowWidth / span;
      const anchor = Math.round((surface === ruler ? rowWidth : width) / 3);
      const loopWidth = bounds ? Math.round(bounds.length * scale) : 0;
      // Keep short loops stationary. When a loop exceeds the viewport, follow
      // playback through its interior and keep the real edges at their true scale.
      const margin = 54; // Room for the OUT label and its gap in stage view.
      let head = anchor;
      if (bounds && head + loopWidth > width - margin) {
        const follow = anchor - Math.round((position - bounds.start) * scale);
        head = Math.max(Math.floor(width) - loopWidth - margin, Math.min(margin, follow));
      }
      const start = (bounds?.start ?? position) - head / scale;
      const right = head + loopWidth;
      const xAt = (ms: number) => Math.round((ms - start) * scale);
      const play = xAt(position);
      const key = [title, duration, bpm, span, palette].join('/');
      const state = [key, start, play, right, loop?.size, ...d.cues].join('/');
      if (state === previous) return;
      previous = state;
      const visible = zoom.toFixed(3);
      if (surface.dataset.span !== visible) surface.dataset.span = visible;
      const rail = railRef.current;
      if (rail && bounds) {
        const left = Math.max(0, head);
        const end = Math.min(width, right);
        rail.style.left = left + 'px';
        rail.style.width = end - left + 'px';
        rail.classList.toggle('short', loopWidth < 82);
        rail.classList.toggle('wide', right > width - 150);
        rail.classList.toggle('inset-in', head < margin);
        rail.classList.toggle('inset-out', right > width - margin);
        rail.classList.toggle('before', head < 0);
        rail.classList.toggle('after', right > width);
      }
      const center = Math.round(height / 2);
      const amplitude = Math.max(1, Math.floor(height / 2) - 1);
      const firstPixel = Math.round(start * scale * ratio);
      if (cache !== key || firstPixel < origin || firstPixel + canvasWidth() > origin + texture.width) {
        // Shift the existing waveform and only synthesise the incoming strip. Redrawing
        // four full Retina textures together caused periodic stalls even on loopback.
        const shift = firstPixel - origin;
        let retained = 0;
        if (cache === key && shift > 0 && shift < texture.width) {
          retained = texture.width - shift;
          ink.globalCompositeOperation = 'copy';
          ink.drawImage(texture, -shift, 0);
          ink.globalCompositeOperation = 'source-over';
        } else {
          texture.width = Math.ceil(canvasWidth() * 1.25);
          texture.height = Math.ceil(height * ratio);
        }
        cache = key;
        origin = firstPixel;
        const voice = voiceOf(title);
        const slice = 1 / (scale * ratio * beat);
        for (let x = retained; x < texture.width; x++) {
          const time = (origin + x) / (scale * ratio);
          if (time >= 0 && time <= duration) {
            spectrum(
              ink,
              x,
              Math.round(center * ratio),
              amplitude * ratio,
              energy(time / beat, slice, voice),
              palette
            );
          }
        }
      }

      ctx.fillStyle = night;
      ctx.fillRect(0, 0, width, height);
      // A flat amber band behind the signal: frequency colours stay untouched.
      if (bounds) {
        ctx.fillStyle = 'rgba(255, 184, 28, .3)';
        ctx.fillRect(head, 0, loopWidth, height);
      }
      const first = Math.max(0, Math.ceil(start / beat));
      const step = scale * beat < 10 ? 2 : 1;
      const beats: number[] = [];
      for (let i = first + (first % step); i * beat <= Math.min(duration, start + span); i += step) {
        beats.push(i);
        ctx.fillStyle = i % 4 === 0 ? '#3a4350' : '#1c222b';
        ctx.fillRect(xAt(i * beat), 0, 1, height);
      }
      ctx.save();
      ctx.resetTransform();
      ctx.drawImage(texture, origin - firstPixel, 0);
      ctx.restore();
      for (const i of beats) {
        const down = i % 4 === 0;
        ctx.fillStyle = down ? '#ffffff' : '#7d8794';
        ctx.fillRect(xAt(i * beat), 0, 1, down ? 6 : 3);
        ctx.fillRect(xAt(i * beat), height - (down ? 6 : 3), 1, down ? 6 : 3);
      }
      ctx.font = 'bold 10px system-ui';
      d.cues.forEach((cue, i) => {
        const x = xAt(cue);
        if (x < 0 || x >= width) return;
        if (bounds && (Math.abs(x - head) < 14 || Math.abs(x - right) < 14)) return;
        ctx.fillStyle = '#35f0b4';
        ctx.fillRect(x, height - 13, 13, 13);
        ctx.fillRect(x, 0, 1, height);
        ctx.fillStyle = night;
        ctx.fillText(String.fromCharCode(65 + i), x + 3, height - 3);
      });

      ctx.fillStyle = night;
      ctx.fillRect(play - 2, 0, 5, height);
      ctx.fillStyle = treble;
      ctx.fillRect(play, 0, 2, height);
      if (bounds) {
        for (const x of [head, right]) {
          ctx.fillStyle = night;
          ctx.fillRect(x - 3, 0, 6, height);
          ctx.fillStyle = loopInk;
          ctx.fillRect(x - 1, 0, 3, height);
        }
      }
    }
    function canvasWidth() {
      return Math.round(width * ratio);
    }
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      const rect = canvas.getBoundingClientRect();
      rowWidth = ruler.getBoundingClientRect().width;
      width = rect.width;
      height = rect.height;
      ratio = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = canvasWidth();
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      previous = cache = '';
      paint(performance.now());
    });
    observer.observe(canvas);
    observer.observe(ruler);
    return () => {
      cancelAnimationFrame(frame);
      canvas.removeEventListener('touchstart', touch);
      canvas.removeEventListener('touchmove', touch);
      canvas.removeEventListener('touchend', endTouch);
      canvas.removeEventListener('touchcancel', endTouch);
      surface.removeEventListener('wheel', wheel);
      canvas.removeEventListener('dblclick', reset);
      canvas.removeEventListener('keydown', keydown);
      observer.disconnect();
    };
  }, []);

  const { deck, onExit } = props;
  const plate = { background: 'rgba(7, 9, 13, .88)', padding: '3px 5px', borderRadius: 2 };
  const loop = deck.loop;
  return (
    <>
      <canvas
        ref={canvasRef}
        tabIndex={0}
        title="Zoom sur toutes les pistes · Molette ou + / − · Double-clic ou 0 pour réinitialiser"
        aria-label={'Forme d’onde ' + deck.title}
        role="img"
      />
      {loop && (
        <div className="loopRail" ref={railRef} key={loop.size}>
          {loop.size === 'unknown' ? (
            <div className="loopTag unknown" style={plate}>
              <Repeat2 /> Boucle active
            </div>
          ) : (
            <>
              <span className="in" style={plate}>
                IN
              </span>
              <div className="loopTag">
                <span style={plate}>{(loop.size === 0.25 ? '¼' : loop.size) + ' temps'}</span>
              </div>
              <span className="out" style={plate}>
                OUT
              </span>
            </>
          )}
          {onExit && (
            <button className="exitLoop" style={{ background: plate.background }} onClick={onExit}>
              <LogOut /> Sortir
            </button>
          )}
        </div>
      )}
    </>
  );
}
