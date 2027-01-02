import { useEffect, useRef } from 'react';
import { LogOut, Repeat2 } from 'lucide-react';
import type { Deck } from '../src/protocol.ts';

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const noise = (n: number, seed: number) => {
  const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const seedOf = (title: string) => [...title].reduce((n, c) => n + c.charCodeAt(0), 0);
const bass = '#719fc1',
  middle = '#dd996c',
  treble = '#f4f0e2',
  marker = '#97e0ce';

// Three nested envelopes in the simulator. Sampling is locked to the track, so the
// fine texture travels with a transient instead of flickering as it crosses pixels.
function energy(beat: number, seed: number): [number, number, number] {
  const i = Math.floor(beat);
  const bar = Math.floor(beat / 4);
  const phrase = noise(Math.floor(beat / 32), seed);
  const level = phrase < 0.18 ? 0.26 : phrase < 0.32 ? 0.58 : 1;
  const phase = beat - i;
  const grain = noise(Math.floor(beat * 480), seed + 9);
  const tone = noise(Math.floor(beat * 43), seed);
  const kick = Math.exp(-phase * (6 + noise(bar, seed + 7) * 5));
  const snare = Math.exp(-((beat + 1) % 2) * 10);
  const offbeat = Math.exp(-((beat + 0.5) % 1) * 13);
  const rhythm = 0.55 + 0.45 * noise(i, seed + 1);
  const body = 0.14 + 0.18 * noise(bar, seed + 3);
  const high = (0.024 + 0.084 * grain + offbeat * 0.095 + snare * 0.09) * (level * 0.65 + 0.35);
  const mid = high + (body * (0.12 + tone * 0.52) + snare * 0.21 + kick * 0.08) * level;
  const low = mid + (body * (0.19 + grain * 0.48) + (0.66 * kick + 0.16 * offbeat) * rhythm) * level;
  return [Math.min(low, 1), mid, high];
}

function spectrum(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  h: number,
  beat: number,
  seed: number
) {
  const [low, mid, high] = energy(beat, seed);
  const a = Math.max(1, Math.round(low * h));
  const b = Math.max(1, Math.round(mid * h));
  const c = Math.max(1, Math.round(high * h));
  ctx.fillStyle = bass;
  ctx.fillRect(x, y - a, 1, 2 * a);
  ctx.fillStyle = middle;
  ctx.fillRect(x, y - b, 1, 2 * b);
  ctx.fillStyle = treble;
  ctx.fillRect(x, y - c, 1, 2 * c);
}

type Seek = (position: number) => void;

export function Overview({ deck, onSeek }: { deck: Deck; onSeek?: Seek }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { title, duration, bpm, position, cues, loop } = deck;
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const observer = new ResizeObserver(() => {
      const ratio = window.devicePixelRatio || 1;
      const { width, height } = canvas.getBoundingClientRect();
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      const seed = seedOf(title);
      const center = Math.round(canvas.height / 2);
      for (let x = 0; x < canvas.width; x++) {
        const beat = (x * duration * bpm) / (60000 * canvas.width);
        spectrum(ctx, x, center, center - 2, beat, seed);
      }
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [title, duration, bpm]);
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
      <div className="played" style={{ width: percent(position) }} />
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

type Props = { deck: Deck; received: number; zoom: number; onExit?: () => void };

export function Wave(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const current = useRef(props);
  current.current = props;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    // Cache one viewport plus look-ahead. Loop boundaries never depend on the
    // animated head. A short loop gets enough local magnification for both marks.
    const texture = document.createElement('canvas');
    const ink = texture.getContext('2d')!;
    let frame = 0,
      width = 0,
      height = 0,
      ratio = 1;
    let origin = 0,
      previous = '',
      cache = '';
    function paint(now: number) {
      frame = requestAnimationFrame(paint);
      if (!ctx || !width || !height) return;
      const { deck: d, received, zoom } = current.current;
      const { loop, title, duration } = d;
      const bpm = d.bpm > 0 ? d.bpm : 120;
      const beat = 60000 / bpm;
      const bounds =
        loop?.start != null && loop.end != null && loop.end > loop.start
          ? { start: loop.start, length: loop.end - loop.start }
          : null;
      let position = d.position + (d.playing ? clamp(now - received, 0, 300) : 0);
      if (bounds && position >= bounds.start + bounds.length) {
        position = bounds.start + ((position - bounds.start) % bounds.length);
      }
      position = Math.min(position, duration);
      const head = Math.round(width / 3);
      // Leave space for Sortir at maximum zoom, even on a phone.
      const loopWidth = bounds
        ? Math.max(
            1,
            Math.round(
              clamp(
                (bounds.length / (zoom * 1000)) * width,
                Math.max(104, width / 7),
                width - head - (width <= 550 ? 110 : 132)
              )
            )
          )
        : 0;
      const span = bounds ? (bounds.length * width) / loopWidth : zoom * 1000;
      const scale = width / span;
      const start = (bounds?.start ?? position) - head / scale;
      const right = head + loopWidth;
      const xAt = (ms: number) => Math.round((ms - start) * scale);
      const play = xAt(position);
      const key = [title, duration, bpm, span].join('/');
      const state = [key, start, play, right, loop?.size, ...d.cues].join('/');
      if (state === previous) return;
      previous = state;
      // Share a single pixel measurement between the HTML controls and canvas.
      const rail = railRef.current;
      if (rail && rail.style.width !== loopWidth + 'px') rail.style.width = loopWidth + 'px';
      const center = Math.round((height + 16) / 2);
      const amplitude = Math.max(1, Math.round((height - 38) / 2));
      const firstPixel = Math.round(start * scale * ratio);
      if (cache !== key || firstPixel < origin || firstPixel + canvasWidth() > origin + texture.width) {
        cache = key;
        origin = firstPixel;
        texture.width = Math.ceil(canvasWidth() * 1.4);
        texture.height = Math.ceil(height * ratio);
        const seed = seedOf(title);
        for (let x = 0; x < texture.width; x++) {
          const time = (origin + x) / (scale * ratio);
          if (time >= 0 && time <= duration) {
            spectrum(ink, x, Math.round(center * ratio), amplitude * ratio, time / beat, seed);
          }
        }
      }

      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = '#303a41';
      ctx.fillRect(0, center, width, 1);
      const first = Math.max(0, Math.ceil(start / beat));
      const step = scale * beat < 10 ? 2 : 1;
      for (let i = first + (first % step); i * beat <= Math.min(duration, start + span); i += step) {
        const x = xAt(i * beat);
        const bar = i % 4 === 0;
        ctx.fillStyle = bar ? '#313d46' : '#20292f';
        ctx.fillRect(x, 24, 1, height - 24);
        ctx.fillStyle = bar ? '#8798a3' : '#47555e';
        ctx.fillRect(x, height - (bar ? 7 : 4), 1, bar ? 7 : 4);
      }
      ctx.save();
      ctx.resetTransform();
      ctx.drawImage(texture, origin - firstPixel, 0);
      ctx.restore();
      if (bounds) {
        // Preserve the full frequency contrast ahead of OUT.
        ctx.fillStyle = 'rgba(16, 21, 24, .33)';
        ctx.fillRect(0, 0, head, height);
      }
      d.cues.forEach((cue, i) => {
        const x = xAt(cue);
        if (x < 0 || x >= width) return;
        if (bounds && (Math.abs(x - head) < 14 || Math.abs(x - right) < 14)) return;
        ctx.fillStyle = marker;
        ctx.fillRect(x, height - 14, 2, 14);
        ctx.font = 'bold 10px system-ui';
        ctx.fillText(String.fromCharCode(65 + i), x + 4, height - 3);
      });

      const lineTop = loop ? 27 : 0;
      ctx.fillStyle = '#0c1114bb';
      ctx.fillRect(play - 1, lineTop, 3, height - lineTop);
      ctx.fillStyle = treble;
      ctx.fillRect(play, lineTop, 1, height - lineTop);
      if (bounds) {
        for (const [x, sign] of [
          [head, 1],
          [right, -1],
        ]) {
          ctx.fillStyle = '#0c1114cc';
          ctx.fillRect(x - 2, 6, 4, height - 9);
          ctx.fillStyle = marker;
          ctx.fillRect(x - 1, 6, 2, height - 9);
          ctx.fillRect(x, 6, sign * 8, 2);
          ctx.fillRect(x, height - 5, sign * 10, 2);
        }
      }
      ctx.fillStyle = treble;
      ctx.beginPath();
      ctx.moveTo(play - 4, lineTop);
      ctx.lineTo(play + 5, lineTop);
      ctx.lineTo(play + 0.5, lineTop + 6);
      ctx.fill();
    }
    function canvasWidth() {
      return Math.round(width * ratio);
    }
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      const rect = canvas.getBoundingClientRect();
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
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  const { deck, onExit } = props;
  const loop = deck.loop;
  return (
    <>
      <canvas ref={canvasRef} aria-label={'Forme d’onde ' + deck.title} role="img" />
      {loop && (
        <div className="loopRail" ref={railRef}>
          {loop.size === 'unknown' ? (
            <div className="loopTag unknown">
              <Repeat2 /> Boucle active
            </div>
          ) : (
            <>
              <span className="in">IN</span>
              <div className="loopTag">{loop.size === 0.25 ? '¼' : loop.size} temps</div>
              <span className="out">OUT</span>
            </>
          )}
          {onExit && (
            <button className="exitLoop" onClick={onExit}>
              <LogOut /> Sortir
            </button>
          )}
        </div>
      )}
    </>
  );
}
