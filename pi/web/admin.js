'use strict';

const $ = id => document.getElementById(id);
const inputIds = ['clock', 'xone', 'linkPort', 'device', 'threshold'];
let setup = false, signed = false, busy = false, online = false;
let current = null, pending = null, dirty = false, baseline = '', scheduled, polling;
$('host').textContent = location.host;

function notice(text = '', error = false) {
  $('notice').textContent = text;
  $('notice').dataset.error = String(error);
  $('notice').hidden = !text;
}

async function api(path, body) {
  const request = new AbortController();
  const timeout = setTimeout(() => request.abort(), body ? 15000 : 4500);
  try {
    const headers = {'X-DJLink': '1'};
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch('/' + path, {
      method: body ? 'POST' : 'GET', headers, credentials: 'same-origin',
      cache: 'no-store', signal: request.signal, body: body && JSON.stringify(body)
    });
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error || 'Demande refusée.'), {status: response.status});
    return data;
  } catch (error) {
    if (error.status) throw error;
    throw new Error('Pi injoignable. Vérifie le câble Ethernet et l’adresse du Pi.');
  } finally {
    clearTimeout(timeout);
  }
}

function status(id, state, label) {
  $(id).dataset.state = state;
  $(id).textContent = label;
}

function access(first, message = '') {
  clearTimeout(scheduled);
  signed = online = dirty = false;
  current = pending = null;
  setup = first;
  $('security').close();
  $('decision').close();
  $('login').reset();
  $('inputs').reset();
  $('maintenance').reset();
  $('candidates').replaceChildren();
  $('dashboard').hidden = $('account').hidden = $('startup').hidden = true;
  $('access').hidden = false;
  $('loginTitle').textContent = first ? 'Premier accès' : 'Connexion';
  $('setupInfo').hidden = $('confirmLabel').hidden = !first;
  $('code').required = $('confirm').required = first;
  $('hostWarning').hidden = location.hostname.endsWith('.local');
  $('loginLabel').textContent = first ? 'Créer un mot de passe · 12 à 128 caractères' : 'Mot de passe';
  $('pass').autocomplete = first ? 'new-password' : 'current-password';
  $('signIn').textContent = first ? 'Autoriser ce navigateur' : 'Se connecter';
  $('accessHint').textContent = first ? 'Ce profil de navigateur sera le seul à pouvoir administrer le Pi.'
    : 'Utilise le profil de navigateur et l’adresse enregistrés au premier accès.';
  notice(message);
}

async function session() {
  $('retry').hidden = true;
  $('bootMessage').textContent = 'Connexion à la passerelle…';
  try {
    const result = await api('session');
    if (!result.authenticated) return access(result.setup);
    signed = true;
    $('access').hidden = $('startup').hidden = true;
    $('account').hidden = $('dashboard').hidden = false;
    await refresh();
  } catch (error) {
    $('bootMessage').textContent = error.message;
    $('retry').hidden = false;
  }
}

// A delayed poll cannot overwrite a more recent user action.
async function refresh() {
  clearTimeout(scheduled);
  const marker = polling = {};
  try {
    const data = await api('state');
    if (marker !== polling || !signed) return;
    if (!online) notice();
    online = true;
    render(data);
  } catch (error) {
    if (marker !== polling || !signed) return;
    if (error.status === 403) return access(false, 'Session terminée. Reconnecte-toi.');
    online = false;
    status('link', 'offline', 'Pi hors ligne');
    $('candidates').replaceChildren();
    $('pcAddress').textContent = 'État inconnu';
    $('pcHint').textContent = '';
    $('linkError').textContent = '';
    renderAudio({state: 'offline', error: 'Mesures interrompues.'});
    notice(error.message + ' Reconnexion automatique.', true);
  } finally {
    if (marker === polling && signed) {
      buttons();
      scheduled = setTimeout(refresh, !online ? 2400 : document.hidden ? 4000 :
        current.meters.state === 'live' ? 200 : 1000);
    }
  }
}

function buttons() {
  $('signIn').disabled = $('logout').disabled = $('manage').disabled = busy;
  $('scan').disabled = $('revoke').disabled = busy || !online;
  $('install').disabled = busy || !online || dirty || !current?.updates || current.connected;
  $('fields').disabled = busy || !current;
  $('save').disabled = busy || !online || (!dirty && !current?.midiLost);
  $('save').textContent = current?.midiLost ? 'Confirmer les entrées' : 'Enregistrer';
  $('discard').hidden = !dirty;
  $('discard').disabled = busy;
  for (const button of $('candidates').children) button.disabled = busy || !online;
  for (const button of document.querySelectorAll('dialog button')) button.disabled = busy;
  checkDecision();
}

async function action(task) {
  if (busy) return;
  busy = true;
  polling = null;
  clearTimeout(scheduled);
  notice();
  buttons();
  try {
    await task();
  } catch (error) {
    if ($('decision').open) $('decisionError').textContent = error.message;
    else if ($('security').open) $('passwordError').textContent = error.message;
    else notice(error.message, true);
  } finally {
    busy = false;
    buttons();
    if (signed) await refresh();
  }
}

function listInputs(data, reset) {
  const sources = {clock: data.ports, xone: data.ports, device: data.devices};
  for (const [id, options] of Object.entries(sources)) {
    const select = $(id);
    const selected = reset ? data.inputs[id] : select.value;
    const signature = JSON.stringify(options);
    if (reset || signature !== select.dataset.options) {
      select.replaceChildren(new Option('Désactivé', ''));
      for (const option of options) select.add(new Option(option.label, option.id));
      if (selected && !options.some(o => o.id === selected)) {
        select.add(new Option('Non détecté · ' + selected.slice(0, 10), selected));
      }
      select.value = selected;
      select.dataset.options = signature;
    }
  }
  if (reset) {
    $('threshold').value = data.inputs.threshold;
    $('linkPort').value = data.inputs.linkPort || '';
    dirty = false;
    baseline = JSON.stringify(data.inputs);
  }
  $('inputHint').textContent = data.midiLost
    ? 'Entrée MIDI perdue. Rebranche le périphérique, actualise la liste et confirme les entrées.'
    : dirty && baseline !== JSON.stringify(data.inputs)
    ? 'Réglages modifiés ailleurs. Annule tes modifications pour recharger les valeurs du Pi.'
    : '';
}

function render(data) {
  const old = current;
  current = data;
  $('maintenance').hidden = !data.updates;
  $('release').textContent = 'Version ' + data.release;
  $('updateStatus').textContent = data.connected ? 'Déconnecte la régie avant la mise à jour.' :
    dirty ? 'Enregistre ou annule tes réglages avant la mise à jour.' : 'Paquet .djlink de 64 Mio maximum.';
  status('link', data.connected ? 'live' : data.paired ? 'offline' : '',
    data.connected ? 'Régie connectée' : data.paired ? 'En attente de la régie' : 'Aucun PC autorisé');
  $('search').hidden = !!data.paired;
  $('paired').hidden = $('pcIdentity').hidden = !data.paired;
  $('pcAddress').textContent = data.address || 'Adresse en attente';
  $('pcHint').textContent = data.connected
    ? 'Liaison authentifiée. Les autres PC ne peuvent pas recevoir les données de cette passerelle.'
    : 'Autorisation conservée. Vérifie l’association dans DJ Link sur le PC. La reconnexion est automatique.';
  $('piKey').textContent = data.fingerprint;
  $('pcKey').textContent = data.paired;
  $('linkError').textContent = data.paired ? data.error : '';
  const candidates = $('candidates');
  if (!old || JSON.stringify(data.candidates) !== JSON.stringify(old.candidates) || !candidates.childElementCount) {
    candidates.replaceChildren();
    for (const [key, peer] of Object.entries(data.candidates)) {
      const button = document.createElement('button');
      button.type = 'button';
      const compare = document.createElement('b');
      compare.textContent = 'Comparer';
      button.append(peer.address, compare);
      button.onclick = () => decide(key, peer);
      candidates.append(button);
    }
    if (!candidates.childElementCount) {
      const empty = document.createElement('small');
      empty.textContent = 'En attente d’une demande du PC…';
      candidates.append(empty);
    }
  }
  listInputs(data, !old || !dirty && baseline !== JSON.stringify(data.inputs));
  renderAudio(data.meters);
}

function decide(pc, peer) {
  pending = {pc, peer};
  $('decide').reset();
  $('verify').hidden = !peer;
  $('matches').required = $('suffix').required = !!peer;
  $('decisionError').textContent = '';
  $('decisionTitle').textContent = peer ? 'Vérifier le PC' : 'Révoquer le PC de régie ?';
  $('explain').textContent = peer
    ? 'Compare les trois premiers groupes avec le code de DJ Link sur le PC ' + peer.address + '. En cas de différence, annule.'
    : 'La liaison sera coupée immédiatement. Pour rétablir cet accès, il faudra refaire l’association sur les deux appareils.';
  $('prefix').textContent = peer ? peer.code.slice(0, -4) + '••••' : '';
  $('proceed').className = peer ? 'primary' : 'danger';
  $('proceed').textContent = peer ? 'Autoriser ce PC' : 'Révoquer';
  checkDecision();
  $('decision').showModal();
}

function checkDecision() {
  if (!pending) return;
  const {peer, pc} = pending;
  const valid = online && (peer ? current.candidates[pc]?.code === peer.code &&
    current.candidates[pc]?.address === peer.address : current.paired === pc);
  const suffix = $('suffix').value.toUpperCase();
  const matched = !peer || /^[0-9A-F]{4}$/.test(suffix);
  if (!valid) $('decisionError').textContent = 'Association indisponible. Annule et vérifie la demande.';
  else if (peer && suffix.length === 4 && !matched) $('decisionError').textContent = 'Code différent. Annule et vérifie le PC.';
  $('proceed').disabled = busy || !valid || !matched || !!peer && !$('matches').checked;
}

$('decide').oninput = () => {
  $('decisionError').textContent = '';
  checkDecision();
};
$('decide').onsubmit = event => {
  event.preventDefault();
  checkDecision();
  if ($('proceed').disabled) return;
  const {peer, pc} = pending;
  action(async () => {
    await api(peer ? 'approve' : 'revoke', peer ? {pc, suffix: $('suffix').value.toUpperCase()} : {pc});
    $('decision').close();
    notice(peer ? 'PC autorisé. Confirme aussi la passerelle dans DJ Link.' : 'PC révoqué. Retire également la passerelle sur le PC.');
  });
};
$('revoke').onclick = () => decide(current.paired, null);
$('decision').onclose = () => { pending = null; $('decide').reset(); };
$('security').onclose = () => $('change').reset();
for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => button.closest('dialog').close();

$('login').onsubmit = event => {
  event.preventDefault();
  if (setup && $('pass').value !== $('confirm').value) return notice('Les mots de passe diffèrent.', true);
  action(async () => {
    await api('login', {code: $('code').value.replace(/\s/g, ''), password: $('pass').value});
    $('login').reset();
    signed = true;
    $('access').hidden = true;
    $('dashboard').hidden = $('account').hidden = false;
  });
};
$('manage').onclick = () => {
  $('passwordError').textContent = '';
  $('security').showModal();
};
$('change').onsubmit = event => {
  event.preventDefault();
  if ($('new').value !== $('repeat').value) {
    $('passwordError').textContent = 'Les mots de passe diffèrent.';
    return;
  }
  action(async () => {
    await api('password', {old: $('old').value, password: $('new').value});
    access(false, 'Mot de passe modifié. Reconnecte-toi.');
  });
};
$('logout').onclick = () => action(async () => {
  await api('logout', {});
  access(false, 'Session fermée. Ce navigateur reste autorisé.');
});
$('scan').onclick = () => action(async () => {
  $('scan').querySelector('span').textContent = 'Recherche en cours…';
  try {
    await api('scan', {});
    notice('Liste des ports actualisée.');
  } finally {
    $('scan').querySelector('span').textContent = 'Actualiser les ports';
  }
});
$('fields').oninput = () => { dirty = true; buttons(); };
$('discard').onclick = () => { listInputs(current, true); buttons(); };
$('inputs').onsubmit = event => {
  event.preventDefault();
  if ($('save').disabled) return;
  const params = Object.fromEntries(inputIds.map(id => [id, $(id).value]));
  params.threshold = Number(params.threshold);
  params.linkPort = Number(params.linkPort);
  action(async () => {
    await api('inputs', params);
    dirty = false;
    baseline = '';
    notice('Entrées enregistrées. Reprise de la liaison en cours.');
  });
};

function meterRow(key) {
  const strip = document.createElement('div');
  strip.className = 'strip';
  const label = key === 'mix' ? '11/12' : 'CH ' + key;
  // Only fixed markup. Numeric meter widths are SVG attributes, not inline CSS.
  strip.innerHTML = '<span></span><svg viewBox="0 0 600 18" preserveAspectRatio="none" aria-hidden="true">' +
    '<rect height="8" fill="#82ddb4"/><rect y="10" height="8" fill="#82ddb4"/>' +
    '<path d="M100 0v18m100-18v18m100-18v18m100-18v18m100-18v18" stroke="#151a22" stroke-width="2"/>' +
    '<path d="M0 0v18" stroke="#f3bc70" stroke-width="3"/></svg><strong></strong>';
  strip.firstChild.textContent = label;
  $('strips').append(strip);
  const row = $('bands').insertRow();
  const heading = document.createElement('th');
  heading.textContent = label;
  row.append(heading);
  const cells = ['low', 'mid', 'high'].map(() => row.insertCell());
  const bars = strip.querySelectorAll('rect');
  const marker = strip.querySelector('path:last-child');
  const scale = db => Math.max(0, Math.min(600, (db + 60) * 10));
  return (channel, threshold) => {
    strip.dataset.alert = String(channel.alert);
    strip.lastChild.textContent = channel.peak.toFixed(1);
    strip.setAttribute('aria-label', label + ', gauche ' + channel.left + ', droite ' + channel.right + ', crête ' + channel.peak + ' dBFS');
    marker.setAttribute('transform', 'translate(' + scale(threshold) + ')');
    bars[0].setAttribute('width', scale(channel.left));
    bars[1].setAttribute('width', scale(channel.right));
    cells.forEach((cell, i) => { cell.textContent = channel[['low','mid','high'][i]].toFixed(1); });
  };
}
const strips = new Map(['1', '2', '3', '4', 'mix'].map(key => [key, meterRow(key)]));

function renderAudio(meters) {
  const live = meters.state === 'live' && meters.channels.length === strips.size;
  status('audioStatus', meters.state, {off:'Désactivés', live:'En direct', offline:'Hors ligne', connecting:'Connexion…'}[meters.state]);
  $('meterBody').hidden = !live;
  $('meterHint').textContent = meters.error || (live ? '' : meters.state === 'off'
    ? 'Actualise les ports puis sélectionne l’entrée audio de la Xone:96 pour afficher ses niveaux stéréo.'
    : 'En attente du signal audio USB…');
  if (!live) return;
  for (const channel of meters.channels) strips.get(channel.id)(channel, meters.threshold);
  const alert = meters.channels.some(c => c.alert);
  $('alertText').dataset.alert = String(alert);
  $('alertText').textContent = (alert ? 'Alerte de crête' : 'Seuil') + ' · ' + meters.threshold + ' dBFS';
}

$('maintenance').onsubmit = event => {
  event.preventDefault();
  const file = $('package').files[0];
  if (!file || !$('maintenanceConfirm').checked || $('install').disabled) return;
  if (file.size > 64 * 1024 * 1024) return notice('Paquet trop grand.', true);
  action(async () => {
    $('updateStatus').textContent = 'Transfert et vérification de la signature…';
    let result;
    try {
      const response = await fetch('/update', {
        method: 'POST', credentials: 'same-origin', body: file,
        headers: {'Content-Type':'application/octet-stream', 'X-DJLink':'1', 'X-DJLink-Maintenance':'confirm'}
      });
      result = await response.json();
    } catch {
      throw new Error('Transfert interrompu. Vérifie la version après reconnexion avant de réessayer.');
    }
    if (!result.installing) throw new Error(result.error || 'Paquet refusé.');
    $('maintenance').reset();
    signed = false;
    $('dashboard').hidden = $('account').hidden = true;
    $('startup').hidden = false;
    $('bootMessage').textContent = 'Installation de la version ' + result.installing +
      ' en cours. Reconnecte-toi puis vérifie la version active.';
    $('retry').hidden = true;
    setTimeout(() => { $('retry').hidden = false; }, 8000);
  });
};

$('retry').onclick = session;
session();
