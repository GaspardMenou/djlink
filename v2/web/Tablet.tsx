import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Tablet as TabletIcon } from 'lucide-react';
import type { Reception } from './connection.ts';
import type { ShareInfo } from '../src/sharing.ts';

async function sharing(address?: string): Promise<ShareInfo> {
  const response = await fetch('/sharing', {
    method: address ? 'POST' : 'GET',
    headers: {
      'X-DJLink': 'display',
      ...(address ? { 'X-Address': address } : {}),
    },
  });
  if (!response.ok) throw Error();
  return response.json();
}

export function ReceptionDetails({ reception, ready }: { reception: Reception; ready: boolean }) {
  const gap = (value: number | null) => (ready && value !== null ? value + ' ms' : '—');
  return (
    <section className="page reception" aria-label="Suivi de la liaison">
      <h2>Liaison avec la régie</h2>
      <dl>
        <div>
          <dt>Réception des états</dt>
          <dd>{gap(reception.messages)}</dd>
        </div>
        <div>
          <dt>Rafraîchissement</dt>
          <dd>{gap(reception.frames)}</dd>
        </div>
        <div>
          <dt>Coupures</dt>
          <dd>{reception.losses}</dd>
        </div>
      </dl>
      <p>
        Plus longs intervalles des 30 dernières secondes. La régie envoie un état toutes les 100 ms en temps
        normal. Si seul le premier délai augmente, les données arrivent par à-coups. Les coupures sont
        comptées depuis l’ouverture, hors veille.
      </p>
    </section>
  );
}

export function Tablet() {
  const [info, setInfo] = useState<ShareInfo>();
  const [address, select] = useState('');
  const [busy, setBusy] = useState(false);
  const [unreachable, setUnreachable] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    async function read() {
      try {
        const next = await sharing();
        if (active) {
          setInfo(next);
          setUnreachable(false);
        }
      } catch {
        if (active) setUnreachable(true);
      }
    }
    if (!busy) void read();
    const timer = window.setInterval(() => {
      if (!busy && !document.hidden) void read();
    }, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [busy]);
  async function change(value: string) {
    setBusy(true);
    setError('');
    try {
      setInfo(await sharing(value));
    } catch {
      setError('Modification impossible. Vérifie l’interface réseau ou le port, puis réessaie.');
    } finally {
      setBusy(false);
    }
  }
  const selected = info?.adapters.find((a) => a.address === address) ?? info?.adapters[0];
  const host = info?.link && new URL(info.link).hostname;
  const lostAddress = host && !info?.adapters.some((a) => a.address === host);
  return (
    <section className="page tablet">
      <h2>Tablette en lecture seule</h2>
      <p>
        Relie le PC et la tablette au même réseau local. Le PC peut rester connecté en Ethernet. Réserve le
        partage HTTP non chiffré à un réseau privé de régie.
      </p>
      {error && <p role="alert">{error}</p>}
      {unreachable ? (
        <p role="alert">État du partage indisponible. Nouvelle vérification automatique en cours…</p>
      ) : (
        info &&
        (lostAddress ? (
          <>
            <p role="alert">
              L’adresse {host} n’est plus disponible. Arrête le partage puis choisis le nouveau réseau du PC.
            </p>
            <button disabled={busy} onClick={() => change('stop')}>
              Arrêter le partage
            </button>
          </>
        ) : info.link ? (
          <>
            <div className="invite">
              <QRCodeSVG
                value={info.link}
                size={208}
                marginSize={4}
                level="M"
                title="Invitation pour la tablette"
              />
              <div>
                <h2>Scanne ce code avec l’iPad</h2>
                <p>
                  Ouvre le lien dans Safari. Toute personne qui possède ce lien peut suivre la régie tant que
                  le partage est actif.
                </p>
                <strong>
                  {info.viewers} {info.viewers === 1 ? 'écran distant' : 'écrans distants'}
                </strong>
                <details>
                  <summary>Afficher le lien</summary>
                  <code>{info.link}</code>
                </details>
                <button disabled={busy} onClick={() => change('stop')}>
                  Arrêter le partage
                </button>
              </div>
            </div>
            <p>
              L’arrêt déconnecte les tablettes et invalide ce code. Au prochain démarrage, le partage sera
              désactivé.
            </p>
          </>
        ) : selected ? (
          <div className="actions">
            <label>
              Réseau du PC{' '}
              <select value={selected.address} onChange={(e) => select(e.target.value)}>
                {info.adapters.map((a) => (
                  <option key={a.address} value={a.address}>
                    {a.name} · {a.address}
                  </option>
                ))}
              </select>
            </label>
            <button className="primary" disabled={busy} onClick={() => change(selected.address)}>
              <TabletIcon />
              Activer le partage
            </button>
          </div>
        ) : (
          <p>Aucune adresse IPv4 privée disponible. Vérifie le réseau du PC.</p>
        ))
      )}
    </section>
  );
}
