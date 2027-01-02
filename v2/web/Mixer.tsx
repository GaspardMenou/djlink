import { useEffect, useState } from 'react';
import type { Command, Deck } from '../src/protocol.ts';

// DJM-A9 / V10 MIDI CCs for channel faders. Channels 5 and 6 are V10 only.
// This is an optional monitor on this screen. No MIDI data goes to the server.
const controllers = [0x11, 0x12, 0x13, 0x14, 0x6d, 0x6e];
type Values = Record<number, number | undefined>;

export function useMixer() {
  const [access, setAccess] = useState<MIDIAccess>();
  const [ports, setPorts] = useState<MIDIInput[]>([]);
  const [source, setSource] = useState('');
  const [values, setValues] = useState<Values>({});
  const [routing, setRouting] = useState<Values>({});
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const input = ports.find((port) => port.id === source);
  const select = (id: string) => {
    setValues({});
    setRouting({});
    setFailed(false);
    setSource(id);
  };
  async function enable() {
    if (!navigator.requestMIDIAccess) return setMessage('Web MIDI indisponible. Essaie Chrome ou Edge.');
    try {
      const midi = await navigator.requestMIDIAccess({ sysex: false });
      setMessage('');
      setAccess(midi);
    } catch {
      setMessage('Accès MIDI refusé ou indisponible.');
    }
  }
  useEffect(() => {
    if (!access) return;
    function refresh() {
      setPorts(Array.from(access!.inputs.values()).filter((p) => p.state === 'connected'));
    }
    refresh();
    access.addEventListener('statechange', refresh);
    return () => access.removeEventListener('statechange', refresh);
  }, [access]);
  useEffect(() => {
    setValues({});
    setFailed(false);
    if (!input) return;
    let active = true;
    function receive(event: MIDIMessageEvent) {
      const data = event.data;
      if (
        !active ||
        input?.state !== 'connected' ||
        data?.length !== 3 ||
        (data[0] & 0xf0) !== 0xb0 ||
        data[2] > 127
      )
        return;
      const index = controllers.indexOf(data[1]);
      if (index < 0) return;
      setValues((prev) => ({ ...prev, [index + 1]: data[2] }));
    }
    input
      .open()
      .then(() => {
        if (active) input.addEventListener('midimessage', receive);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      input.removeEventListener('midimessage', receive);
      void input.close().catch(() => {});
    };
  }, [input]);
  const connected = input?.state === 'connected' && !failed;
  function display(d: Deck): Deck {
    if (!source) return d;
    const channel = routing[d.id];
    return { ...d, onAir: null, fader: connected && channel && d.online ? (values[channel] ?? null) : null };
  }
  return { access, ports, source, enable, select, routing, setRouting, display, connected, message };
}

export function Mixer({
  mixer,
  decks,
  send,
  operator,
}: {
  mixer: ReturnType<typeof useMixer>;
  decks: Deck[];
  send: (c: Command) => void;
  operator: boolean;
}) {
  const { access, ports, source, enable, select, routing, setRouting, display, connected, message } = mixer;
  return (
    <section className="mixer">
      <h2>Voies de la table</h2>
      <p>
        {source
          ? 'Entrée MIDI locale sur cet écran. Associe chaque platine à une voie puis déplace son fader. Sans retour LINK, la diffusion reste inconnue. Sur la DJM-A9, la position de CH2 reste à confirmer.'
          : 'Simulation partagée. Le fader indique une position de 0 à 127. La diffusion se règle séparément pour reproduire une transition.'}
      </p>
      <div className="actions">
        {!access ? (
          <button onClick={enable}>Choisir une entrée MIDI locale</button>
        ) : (
          <label>
            Source des faders{' '}
            <select value={source} onChange={(e) => select(e.target.value)}>
              <option value="">Simulation</option>
              {source && !connected && !ports.some((p) => p.id === source) && (
                <option value={source}>Entrée déconnectée</option>
              )}
              {ports.map((port) => (
                <option key={port.id} value={port.id}>
                  {port.name || port.id}
                </option>
              ))}
            </select>
          </label>
        )}
        <span role="status">
          {message ||
            (source && !connected
              ? 'Entrée indisponible'
              : access && !ports.length
                ? 'Aucune entrée détectée'
                : 'DJM-A9 / DJM-V10 · Lecture seule en USB')}
        </span>
      </div>
      {decks.map((deck) => {
        const d = display(deck);
        const disabled = !operator || !d.online;
        return (
          <div key={d.id} className="mixChannel">
            <strong>
              0{d.id} · {d.title}
            </strong>
            {source ? (
              <select
                aria-label={'Voie MIDI ' + d.id}
                value={routing[d.id] ?? 0}
                onChange={(e) => setRouting({ ...routing, [d.id]: Number(e.target.value) })}
              >
                <option value={0}>Non affectée</option>
                {controllers.map((cc, i) => (
                  <option
                    key={cc}
                    value={i + 1}
                    disabled={routing[d.id] !== i + 1 && Object.values(routing).includes(i + 1)}
                  >
                    CH {i + 1}
                    {i >= 4 ? ' · V10' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <select
                aria-label={'Antenne ' + d.id}
                disabled={disabled}
                value={String(d.onAir)}
                onChange={(e) =>
                  send({
                    type: 'onAir',
                    deck: d.id,
                    value: e.target.value === 'null' ? null : e.target.value === 'true',
                  })
                }
              >
                <option value="true">ON AIR</option>
                <option value="false">OFF AIR</option>
                <option value="null">AIR ?</option>
              </select>
            )}
            <label>
              Fader{' '}
              <input
                type="range"
                min={0}
                max={127}
                aria-label={'Fader ' + d.id}
                disabled={disabled || !!source}
                value={d.fader ?? 0}
                aria-valuetext={d.fader === null ? 'Inconnu' : String(d.fader)}
                onChange={(e) => send({ type: 'fader', deck: d.id, value: e.target.valueAsNumber })}
              />
              <b>{d.fader ?? '—'}</b>
            </label>
            {!source && (
              <button
                aria-label={'Fader inconnu ' + d.id}
                disabled={disabled || d.fader === null}
                onClick={() => send({ type: 'fader', deck: d.id, value: null })}
              >
                Inconnu
              </button>
            )}
          </div>
        );
      })}
    </section>
  );
}
