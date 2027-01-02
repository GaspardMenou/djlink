import { useEffect, useRef, useState } from 'react';
import type { Command, Frame, Snapshot } from '../src/protocol.ts';

export function useSession() {
  const socket = useRef<WebSocket | null>(null);
  const [id, identify] = useState('');
  const [snapshot, update] = useState<{ state: Snapshot; received: number }>();
  const [error, warn] = useState('');
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let retry: number,
      stopped = false,
      last = performance.now();
    function connect() {
      const ws = new WebSocket('ws://' + location.host + '/stream');
      socket.current = ws;
      last = performance.now();
      ws.onmessage = ({ data }) => {
        if (stopped || ws !== socket.current) return;
        const frame: Frame = JSON.parse(data);
        if (frame.v !== 2) return ws.close();
        if (frame.type === 'hello') identify(frame.id);
        else if (frame.type === 'error') warn(frame.message);
        else {
          last = performance.now();
          update({ state: frame, received: last });
          setReady(true);
        }
      };
      ws.onclose = () => {
        if (stopped) return;
        setReady(false);
        identify('');
        retry = window.setTimeout(connect, 900);
      };
    }
    connect();
    const watchdog = window.setInterval(() => {
      if (performance.now() - last > 1500) {
        setReady(false);
        socket.current?.close();
      }
    }, 400);
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      window.clearInterval(watchdog);
      socket.current?.close();
    };
  }, []);
  const send = (command: Command) => {
    if (!ready || socket.current?.readyState !== WebSocket.OPEN) return warn('Serveur indisponible.');
    warn('');
    socket.current.send(JSON.stringify(command));
  };
  return { snapshot, send, ready, operator: !!id && ready && snapshot?.state.operator === id, error, warn };
}
