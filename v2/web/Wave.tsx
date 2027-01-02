import { useEffect, useRef } from 'react';
import type { Deck } from '../src/protocol.ts';

type Props = { deck: Deck; received: number; zoom: number; onSeek?: (position: number) => void };

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const noise = (n: number, seed: number) => {
  const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** A stable illustration of track energy, rather than decoded audio samples. */
function energy(ms: number, bpm: number, seed: number): [number, number, number] {
  if (ms < 0) return [0, 0, 0];
  const beat = ms / (60000 / bpm);
  const bar = Math.floor(beat / 4);
  const section = Math.floor(beat / 32);
  const sectionLevel = noise(section, seed);
  const breakLevel = sectionLevel < 0.18 ? 0.27 : sectionLevel < 0.32 ? 0.55 : 1;
  const kick = Math.exp(-((beat % 1) * 11));
  const snare = Math.exp(-(((beat + 1) % 2) * 9));
  const grain = noise(Math.floor(ms / 19), seed);
  const detail = noise(Math.floor(ms / 47), seed + 7);
  const phrase = 0.72 + 0.28 * noise(bar, seed + 3);
  return [
    clamp((0.14 + kick * 0.86 + grain * 0.22) * breakLevel * phrase, 0.02, 1),
    clamp((0.12 + snare * 0.48 + detail * 0.48) * breakLevel, 0.02, 0.92),
    clamp((0.06 + grain * 0.43 + snare * 0.18) * (breakLevel * 0.7 + 0.3), 0.02, 0.65),
  ];
}

export function Wave({ deck, received, zoom, onSeek }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const current = useRef({ deck, received, zoom, onSeek });
  current.current = { deck, received, zoom, onSeek };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const ctx = context;
    let width = 0,
      height = 0,
      frame = 0,
      lastPosition = -1,
      lastSpan = 0;
    let lastLoop: Deck['loop'] = null;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      lastPosition = -1;
      width = rect.width;
      height = rect.height;
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    const draw = (now: number) => {
      const { deck: d, received: at, zoom: spanSeconds } = current.current;
      const duration = Math.max(0, d.duration || 0);
      let position = Math.max(0, d.position || 0);
      if (d.playing && d.online) position += clamp(now - at, 0, 300);
      const loop = d.loop;
      if (
        loop &&
        loop.start != null &&
        loop.end != null &&
        loop.end > loop.start &&
        position >= loop.end &&
        d.position < loop.end
      ) {
        position = loop.start + ((position - loop.start) % (loop.end - loop.start));
      }
      if (duration) position = Math.min(position, duration);
      if (position === lastPosition && spanSeconds === lastSpan && loop === lastLoop) {
        frame = requestAnimationFrame(draw);
        return;
      }
      lastPosition = position;
      lastSpan = spanSeconds;
      lastLoop = loop;
      const span = Math.max(1, spanSeconds) * 1000;
      const start = position - span * 0.4;
      const xAt = (time: number) => ((time - start) / span) * width;
      const overviewH = 20;
      const overviewY = height - overviewH;
      const waveTop = 20,
        waveBottom = Math.max(waveTop + 1, overviewY - 5);
      const center = (waveTop + waveBottom) / 2;
      const amplitude = (waveBottom - waveTop) * 0.46;
      const bpm = d.bpm > 0 ? d.bpm : 120;
      const beatMs = 60000 / bpm;
      const seed = d.id * 19 + [...(d.title || '')].reduce((a, c) => a + c.charCodeAt(0), 0);
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = '#0b1017';
      ctx.fillRect(0, 0, width, height);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, overviewY - 3);
      ctx.clip();
      const firstBeat = Math.ceil(Math.max(0, start) / beatMs);
      for (let b = firstBeat; b * beatMs < start + span; b++) {
        const x = xAt(b * beatMs);
        ctx.strokeStyle = b % 4 === 0 ? 'rgba(190,207,230,.20)' : 'rgba(190,207,230,.07)';
        ctx.beginPath();
        ctx.moveTo(x, 15);
        ctx.lineTo(x, waveBottom);
        ctx.stroke();
        if (b % 4 === 0) {
          ctx.fillStyle = '#718196';
          ctx.font = '9px system-ui, sans-serif';
          ctx.fillText(String(Math.floor(b / 4) + 1), x + 3, 12);
        }
      }
      if (loop?.start != null && loop.end != null && loop.end > loop.start) {
        const left = xAt(loop.start),
          right = xAt(loop.end);
        ctx.save();
        ctx.beginPath();
        ctx.rect(left, 15, right - left, waveBottom - 15);
        ctx.clip();
        ctx.fillStyle = 'rgba(255,173,54,.11)';
        ctx.fillRect(left, 15, right - left, waveBottom - 15);
        ctx.strokeStyle = 'rgba(255,173,54,.18)';
        for (let x = left - height; x < right + height; x += 9) {
          ctx.beginPath();
          ctx.moveTo(x, waveBottom);
          ctx.lineTo(x + height, waveBottom - height);
          ctx.stroke();
        }
        ctx.restore();
        ctx.fillStyle = '#ffb24d';
        ctx.font = 'bold 9px system-ui';
        ctx.fillText('IN', left - 12, 25);
        ctx.fillText('OUT', right + 3, 25);
      }
      for (let x = 0; x < width; x += 2) {
        const time = start + (x / width) * span;
        if (time < 0 || (duration && time > duration)) continue;
        const [low, mid, high] = energy(time, bpm, seed);
        for (const [value, color] of [
          [low, '#3689ff'],
          [mid * 0.68, '#ff9842'],
          [high * 0.48, '#f4f8ff'],
        ] as const) {
          const h = Math.max(1, value * amplitude);
          ctx.fillStyle = color;
          ctx.fillRect(x, center - h, 1.5, h * 2);
        }
      }
      ctx.fillStyle = 'rgba(194,214,238,.18)';
      ctx.fillRect(0, center, width, 1);
      d.cues.slice(0, 4).forEach((cue, i) => {
        if (!Number.isFinite(cue) || cue < 0) return;
        const x = xAt(cue);
        if (x < -15 || x > width + 15) return;
        ctx.fillStyle = '#80dfc6';
        ctx.fillRect(x, 17, 1, waveBottom - 17);
        ctx.fillRect(x, 17, 14, 13);
        ctx.fillStyle = '#08151a';
        ctx.font = 'bold 9px system-ui';
        ctx.fillText(String.fromCharCode(65 + i), x + 4, 27);
      });
      const playX = width * 0.4;
      ctx.fillStyle = '#fff';
      ctx.fillRect(playX - 0.5, 0, 1, waveBottom);
      ctx.beginPath();
      ctx.moveTo(playX - 4, 0);
      ctx.lineTo(playX + 4, 0);
      ctx.lineTo(playX, 5);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#111c2a';
      ctx.fillRect(0, overviewY, width, overviewH);
      if (duration > 0) {
        const middle = overviewY + overviewH / 2;
        for (let x = 0; x < width; x += 2) {
          const [low, mid, high] = energy((x / width) * duration, bpm, seed);
          ctx.fillStyle = '#2764a4';
          ctx.fillRect(x, middle - low * 8, 1.5, low * 16);
          ctx.fillStyle = '#d88748';
          ctx.fillRect(x, middle - mid * 4, 1.5, mid * 8);
          ctx.fillStyle = '#d6e7f7';
          ctx.fillRect(x, middle - high * 2, 1.5, high * 4);
        }
        ctx.fillStyle = 'rgba(128,176,232,.12)';
        ctx.fillRect(0, overviewY, clamp(position / duration, 0, 1) * width, overviewH);
        ctx.fillStyle = '#fff';
        ctx.fillRect(clamp(position / duration, 0, 1) * Math.max(0, width - 1), overviewY, 1, overviewH);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-label={`Forme d’onde ${deck.title || `deck ${deck.id}`}${onSeek ? ', cliquer sur la vue d’ensemble pour se déplacer' : ''}`}
      role="img"
      onClick={(event) => {
        const { deck: d, onSeek: seek } = current.current;
        if (!seek || !(d.duration > 0)) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientY < rect.bottom - 20 || rect.width <= 0) return;
        seek(clamp((event.clientX - rect.left) / rect.width, 0, 1) * d.duration);
      }}
      style={{
        display: 'block',
        width: '100%',
        height: '100%',
        background: '#0b1017',
        cursor: onSeek ? 'pointer' : 'default',
        touchAction: 'manipulation',
      }}
    />
  );
}
