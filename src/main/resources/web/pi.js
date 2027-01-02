// Access stays local to the live engine. Discovery and certificate changes always require a gesture.
(() => {
  'use strict';
  if (simulation) return;
  const dialog = $('inputs-dialog'), panel = $('pi-panel'), adapters = $('pi-adapter');
  const local = () => dialog.open && transportOnline && state?.captureRemaining != null;
  const visible = () => local() && !panel.hidden && !document.hidden;
  let request, pollTimer, expiry, previousPeers, previousAdapters, selected = '', posting = false;

  function message(text) {
    $('pi-error').hidden = !text;
    updateText($('pi-error'), text);
  }

  function cancel() {
    clearTimeout(pollTimer);
    request?.abort();
    request = null;
    posting = false;
  }

  function reset() {
    cancel();
    clearTimeout(expiry);
    previousPeers = previousAdapters = null;
    $('pi-discovery').hidden = $('pi-admin').hidden = $('pi-audio').hidden = $('pi-retry').hidden = true;
    $('pi-peers').replaceChildren();
    $('pi-levels').replaceChildren();
    $('pi-status').className = '';
    updateText($('pi-status'), 'Vérification…');
    message('');
  }

  function show(pi) {
    reset();
    const enabled = local();
    $('pi-tabs').hidden = !enabled;
    const active = enabled && pi;
    panel.hidden = !active;
    $('inputs-form').hidden = active;
    $('pi-local').setAttribute('aria-pressed', String(!active));
    $('pi-open').setAttribute('aria-pressed', String(active));
    if (active) refresh();
  }
  $('inputs-open').addEventListener('click', () => show(false));
  $('pi-local').addEventListener('click', () => show(false));
  $('pi-open').addEventListener('click', () => show(true));
  $('pi-retry').onclick = () => show(true);
  // Closing queues this event. A freshly reopened panel belongs to its new request.
  dialog.addEventListener('close', () => { if (!dialog.open) show(false); });
  document.addEventListener('visibilitychange', () => {
    if (!panel.hidden) {
      if (document.hidden) reset();
      else refresh();
    }
  });
  adapters.onchange = () => {
    selected = adapters.value;
    $('pi-search').disabled = !selected || posting;
  };
  $('pi-search').onclick = () => {
    if (adapters.value) refresh({action:'search', adapter:adapters.value});
  };

  function network(data) {
    const options = JSON.stringify([data.adapter, data.adapters, data.searching]);
    if (options !== previousAdapters) {
      previousAdapters = options;
      adapters.replaceChildren(new Option('Choisir une interface…', ''),
        ...data.adapters.map(a => new Option(a.label, a.id)));
      const choice = data.searching ? data.adapter : selected || data.adapter;
      adapters.value = data.adapters.some(a => a.id === choice) ? choice : '';
    }
    adapters.disabled = !data.adapters.length || data.searching || posting;
    $('pi-search').disabled = !adapters.value || data.searching || posting;
    updateText($('pi-search'), data.searching ? 'Recherche…' : 'Rechercher');
    updateText($('pi-hint'), !data.adapters.length ? 'En attente d’une adresse IPv4. En câble direct, laisse le temps à la carte Ethernet de passer en Auto-IP.'
      : data.searching ? 'Recherche de deux minutes sur cette interface. Compare le code avec celui de la page du Pi.'
      : 'Branche le Pi en direct ou via un switch. Choisis la carte Ethernet du PC. Sans DHCP, attends son adresse Auto-IP (169.254.x.x).');
  }

  function peerCard(peer, saved, connected) {
    const card = document.createElement('article');
    card.className = 'pi-peer';
    const title = document.createElement('strong');
    title.textContent = saved ? 'Pi associé' : 'Pi détecté';
    card.append(title);
    if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(peer.address)) {
      const link = document.createElement('a');
      link.href = 'https://' + peer.address + ':8444/';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = peer.address + ' ↗';
      link.title = 'Adresse de secours si le nom local ne répond pas';
      title.append(' · ', link);
    }
    if (peer.code) {
      const code = document.createElement('code');
      code.textContent = peer.code;
      card.append(code);
    }
    if (peer.fingerprint) {
      const cert = document.createElement('details');
      cert.innerHTML = '<summary>Empreinte annoncée du Pi</summary><samp></samp>';
      cert.lastChild.textContent = peer.fingerprint.toUpperCase();
      card.append(cert);
    }
    const help = document.createElement('p');
    help.textContent = saved
      ? connected ? 'Association mémorisée sur ce PC. Gère les entrées depuis la page du Pi.'
        : 'Autorise ce PC sur la page du Pi après vérification du code. Si le PC est déjà autorisé, vérifie le réseau et les entrées. La reconnexion est automatique.'
      : 'Dans l’administration du Pi, compare les trois premiers groupes. Confirme ici, puis saisis le dernier groupe sur le Pi pour autoriser ce PC.';
    const confirm = document.createElement('label');
    confirm.innerHTML = '<input type="checkbox">';
    confirm.append(saved ? 'Supprimer l’association sur ce PC et couper la liaison. La révocation côté Pi reste séparée.'
      : 'Les trois premiers groupes correspondent à ceux affichés sur le Pi.');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = saved ? 'quiet' : 'primary';
    button.textContent = saved ? 'Oublier le Pi' : 'Associer ce Pi';
    button.disabled = true;
    confirm.firstChild.onchange = () => { button.disabled = !confirm.firstChild.checked || posting; };
    button.onclick = () => {
      if (confirm.firstChild.checked && card.isConnected)
        refresh({action:saved ? 'forget' : 'pair', fingerprint:peer.fingerprint});
    };
    card.append(help, confirm, button);
    return card;
  }

  const db = value => Number.isFinite(value) ? value.toFixed(1).replace('.', ',') : '—';
  function channel(id) {
    const row = document.createElement('div');
    row.className = 'pi-channel';
    row.innerHTML = '<div class="pi-line"><b></b><span></span></div><div class="pi-stereo"><i></i><i></i></div><small></small>';
    row.querySelector('b').textContent = id === 'mix' ? 'USB 11/12' : 'Voie ' + id;
    return row;
  }

  function meters(connected, data) {
    clearTimeout(expiry);
    const list = $('pi-levels');
    $('pi-audio').hidden = !connected;
    const rows = connected && data?.state === 'live' && Array.isArray(data.channels) ? data.channels : [];
    updateText($('pi-threshold'), Number.isFinite(data?.threshold) ? 'Seuil ' + db(data.threshold) + ' dBFS' : '');
    if (!rows.length) {
      $('pi-signal').classList.remove('error');
      list.replaceChildren();
      list.dataset.ids = '';
      updateText($('pi-signal'), data?.state === 'off' ? 'Mesure désactivée sur le Pi.'
        : data?.state === 'connecting' ? 'Ouverture de l’entrée audio…' : 'Mesures indisponibles.');
      return;
    }
    const ids = rows.map(r => r.id).join(',');
    if (list.dataset.ids !== ids) {
      list.replaceChildren(...rows.map(r => channel(r.id)));
      list.dataset.ids = ids;
    }
    const alert = rows.some(r => r.alert);
    $('pi-signal').classList.toggle('error', alert);
    updateText($('pi-signal'), alert ? 'Seuil de crête atteint.' : 'Gauche et droite · échelle de −60 à 0 dBFS');
    rows.forEach((v, i) => {
      const row = list.children[i];
      row.classList.toggle('over', v.alert);
      updateText(row.querySelector('span'), (v.alert ? 'Alerte · ' : '') + 'Crête ' + db(v.peak) + ' dBFS');
      row.querySelectorAll('i').forEach((bar, n) => {
        const value = n === 0 ? v.left : v.right;
        bar.style.setProperty('--level', Math.max(0, Math.min(1, (value + 60) / 60)) * 100 + '%');
        bar.title = (n === 0 ? 'Gauche ' : 'Droite ') + db(value) + ' dBFS';
      });
      updateText(row.querySelector('small'), 'RMS ' + db(v.rms) + ' · Grave ' + db(v.low)
        + ' · Médium ' + db(v.mid) + ' · Aigu ' + db(v.high));
    });
    expiry = setTimeout(() => meters(true, null), 1000);
  }

  function display(data) {
    const status = $('pi-status');
    status.className = data.connected ? 'ready' : data.saved ? 'waiting' : '';
    updateText(status, data.connected ? 'Connectée' : data.saved ? 'Hors ligne' : data.searching ? 'Recherche en cours' : 'Non associée');
    message(data.error);
    $('pi-discovery').hidden = data.saved;
    $('pi-admin').hidden = false;
    if (!data.saved) network(data);
    const peers = data.saved ? (data.peers.length ? data.peers : [{fingerprint:''}]) : data.searching ? data.peers : [];
    const key = JSON.stringify([data.saved, data.connected, peers]);
    if (key !== previousPeers) {
      previousPeers = key;
      $('pi-peers').replaceChildren(...peers.map(p => peerCard(p, data.saved, data.connected)));
    }
    meters(data.connected, data.meters);
  }

  async function refresh(action) {
    if (!visible() || posting) return;
    cancel();
    const controller = request = new AbortController();
    posting = !!action;
    if (posting) {
      for (const control of panel.querySelectorAll('button:not(#pi-retry),input,select')) control.disabled = true;
      previousPeers = null;
      updateText($('pi-status'), 'Mise à jour…');
      meters(false, null);
    }
    const timeout = setTimeout(() => controller.abort(), action ? 25000 : 4000);
    let delay = 1000;
    try {
      const response = await fetch('/api/pi', {signal:controller.signal, cache:'no-store',
        ...(action && {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(action)})});
      const data = await response.json();
      if (request !== controller || !visible()) return;
      if (response.status === 409) {
        reset();
        updateText($('pi-status'), 'Configuration manuelle');
        message('Une passerelle est configurée manuellement. Ce réglage reste prioritaire.');
        return;
      }
      if (!response.ok) throw new Error(data.error || 'Réglage refusé.');
      posting = false;
      display(data);
      if (data.connected && data.meters?.state === 'live') delay = 250;
    } catch (error) {
      if (request !== controller || !visible()) return;
      reset();
      updateText($('pi-status'), 'Indisponible');
      $('pi-retry').hidden = false;
      message(error.name === 'AbortError' ? 'La passerelle ne répond pas.' : error.message);
      return;
    } finally {
      clearTimeout(timeout);
    }
    if (visible()) pollTimer = setTimeout(refresh, delay);
  }
})();
