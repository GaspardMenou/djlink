import { useEffect, useRef, useState } from 'react';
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

export function useSession() {
  const socket = useRef<WebSocket | null>(null);
  const [id, identify] = useState('');
  const [snapshot, update] = useState<{ state: Snapshot; timing: Timing }>();
  const [error, warn] = useState('');
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let retry: number,
      stopped = false,
      last = performance.now();
    function disconnect(ws: WebSocket) {
      if (stopped || ws !== socket.current) return;
      socket.current = null;
      identify('');
      setReady(false);
      // A broken Wi-Fi link may never finish the old close handshake.
      retry = window.setTimeout(connect, 900);
    }
    function connect() {
      if (viewer && !token) return;
      let timing: Timing | undefined;
      let animation = 0,
        presented = false;
      let pending: { state: Snapshot; timing: Timing } | undefined;
      const ws = new WebSocket('ws://' + location.host + '/stream', viewer ? ['djlink.' + token] : []);
      socket.current = ws;
      last = performance.now();
      ws.onmessage = ({ data }) => {
        if (stopped || ws !== socket.current) return;
        const frame: Frame = JSON.parse(data);
        if (frame.v !== 2) return ws.close();
        if (frame.type === 'hello') identify(frame.id);
        else if (frame.type === 'error') warn(frame.message);
        else {
          const sample = observe(timing, frame, performance.now());
          if (!sample || ws.readyState !== WebSocket.OPEN) return;
          // A first burst may contain an entire queue from before the tab was visible.
          timing = presented ? sample : { ...sample, offset: sample.target };
          last = timing.at + timing.target;
          // A burst after a brief outage contains complete snapshots. Present only
          // the newest one per repaint, without queueing obsolete transport states.
          pending = { state: frame, timing };
          if (!animation)
            animation = requestAnimationFrame(() => {
              animation = 0;
              if (stopped || ws !== socket.current || ws.readyState !== WebSocket.OPEN || !pending) return;
              if (performance.now() - last >= signalTimeout) return;
              presented = true;
              update(pending);
              setReady(true);
            });
        }
      };
      ws.onclose = () => {
        cancelAnimationFrame(animation);
        disconnect(ws);
      };
    }
    connect();
    function resume() {
      if (document.hidden || stopped) return;
      if (!socket.current || socket.current.readyState === WebSocket.CLOSED) {
        window.clearTimeout(retry);
        connect();
      }
    }
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    const watchdog = window.setInterval(() => {
      const ws = socket.current;
      if (ws && performance.now() - last >= signalTimeout) {
        disconnect(ws);
        ws.close();
      }
    }, 100);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
      window.clearTimeout(retry);
      window.clearInterval(watchdog);
      socket.current?.close();
    };
  }, []);
  const send = (command: Command) => {
    if (viewer) return;
    if (!ready || socket.current?.readyState !== WebSocket.OPEN) return warn('Serveur indisponible.');
    warn('');
    socket.current.send(JSON.stringify(command));
  };
  return { snapshot, send, ready, operator: !!id && ready && snapshot?.state.operator === id, error, warn };
}
