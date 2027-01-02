import { useEffect, useRef, useState } from 'react';
import { Intervals } from './intervals.ts';
import { observe, signalTimeout, type Timing } from './playback.ts';
import type { Command, Frame, Snapshot } from '../src/protocol.ts';

export const viewer = location.pathname === '/view';
function invitation() {
  const token = location.hash.match(/^#join=([a-f0-9]{48})$/)?.[1];
  try {
    if (token) {
      sessionStorage.setItem('djlink.view', token);
      history.replaceState(null, '', '/view#mix');
    }
    return token ?? sessionStorage.getItem('djlink.view');
  } catch {
    return token;
  }
}
const token = viewer ? invitation() : null;

type DisplayState = { state: Snapshot; timing: Timing };
export type Reception = { messages: number | null; frames: number | null; losses: number };

export function useSession() {
  const socket = useRef<WebSocket | null>(null);
  const retryNow = useRef<() => void>(() => {});
  const [id, identify] = useState('');
  const [snapshot, update] = useState<DisplayState>();
  const [error, warn] = useState('');
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [reception, report] = useState<Reception>({ messages: null, frames: null, losses: 0 });
  useEffect(() => {
    const messages = new Intervals();
    const frames = new Intervals();
    let retry: number | undefined, animation: number | undefined;
    let pending: DisplayState | undefined;
    let away = false,
      stopped = false,
      presented = false;
    let failures = 0,
      losses = 0,
      last = 0,
      reported = -Infinity;
    const suspended = () => stopped || away || (viewer && document.hidden);
    function cancelRetry() {
      window.clearTimeout(retry);
      retry = undefined;
    }
    function disconnect(ws: WebSocket, intentional = false) {
      if (ws !== socket.current) return;
      socket.current = null;
      if (animation !== undefined) cancelAnimationFrame(animation);
      animation = undefined;
      pending = undefined;
      if (ws.readyState < WebSocket.CLOSING) ws.close();
      if (stopped) return;
      identify('');
      setReady(false);
      if (intentional || suspended()) return;
      if (viewer && presented) {
        losses++;
        report({ messages: null, frames: null, losses });
      }
      setFailed(true);
      // Do not wait for a broken link to finish its close handshake. Back off
      // repeated failures and spread retries across displays on the same LAN.
      const delay = Math.min(8000, 900 * 2 ** Math.min(failures++, 4));
      retry = window.setTimeout(connect, delay + Math.random() * delay * 0.15);
    }
    function connect() {
      cancelRetry();
      if (suspended() || socket.current || (viewer && !token)) return;
      let timing: Timing | undefined;
      presented = false;
      const ws = new WebSocket('ws://' + location.host + '/stream', viewer ? ['djlink.' + token] : []);
      socket.current = ws;
      last = performance.now();
      function present(now: number) {
        animation = undefined;
        if (suspended() || ws !== socket.current || ws.readyState !== WebSocket.OPEN) return;
        if (viewer) {
          frames.sample(now);
          if (now - reported >= 1000) {
            report({ messages: messages.peak(now), frames: frames.peak(now), losses });
            reported = now;
          }
          animation = requestAnimationFrame(present);
        }
        if (!pending || performance.now() - last >= signalTimeout) return;
        if (!presented) {
          presented = true;
          failures = 0;
          setFailed(false);
          setReady(true);
        }
        update(pending);
        pending = undefined;
      }
      ws.onmessage = ({ data }) => {
        if (suspended() || ws !== socket.current || ws.readyState !== WebSocket.OPEN) return;
        const frame: Frame = JSON.parse(data);
        if (frame.v !== 2) return ws.close();
        if (frame.type === 'hello') identify(frame.id);
        else if (frame.type === 'error') warn(frame.message);
        else {
          const sample = observe(timing, frame, performance.now());
          if (!sample) return;
          // A first burst may contain an entire queue from before the tab was visible.
          timing = presented ? sample : { ...sample, offset: sample.target };
          last = timing.at + timing.target;
          if (viewer) messages.sample(sample.received);
          // Only the latest complete state of a burst should reach the display.
          pending = { state: frame, timing };
          if (animation === undefined) animation = requestAnimationFrame(present);
        }
      };
      ws.onclose = () => disconnect(ws);
    }
    function suspend() {
      cancelRetry();
      if (socket.current) disconnect(socket.current, true);
      messages.reset();
      frames.reset();
      reported = -Infinity;
    }
    function resume() {
      if (suspended()) return;
      const ws = socket.current;
      if (ws && (ws.readyState >= WebSocket.CLOSING || performance.now() - last >= signalTimeout))
        disconnect(ws);
      if (!socket.current) connect();
    }
    function visibility() {
      // Only a spectator can give up its stream on a simple tab switch. A
      // background operator on the PC must keep its exclusive controls.
      if (viewer && document.hidden) suspend();
      else if (!document.hidden) resume();
    }
    function hide() {
      away = true;
      suspend();
    }
    function show() {
      away = false;
      resume();
    }
    retryNow.current = resume;
    connect();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', show);
    window.addEventListener('online', resume);
    const watchdog = window.setInterval(() => {
      const ws = socket.current;
      if (ws && performance.now() - last >= signalTimeout) disconnect(ws);
    }, 100);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
      window.removeEventListener('online', resume);
      window.clearInterval(watchdog);
      suspend();
    };
  }, []);
  const send = (command: Command) => {
    if (viewer) return;
    if (!ready || socket.current?.readyState !== WebSocket.OPEN) return warn('Serveur indisponible.');
    warn('');
    socket.current.send(JSON.stringify(command));
  };
  return {
    snapshot,
    send,
    ready,
    reception,
    failed,
    retry: () => retryNow.current(),
    operator: !!id && ready && snapshot?.state.operator === id,
    error,
    warn,
  };
}
