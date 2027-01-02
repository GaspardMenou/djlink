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
  const phase = beat % 1;
  const kick = Math.exp(-phase * 8);
  const snare = Math.exp(-(((beat + 1) % 2) * 13));
  const grain = 0.6 * noise(Math.floor(ms / 6), seed) + 0.4 * noise(Math.floor(ms * 2), seed + 1);
  const transient = Math.exp(-((beat * 2) % 1) * 11);
  const phrase = (0.66 + 0.34 * noise(bar, seed + 3)) * (0.66 + 0.34 * noise(Math.floor(beat), seed + 11));
  const bass = (kick * 0.97 + 0.08 + grain * 0.14) * phrase * breakLevel;
  const mids =
    (0.04 + 0.33 * snare + 0.21 * noise(Math.floor(ms / 47), seed + 7) + 0.13 * grain) * breakLevel;
  const high = (0.03 + grain * 0.14 + transient * 0.24) * (breakLevel * 0.7 + 0.3);
  return [clamp(bass + mids * 0.67 + high * 0.5, 0, 1), clamp(mids + high * 0.6, 0, 0.8), high];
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
      // Keep boundaries stationary even when a full turn fits between two frames.
      const bounds =
        loop?.start != null && loop.end != null && loop.end > loop.start
          ? { start: loop.start, end: loop.end, length: loop.end - loop.start }
          : null;
      const windowMs = Math.max(1, spanSeconds) * 1000;
      const span = bounds ? clamp(windowMs, bounds.length * 1.5, bounds.length * 10) : windowMs;
      const start = bounds ? (bounds.start + bounds.end - span) * 0.5 : position - span * 0.4;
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
      ctx.fillStyle = '#0b0c14';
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
      const left = bounds ? xAt(bounds.start) : -1;
      const right = bounds ? xAt(bounds.end) : -1;
      const yellow = '#ffdb35';
      if (bounds) {
        const light = ctx.createLinearGradient(0, 0, 0, waveBottom);
        light.addColorStop(0, 'rgba(255,215,25,.38)');
        light.addColorStop(0.5, 'rgba(255,200,0,.14)');
        light.addColorStop(1, 'rgba(255,215,25,.33)');
        ctx.fillStyle = light;
        ctx.fillRect(left, 0, right - left, waveBottom);
      }
      for (let x = 0; x < width; x += 1) {
        const time = start + (x / width) * span;
        if (time < 0 || (duration && time > duration)) continue;
        const [low, mid, high] = energy(time, bpm, seed);
        const lit = x >= left && x < right;
        const h = Math.max(1, low * amplitude);
        const m = Math.max(1, mid * amplitude * 0.85);
        const t = Math.max(1, high * amplitude * 0.6);
        ctx.fillStyle = lit ? '#ffd231' : '#377cfa';
        ctx.fillRect(x, center - h, 1, h * 2);
        ctx.fillStyle = lit ? '#ffe87e' : '#ff964a';
        ctx.fillRect(x, center - m, 1, m * 2);
        ctx.fillStyle = '#f6f7ff';
        ctx.fillRect(x, center - t, 1, t * 2);
      }
      if (bounds) {
        ctx.fillStyle = 'rgba(6,7,14,.32)';
        ctx.fillRect(0, 0, left, waveBottom);
        ctx.fillRect(right, 0, width - right, waveBottom);
        ctx.fillStyle = yellow;
        ctx.fillRect(left, waveBottom - 2, right - left, 2);
        ctx.fillRect(left, 0, right - left, 2);
        for (const [x, sign] of [
          [left, 1],
          [right, -1],
        ]) {
          ctx.fillRect(x - 1, 0, 2, waveBottom);
          for (const [y, dir] of [
            [0, 1],
            [waveBottom, -1],
          ]) {
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x - sign * 13, y);
            ctx.lineTo(x, y + dir * 13);
            ctx.fill();
          }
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
      const playX = xAt(position);
      ctx.fillStyle = '#0b0c1499';
      ctx.fillRect(playX - 1.5, 0, 3, waveBottom);
      ctx.fillStyle = '#fff';
      ctx.fillRect(playX - 0.5, 0, 1, waveBottom);
      ctx.beginPath();
      ctx.moveTo(playX - 4, 0);
      ctx.lineTo(playX + 4, 0);
      ctx.lineTo(playX, 5);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#171925';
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
        for (const cue of d.cues) {
          ctx.fillStyle = '#57ebcb';
          ctx.fillRect((cue / duration) * width, overviewY, 2, 5);
        }
        ctx.fillStyle = 'rgba(128,176,232,.12)';
        ctx.fillRect(0, overviewY, clamp(position / duration, 0, 1) * width, overviewH);
        if (bounds) {
          ctx.fillStyle = yellow;
          ctx.fillRect(
            (bounds.start / duration) * width,
            overviewY,
            Math.max(3, (bounds.length / duration) * width),
            overviewH
          );
        }
        ctx.fillStyle = '#fff';
        ctx.fillRect(clamp(position / duration, 0, 1) * Math.max(0, width - 1), overviewY, 1, overviewH);
      }
      frame = requestAnimationFrame(draw);
    };
    const observer = new ResizeObserver(() => {
      // Setting canvas dimensions clears it, repaint in the same frame.
      cancelAnimationFrame(frame);
      resize();
      draw(performance.now());
    });
    observer.observe(canvas);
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
