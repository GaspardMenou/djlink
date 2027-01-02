// Loaded after the production scripts in a temporary copy of the real page.
(async () => {
  const failures = [];
  const check = (condition, message) => { if (!condition) failures.push(message); };
  const el = id => document.getElementById(id);
  const regie = id => el('regie-' + id);
  const regieCard = id => document.querySelector(`[data-regie-id="${id}"]`);
  if (location.search === '?simulation=1') {
    try {
      const setup = el('sim-setup'), seek = el('sim-seek');
      for (const count of [4,2,6,4]) {
        setup.value = String(count);
        setup.dispatchEvent(new Event('change'));
        el('sim-play').click();
        seek.value = (count - 1) * 30000;
        seek.dispatchEvent(new Event('input'));
        check(document.querySelectorAll('.deck:not([hidden])').length === count, 'visible simulated decks ' + count);
        check(el('badge-' + count).textContent === 'Master', 'simulated master ' + count);
        check(el('badge-1').textContent === (count === 4 ? 'XDJ-AZ' : 'CDJ-3000'), 'simulated model');
        check(document.documentElement.scrollWidth <= innerWidth + 1, 'simulator overflow');
      }
      check(el('hybrid').hidden, 'hybrid panel outside its setup');
      el('layout-mix').click();
      setup.value = 'uptempo'; setup.dispatchEvent(new Event('change'));
      el('sim-play').click();
      const lane = el('wave-2').closest('.deck');
      const other = state.decks[0].position;
      const cue = state.decks[1].cues[3];
      el('cues-2').querySelector('[data-hot-cue="4"]').click();
      check(state.decks[0].position === other && state.decks[1].position === cue.time, 'isolated Hot Cue');
      check(state.decks[1].bpm === 200, 'uptempo deck');
      el('sim-loop-size').value = 'unknown';
      el('sim-loop-2').click();
      check(lane.classList.contains('looping') && el('loop-2').textContent.includes('Boucle active')
        && state.decks[1].loopStart === null, 'show loop immediately without fake bounds');
      el('sim-loop-2').click();
      check(!lane.classList.contains('looping'), 'loop exit');
      el('sim-loop-size').value = '0.25';
      el('sim-loop-2').click();
      check(state.decks[1].loopEnd - state.decks[1].loopStart === 75, 'quarter beat at 200 BPM');
      check(document.documentElement.scrollWidth <= innerWidth + 1, 'Mix overflow');
      check(el('wave-2').clientHeight >= 38, 'Mix wave height');
      if (innerWidth >= 760) check(el('wave-1').getBoundingClientRect().left === el('wave-2').getBoundingClientRect().left, 'aligned playheads');
      seek.value = 3000; seek.dispatchEvent(new Event('input'));
      check(!state.decks[1].looping && state.decks[1].position === 30000, 'scrub restores scripted decks');
      el('layout-grid').click();
      setup.value = 'hybrid'; setup.dispatchEvent(new Event('change'));
      check(!el('hybrid').hidden && Number(seek.max) === 39999, 'hybrid setup');
      const card = id => document.querySelector(`[data-source="${id}"]`);
      const go = t => { seek.value = t; seek.dispatchEvent(new Event('input')); };
      const shows = (id, text) => check(card(id).textContent.includes(text), `${id} at ${seek.value}: ${text}`);
      const reference = (name, tempo, status) => check(el('reference-name').textContent === name
        && el('reference-bpm').textContent === tempo && el('reference-status').textContent.includes(status),
        `reference at ${seek.value}: ${el('reference').textContent}`);
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      const before = Number(seek.value); await wait(250);
      check(Number(seek.value) > before, 'hybrid playback');
      el('sim-play').click();
      const held = [seek.value, card('midi:live').querySelector('.source-phase i').style.transform].join();
      await wait(250);
      check([seek.value, card('midi:live').querySelector('.source-phase i').style.transform].join() === held, 'hybrid pause');
      go(0); shows('midi:live', '148.0'); shows('midi:live', 'Transport inconnu'); shows('xone', 'Inconnu');
      check(card('midi:live').querySelector('.source-phase').classList.contains('unknown'), 'phase without transport');
      reference('CDJ 1', '150.0', 'active');
      go(3000); shows('xone', '0 / 127');
      check(card('xone').querySelector('[data-control=crossfader] b').textContent === 'Inconnu', 'zero and unknown confused');
      go(10500); shows('xone', '64 / 127'); reference('CDJ 1', '150.0', 'active');
      card('midi:live').querySelector('button').click(); reference('Machine live', '148.0', 'active');
      check(document.querySelectorAll('.source-select[aria-pressed=true]').length === 1, 'single reference');
      go(8000);
      regie('open').click();
      check(regie('dialog').open && regie('time').textContent && regie('sources').children.length === 3
        && regie('mixers').children.length === 1, 'hybrid comparison');
      check(regie('name').textContent === 'Machine live' && regie('bpm').textContent === '148.0', 'live selection');
      check(!regieCard('cdj:1').querySelector('canvas').hidden && regieCard('cdj:1').textContent.includes('Master')
        && regieCard('cdj:1').textContent.includes('1:04'), 'CDJ waveform, flags and position');
      check(regie('dialog').scrollWidth <= regie('dialog').clientWidth + 1
        && regie('sources').scrollWidth <= regie('sources').clientWidth + 1, 'comparison overflow');
      regie('start').click(); check(regie('start').textContent === 'Pause', 'set timer');
      regie('start').click(); regie('reset').click();
      check(regie('duration').textContent === '00:00:00' && regie('reset').disabled, 'reset timer');
      const pending = () => regieCard('midi:live').querySelector('.regie-pending').textContent;
      check(pending().includes('A2'), 'upcoming pattern');
      const phrase = regie('phrase').textContent;
      regie('bars').value = '16'; regie('bars').dispatchEvent(new Event('change'));
      check(phrase !== '—' && regie('phrase').textContent !== phrase, 'phrase length');
      regie('lock').click(); regie('confirm').click();
      check(regieCard('cdj:1').querySelector('button').disabled && card('cdj:1').querySelector('button').disabled, 'sim lock');
      go(9500); check(!pending(), 'cancelled pattern');
      go(14000); check(pending().includes('B1'), 'next pattern');
      go(15500); check(!pending() && regieCard('midi:live').querySelector('.regie-pattern').textContent.includes('B1'), 'pattern change');
      go(18000); check(regie('phrase').textContent === '—' && regie('bpm').textContent === '—', 'paused estimate');
      go(36000); check(regie('bpm').textContent === '—' && !regie('lock').disabled, 'unlock lost session');
      regie('lock').click(); regie('confirm').click();
      check(!card('cdj:1').querySelector('button').disabled, 'sim unlock');
      regie('close').click();
      go(13000); reference('Machine live', '132.0', 'active');
      go(18000); reference('Machine live', '—', 'arrêtée'); shows('midi:live', '132.0');
      go(21000); reference('Machine live', '132.0', 'active');
      go(26000); reference('Machine live', '—', 'perdu'); shows('xone', 'Signal perdu'); shows('cdj:1', '150.0');
      check(card('xone').querySelector('[data-control=fader1] b').textContent === 'Inconnu', 'lost fader kept');
      go(36000); reference('Machine live', '—', 'inconnu'); shows('midi:live', '148.0');
      card('cdj:2').querySelector('button').click(); reference('CDJ 2', '150.0', 'active');
      go(39900); el('sim-play').click(); await wait(300);
      check(Number(seek.value) < 2000, 'hybrid loop'); reference('CDJ 2', '150.0', 'active');
      check(el('air-1').textContent === 'AIR —' && el('badge-1').textContent === 'Master', 'hybrid decks');
      check(document.querySelectorAll('.deck:not([hidden])').length === 2, 'two hybrid decks');
      check(card('xone').querySelector('button').hidden, 'mixer as reference');
      check(document.documentElement.scrollWidth <= innerWidth + 1, 'hybrid overflow');
      for (const node of document.querySelectorAll('.source, .source *, #reference *'))
        check(node.scrollWidth <= node.clientWidth + 1 || getComputedStyle(node).display === 'inline', 'hybrid clipping ' + node.className);
      // With --dump-dom Chrome renders no frame here, so resize observers never fire.
      sizeDecks();
      if (innerWidth >= 940) check(el('title-2').closest('.deck').getBoundingClientRect().bottom <= innerHeight + 1, 'hybrid decks fit');
      el('seq-open').click();
      check(el('seq-dialog').open && el('tc-counter').textContent === 'N/D' && el('tc-arm').disabled,
        'segments must start disarmed');
      check(el('local-arm').disabled && el('local-play').disabled && !el('local-file').files.length, 'empty local player');
      const chooseTrack = el('tc-deck');
      check(chooseTrack.options.length === 3, 'only two hybrid decks as timecode sources');
      chooseTrack.selectedIndex = 1;
      chooseTrack.dispatchEvent(new Event('change'));
      el('tc-now').click();
      el('tc-arm').click();
      check(!el('tc-stop').hidden && el('tc-fields').disabled && /^00:00:56:/.test(el('tc-counter').textContent), 'active deck 1 segment');
      check(el('seq-dialog').scrollWidth <= el('seq-dialog').clientWidth + 1
        && el('local-player').scrollWidth <= el('local-player').clientWidth + 1, 'sequences overflow');
      el('seq-close').click();
      regie('open').click();
      check(!el('regie-tc').hidden && el('regie-tc-source').textContent.includes('Deck 1')
        && regie('name').textContent === 'CDJ 2', 'independent lighting and timecode decks');
      regie('tc-stop').click();
      check(regie('tc').hidden && el('tc-counter').textContent === 'N/D', 'stop from comparison');
      regie('close').click(); el('seq-open').click();
      el('tc-arm').click(); el('tc-pause').click();
      check(el('tc-counter').textContent === 'N/D' && el('tc-arm').disabled, 'pause must disarm');
      el('tc-pause').click();
      check(el('tc-counter').textContent === 'N/D' && !el('tc-arm').disabled, 'must not rearm on resume');
      el('tc-arm').click(); el('tc-jump').click();
      check(el('tc-counter').textContent === 'N/D' && el('tc-stop').hidden, 'jump must disarm');
      el('tc-arm').click(); el('tc-loss').click();
      check(el('tc-counter').textContent === 'N/D' && el('tc-arm').disabled, 'loss of absolute position');
      el('tc-loss').click();
      check(el('tc-counter').textContent === 'N/D' && !el('tc-arm').disabled, 'no timecode on position return');
      reference('CDJ 2', '150.0', 'active');
      el('seq-close').click();
      const frame = {at:0, state:{decks:Array.from({length:4}, (_, i) => ({number:i+1, statusAvailable:true}))}};
      frame.state.sources = [{kind:'link', id:'link:session', label:'Ableton Link', fresh:true, peers:2, bpm:145}];
      const transfer = new DataTransfer();
      transfer.items.add(new File([], 'session.json'));
      el('sim-file').files = transfer.files;
      // Real file reads can outlast Chrome's virtual clock.
      el('sim-file').files[0].text = async () => JSON.stringify({version:1, frames:[frame]});
      el('sim-file').dispatchEvent(new Event('change'));
      await wait(0);
      check(!el('sim-name').hidden && el('hybrid').hidden, 'import after hybrid');
      check(el('live-inputs').hidden && !el('live-sources').children.length && !card('link:session'), 'Link in imported simulation');
      el('sim-reset').click(); check(!el('hybrid').hidden, 'hybrid after import');
      check(el('inputs-open').hidden && el('live-inputs').hidden, 'live inputs in simulation');
      el('inputs-open').click(); await wait(0);
      check(window.fixtureRequests === 0, 'simulation contacted the live engine');
    } catch (error) { failures.push(error.message); }
    window.parent.postMessage({simulation:true, result:failures.length ? failures.join(', ') : 'PASS'}, '*');
    return;
  }
  const decks = Array.from({length:4}, (_, i) => ({number:i+1, model:'XDJ-AZ', address:'127.0.0.1', online:true, statusAvailable:true,
    trackId:100+i, sourcePlayer:i+1, source:'USB_2_SLOT', trackType:'REKORDBOX', title:`Track ${i+1}`,
    artist:'Test artist', bpm:120+i, pitch:0, position:60000, duration:180, playing:true, beat:1, beatAt:1,
    master:i===0, ended:false, synced:i!==0, onAir:i<2, reverse:false,
    looping:i===0, loopStart:58000, loopEnd:62000, loopBeats:8, cues:[{hotCue:1,time:60000}]}));
  const sample = {sourceGeneration:'test',target:'127.0.0.1',connected:true,lightingError:'',linkMessage:'Active',
    received:10,selectedDeck:1,outputBpm:120,settings:{deck:0,midi:7,midiMode:'clock',channel:1,note:60,osc:false,oscHost:'127.0.0.1',oscPort:9000},
    sentClock:0,sentBeat:0,sentOsc:0,decks};
  try {
    check(!!window.sendState, 'monitoring blocked by MIDI discovery');
    window.sendState?.({ok:true, json:async () => sample});
    await new Promise(resolve => setTimeout(resolve, 0));
    check(el('title-1').textContent === 'Track 1', 'state not rendered while MIDI discovery pending');
    for (const id of ['packet-count', 'network', 'raw-state']) {
      check(parseFloat(getComputedStyle(el(id)).fontSize) >= 14, `network text below 14px: ${id}`);
    }
    const port = el('midi-port');
    const devices = [{id:0, name:'Other'}, {id:7, name:'Lights', port:'route-lights'}];
    window.sendPorts({ok:true, json:async () => devices});
    await new Promise(resolve => setTimeout(resolve, 0));
    check(port.value === '7', 'late port list lost configured destination');
    const originalFetch = window.fetch;
    window.fetch = async (url, options) => url === '/api/midi'
      ? {ok:true, json:async () => devices.slice(0,1)} : originalFetch(url, options);
    await ports();
    check(port.selectedOptions[0]?.textContent.includes('indisponible'), 'missing MIDI destination not flagged');
    el('osc-enabled').checked = true;
    el('output-form').dispatchEvent(new Event('submit', {cancelable:true}));
    check(window.fixturePosts === 0, 'missing destination caused an implicit MIDI change');
    el('osc-enabled').checked = false;
    window.fetch = async () => ({ok:true, json:async () => devices});
    await ports();
    check(port.value === '7', 'reconnected MIDI destination not restored');
    window.fetch = async () => ({ok:true, json:async () => [{id:7,name:'Other',port:'other'}, {id:2,name:'Lights',port:'route-lights'}]});
    await ports();
    check(port.value === '2', 'MIDI route followed the old USB index');
    window.fetch = async () => ({ok:true, json:async () => [{id:2,name:'Artist',port:'new'}]});
    await ports();
    check(port.selectedOptions[0]?.dataset.unavailable, 'replacement port silently selected');
    window.fetch = async () => ({ok:true, json:async () => devices});
    await ports();
    window.fetch = originalFetch;
    render({...sample, settings:{...sample.settings,osc:true}, outputError:'MIDI : test'});
    check(/erreur/i.test(el('live-output').textContent) && el('output-detail').textContent.includes('MIDI'), 'MIDI error hidden while OSC enabled');
    render(sample);
    for (const d of decks) {
      waves.set(d.number, {samples:Array.from({length:100},()=>[20,0,200,220]),duration:180000});
      check(el(`title-${d.number}`).textContent === `Track ${d.number}`, `deck ${d.number}`);
    }
    check(el('loop-1').textContent.includes('8 beats'), 'loop');
    check(el('bounds-1').textContent.includes('OUT 1:02.000'), 'loop OUT from the first status');
    check(!el('cues-1').querySelector('button') && el('sim-loop-1').hidden, 'live loop and cues are read-only');
    check(document.querySelectorAll('.onair.active').length === 2 && el('air-1').offsetHeight >= 36, 'ON AIR visibility');
    const withoutBounds = structuredClone(sample);
    Object.assign(withoutBounds.decks[0],{loopStart:null,loopEnd:null,loopBeats:null});
    render(withoutBounds);
    check(el('loop-1').textContent.includes('Boucle active'), 'immediate loop flag');
    const inferred = structuredClone(sample);
    Object.assign(inferred.decks[0],{loopInferred:true,unwrappedPosition:70000});
    render(structuredClone(inferred)); check(el('loop-1').textContent.includes('≈'), 'estimated bounds');
    el('direct-loops').click(); render(inferred);
    check(!el('loop-1').textContent.includes('≈') && state.decks[0].loopStart === null && state.decks[0].position === 70000, 'direct loop preference');
    el('direct-loops').click(); render(sample);
    const longTrack = structuredClone(sample);
    Object.assign(longTrack.decks[0],{title:'Long track title • Extended Club Remix — Live version'.repeat(4),
      artist:'Artist featuring another artist '.repeat(5),bpm:199.97,pitch:-11.45,key:'12A'});
    render(longTrack);
    // Reproduce a classic desktop scrollbar even on overlay-scrollbar systems.
    if (innerWidth === 940 && document.documentElement.clientWidth === innerWidth)
      document.body.style.marginRight = '17px';
    if (innerWidth === 1366) document.documentElement.style.setProperty('--numeric','monospace');
    const wave = el('wave-1');
    const gridHeight = wave.clientHeight;
    el('layout-rows').click();
    const rowsHeight = wave.clientHeight;
    if (innerWidth >= 940) {
      check(el('wave-1').getBoundingClientRect().top !== el('wave-2').getBoundingClientRect().top, 'bands layout');
      check(gridHeight > rowsHeight, 'grid must increase wave height');
    }
    el('layout-grid').click();
    if (innerWidth >= 940) check(el('wave-1').getBoundingClientRect().top === el('wave-2').getBoundingClientRect().top, 'grid layout');
    if (innerWidth >= 940) check(document.querySelectorAll('.deck')[3].getBoundingClientRect().bottom <= innerHeight+1, 'four decks fit');
    el('palette-open').click();
    check(el('palette-dialog').open, 'palette dialog');
    const colorSample = {duration:180000,samples:[[31,8,90,255]]};
    const canvas = el('overview-1');
    const pixel = () => {
      drawWave(canvas,colorSample,decks[0],0,false);
      return canvas.getContext('2d').getImageData(20,Math.floor(canvas.height/2),1,1).data.slice(0,3).join();
    };
    const original = pixel();
    document.querySelector('#palette-choices [value=fire]').click();
    check(pixel() !== original, 'palette cache not invalidated');
    const picker = document.querySelectorAll('#custom-colors input')[2];
    picker.value = '#ff00cc'; picker.dispatchEvent(new Event('input'));
    check(pixel() === '255,0,204' && new WavePalette().mode === 'custom','custom peak color and persistence');
    document.querySelector('#palette-choices [value=original]').click();
    check(pixel() === original, 'restore original colors');
    el('palette-dialog').close();
    el('zoom-in').click(); check(el('zoom-value').textContent !== '8 s', 'zoom');
    el('mixer-toggle').click();
    check(!document.querySelector('.mixer-row').hidden && el('mixer-status').textContent.includes('indisponible'), 'mixer live');
    const settle = () => new Promise(resolve => setTimeout(resolve, 55));
    await settle();
    const dimensions = mode => {
      const rows = [...document.querySelectorAll('.deck:not([hidden]) .mixer-row')].map(row => {
        const box = row.getBoundingClientRect();
        const children = [...row.querySelectorAll('.mixer-level,.mixer-eq,.mixer-fx')].map(child => {
          const rect = child.getBoundingClientRect();
          return [rect.left, rect.right];
        });
        return {left:box.left, right:box.right, children};
      });
      return {mode, wave:gridHeight, rowsHeight, width:innerWidth, scroll:document.documentElement.scrollWidth,
        deck4:document.querySelectorAll('.deck')[3].getBoundingClientRect().bottom, rows};
    };
    const checkGeometry = mode => {
      for (const [i, deck] of [...document.querySelectorAll('.deck:not([hidden])')].entries()) {
        const box = deck.getBoundingClientRect();
        const head = deck.querySelector('.deck-head').getBoundingClientRect();
        const header = [...deck.querySelector('.deck-head').children].map(node=>node.getBoundingClientRect());
        for (const [k,r] of header.entries()) for (const q of header.slice(k+1))
          check(r.right <= q.left+1 || q.right <= r.left+1 || r.bottom <= q.top+1 || q.bottom <= r.top+1, `${mode} header collision ${i+1}`);
        check(deck.querySelector('.wave-zoom').clientHeight >= 38, `${mode} wave too short`);
        check(deck.querySelector('.track-title').clientWidth >= 48, `${mode} title too narrow`);
        for (const selector of ['.deck-number', '.track-info', '.deck-data', '.position-display', '.deck-data .beat-strip', '.onair']) {
          const r = deck.querySelector(selector).getBoundingClientRect();
          check(r.top >= head.top - 1 && r.bottom <= head.bottom + 1 && r.left >= head.left - 1 && r.right <= head.right + 1, `${mode} deck ${i+1} ${selector} ${r.top.toFixed(1)}..${r.bottom.toFixed(1)} outside header ${head.top.toFixed(1)}..${head.bottom.toFixed(1)}`);
        }
        for (const selector of ['.mixer-level', '.mixer-fx', '.wave-overview', '.time-line']) {
          const rect = deck.querySelector(selector).getBoundingClientRect();
          check(rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1, `${mode} deck ${i+1} ${selector} vertical ${rect.top.toFixed(1)}..${rect.bottom.toFixed(1)} outside ${box.top.toFixed(1)}..${box.bottom.toFixed(1)}`);
        }
        const blocks = ['.wave-container', '.mixer-row', '.wave-overview', '.time-line'].map(sel => deck.querySelector(sel).getBoundingClientRect());
        for (let j=1; j<blocks.length; j++) check(blocks[j].top >= blocks[j-1].bottom - 1, `${mode} deck ${i+1} vertical overlap ${j}: ${blocks[j-1].bottom.toFixed(1)} / ${blocks[j].top.toFixed(1)}`);
      }
    };
    checkGeometry('live');
    const measurements = [dimensions('live')];
    el('mixer-demo').click(); await settle(); checkGeometry('demo'); measurements.push(dimensions('demo'));
    document.body.dataset.measurements = JSON.stringify(measurements);
    for (const m of measurements) {
      check(m.scroll <= m.width + 1, `${m.mode} overflow ${m.scroll}/${m.width}`);
      for (const row of m.rows) for (const [left, right] of row.children)
        check(left >= row.left - 1 && right <= row.right + 1,
          `${m.mode} mixer child overflow ${left},${right} outside ${row.left},${row.right}`);
    }
    check(window.fixturePosts === 0, 'demo sent POST');
    check(el('mixer-status').textContent.includes('fictives') && document.querySelector('.mixer-value').textContent.includes('dBFS'), 'mixer demo');
    el('mixer-toggle').click(); check(document.querySelector('.mixer-row').hidden, 'mixer close');
    el('routing-open').click(); check(el('routing-dialog').open, 'routing dialog'); el('routing-dialog').close();
    el('network-open').click(); check(el('network-dialog').open && el('network-rows').children.length === 4, 'network dialog'); el('network-dialog').close();
    el('zoom-in').focus(); check(document.activeElement === el('zoom-in'), 'keyboard focus');
    render(sample);
    const lost = structuredClone(sample); lost.decks[0].statusAvailable = false; lost.decks[0].title = null;
    render(lost); check(!el('air-1').classList.contains('active'), 'stale on-air'); check(el('title-1').textContent === 'Track 1', 'dropout retention');
    render(sample); check(el('badge-1').textContent === 'Master', 'reconnection');
    const currentFetch = window.fetch; window.fetch = async () => { throw new Error('offline'); };
    await poll(); check(el('connection').textContent === 'Connexion perdue' && el('output-indicator').textContent === 'Connexion perdue', 'server loss');
    check(!el('network-open').textContent.includes('stable') && !el('network-summary').textContent.includes('Signal reçu')
      && el('network-rows').children.length < 4, 'stale network diagnostic after server loss');
    window.fetch = currentFetch; render(sample); check(el('connection').textContent === 'XDJ-AZ connecté', 'server recovery');
    check(el('network-open').textContent.includes('stable') && el('network-rows').children.length === 4, 'network diagnostic did not recover');
    await new Promise(resolve => setTimeout(resolve, 100));
    check(el('wave-1').width > 0 && el('overview-4').width > 0, 'wave canvases');
    check(document.documentElement.scrollWidth <= innerWidth + 1, `horizontal overflow ${document.documentElement.scrollWidth}/${innerWidth}`);
    const visibleDecks = () => [...document.querySelectorAll('[data-deck]:not([hidden])')].map(b => b.dataset.deck).join();
    check(visibleDecks() === '1,2,3,4', 'AZ switches');
    const cdjs = {...sample, sourceGeneration:'cdjs', selectedDeck:6, decks:Array.from({length:6}, (_, i) => ({
      ...decks[i%4], number:i+1, sourcePlayer:i+1, model:i%2 ? 'CDJ-3000X' : 'CDJ-3000', address:'192.0.2.'+(i+1),
      master:i===5, title:'CDJ '+(i+1), sourceGeneration:'deck-'+i
    }))};
    render(cdjs);
    await settle();
    check(visibleDecks() === '1,2,3,4,5,6' && el('connection').textContent.includes('6 CDJ'), 'six CDJs');
    if (innerWidth >= 940) {
      check(el('title-6').closest('.deck').getBoundingClientRect().bottom <= innerHeight+1, 'six CDJs fit');
      check(el('wave-6').clientHeight >= 38, 'sixth wave too short');
    }
    check(el('network-rows').textContent.includes('CDJ-3000X') && el('network-rows').textContent.includes('192.0.2.6'), 'player identity');
    check(el('badge-6').textContent === 'Master' && el('master-label').textContent.includes('Deck 6'), 'sixth master');
    check(el('loop-1').textContent.includes('CDJ') && !el('loop-1').textContent.includes('AZ'), 'CDJ loop');
    el('deck-select').value = '6'; check(el('deck-select').value === '6', 'sixth routing option');
    el('mixer-toggle').click(); el('mixer-demo').click(); await settle();
    checkGeometry('six players');
    check(document.documentElement.scrollWidth <= innerWidth + 1, 'six player horizontal overflow');
    el('mixer-toggle').click();
    const pair = structuredClone(cdjs);
    for (const deck of pair.decks.slice(1,5)) Object.assign(deck, {model:null,online:false,statusAvailable:false,sourceGeneration:'gone'});
    render(pair);
    check(visibleDecks() === '1,6' && !el('title-6').closest('.deck').hidden, 'non-contiguous player numbers');
    Object.assign(pair.decks[5], {model:null,online:false,statusAvailable:false,conflict:true,sourceGeneration:'conflict',title:null});
    render(pair);
    check(!el('notice').hidden && el('notice').textContent.includes('(6)') && el('network-open').textContent.includes('conflit'), 'player number conflict');
    render(sample);
    check(visibleDecks() === '1,2,3,4' && el('title-6').closest('.deck').hidden && el('notice').hidden, 'AZ restored');

    // Live inputs. Nothing is shown or requested until something is configured.
    const inputCalls = [];
    const piCalls = [];
    const piPeer = {address:'192.0.2.23', code:'ABCD-1234-EF00-5801', fingerprint:'ab'.repeat(32)};
    const piBase = {adapters:[{id:'en0', label:'Ethernet · 192.0.2.7'}], adapter:'', searching:false, saved:false,
      peers:[], connected:false, error:'', meters:null};
    let piReply = piBase;
    let inputReply = {ok:true, body:{ports:[{id:'a',name:'Machine <b>',description:'USB'},{id:'b',name:'Xone',description:'Xone'}], clock:'a', xone:'gone', error:''}};
    const liveFetch = window.fetch;
    window.fetch = (url, options) => {
      if (url === '/api/pi') {
        piCalls.push(options.body ? JSON.parse(options.body) : null);
        const reply = piReply;
        return Promise.resolve({ok:!!reply, status:reply ? 200 : 409, json:async () => reply || {error:'Manuel'}});
      }
      if (url !== '/api/inputs') return liveFetch(url, options);
      inputCalls.push(options);
      return Promise.resolve({ok:inputReply.ok, json:async () => inputReply.body});
    };
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));
    const source = (id, kind, extra) => ({id, kind, label:id, sessionId:id+':1', origin:'direct', fresh:true, ageMs:40,
      bpm:null, phase:null, transport:'unknown', controls:null, ...extra});
    const controls = {fader1:0, fader2:64, fader3:null, fader4:127, crossfader:null,
      notes:{0:127,1:0,10:127,13:127,17:0,21:127,36:127,41:127,51:127}};
    const live = {...sample, bridge:null, inputError:'', captureRemaining:0, sources:[
      source('cdj:1','cdj',{bpm:150,transport:'playing'}),
      source('midi:live','midi',{label:'Horloge MIDI',bpm:128,phase:.5,transport:'stopped'}),
      source('xone','mixer',{label:'Xone:96',controls})]};
    render(sample);
    check(el('live-inputs').hidden && el('inputs-open').hidden, 'panel without configuration');
    render({...live, captureRemaining:null});
    const inputCard = id => document.querySelector(`[data-input="${id}"]`);
    const fader = name => inputCard('xone').querySelector(`[data-control=${name}] b`).textContent;
    const channel = n => inputCard('xone').querySelector(`[data-channel="${n}"]`);
    const note = n => channel(n).parentElement.querySelector('small').textContent;
    check(!el('live-inputs').hidden && el('inputs-open').hidden, 'LAN read-only view');
    el('inputs-open').click(); await tick();
    el('pi-open').click(); await tick();
    check(el('pi-tabs').hidden && el('pi-panel').hidden && piCalls.length === 0, 'LAN access to Pi settings');
    check(inputCalls.length === 0, 'LAN or implicit input request');
    render(live);
    check(!el('inputs-open').hidden && inputCalls.length === 0, 'local access without automatic request');
    check(inputCard('midi:live').textContent.includes('128.0') && inputCard('midi:live').textContent.includes('Arrêtée')
      && inputCard('midi:live').textContent.includes('40 ms'), 'MIDI source');
    check(fader('fader1') === '0 / 127' && fader('fader3') === 'Inconnu' && fader('crossfader') === 'Inconnu', 'zero and unknown faders');
    const xoneNotes = inputCard('xone').querySelector('.xone-notes');
    xoneNotes.open = true;
    for (const label of ['CUE 1', 'Filtre 1', 'HPF ON', 'Actif OFF', '1 · Line', 'A · Mic', 'B · RTN', 'Casque 2 · LR',
                          '2 · OFF', '3 · —'])
      check(xoneNotes.textContent.includes(label), 'missing Xone control ' + label);
    check(xoneNotes.scrollWidth <= xoneNotes.clientWidth + 1, 'Xone selector overflow');
    render(live);
    check(inputCard('xone').querySelector('.xone-notes').open, 'Xone details collapsed during refresh');
    xoneNotes.open = false;
    const assign = (n, id) => { channel(n).value = id; channel(n).dispatchEvent(new Event('change')); };
    assign(1, 'cdj:1'); assign(2, 'midi:live'); render(live);
    check(channel(1).value === 'cdj:1' && note(1) === '150.0 BPM' && channel(2).value === 'midi:live', 'manual mapping');

    const link = source('link:session','link',{label:'Ableton Link', peers:2, bpm:136, phase:.25});
    const withLink = {...live, sources:[...live.sources, link]};
    const linkState = (changes) => render({...live, sources:[...live.sources, {...link, ...changes}]});
    const linkCard = () => inputCard(link.id);
    const cleared = (card, status) => check(card.querySelector('.source-signal').textContent === status
      && card.querySelector('.source-bpm').textContent === '—'
      && card.querySelector('.source-phase').classList.contains('unknown')
      && card.querySelector('.source-phase i').style.transform === 'scaleX(0)'
      && !card.querySelector('.playing') && card.textContent.includes('Transport inconnu'), 'stale Link values on ' + status);
    render({...sample, sources:[link]});
    check(!el('live-inputs').hidden && el('inputs-open').hidden && el('live-sources').children.length === 1,
      'standalone Link missing from read-only view');
    render(withLink);
    check(linkCard().textContent.includes('Ableton Link · Local') && !linkCard().textContent.includes('USB')
      && linkCard().textContent.includes('Session partagée') && linkCard().textContent.includes('2 participants')
      && linkCard().textContent.includes('136.0') && linkCard().textContent.includes('Transport inconnu')
      && linkCard().querySelector('.source-phase i').style.transform === 'scaleX(0.25)', 'Link clock without transport');
    check(!linkCard().querySelector('button, input, select') && !channel(1).querySelector('option[value="link:session"]')
      && note(1) === '150.0 BPM' && note(2) === '128.0 BPM' && fader('fader2') === '64 / 127'
      && el('master-bpm').textContent === '120.0' && visibleDecks() === '1,2,3,4', 'Link affected routing or mixer');
    linkState({peers:1,transport:'playing',phase:0});
    check(linkCard().querySelector('.source-signal').textContent === '1 participant' && linkCard().querySelector('.playing')
      && !linkCard().querySelector('.source-phase').classList.contains('unknown'), 'explicit Link play or phase zero');
    for (const fresh of [true,false]) {
      linkState({peers:0, fresh, transport:'playing'});
      cleared(linkCard(), 'Aucun participant');
      check(!el('live-lost').textContent && !linkCard().classList.contains('lost'), 'empty session flagged as lost');
    }
    linkState({peers:undefined, fresh:false, ageMs:null});
    cleared(linkCard(), 'Service indisponible');
    check(el('live-lost').textContent === '1 signal perdu', 'Link service loss missing');
    linkState({fresh:false,transport:'playing'});
    cleared(linkCard(), 'Service indisponible');
    linkState({transport:'stopped',bpm:142});
    check(linkCard().textContent.includes('142.0') && linkCard().textContent.includes('Arrêtée')
      && !el('live-lost').textContent, 'Link recovery');
    linkState({sessionId:'new', phase:null, bpm:123});
    check(linkCard().textContent.includes('123.0') && linkCard().textContent.includes('Transport inconnu')
      && linkCard().querySelector('.source-phase').classList.contains('unknown'), 'previous Link session retained');
    render(live); check(!linkCard(), 'disabled Link retained');
    const without = {...live, sources:live.sources.slice(1)};
    render(without); check(channel(1).value === 'cdj:1' && note(1) === 'Source absente', 'absent source kept');
    const replaced = {...live, sources:[{...live.sources[0], sessionId:'cdj:1:2'}, ...live.sources.slice(1)]};
    render(replaced); check(channel(1).value === '' && note(1).includes('remplacé') && channel(2).value === 'midi:live', 'replaced player remapped');
    render(live); check(channel(1).value === '', 'mapping restored after replacement');
    render({...live, sources:[...live.sources.slice(0,2), {...live.sources[2], sessionId:'xone:2'}]});
    check(channel(2).value === '', 'mapping kept on a replaced mixer');
    render(live); assign(1, 'cdj:1');
    const remote = {...live, bridge:{id:'pi-1',connected:true,ageMs:20,rttMs:7,error:''},
      sources:live.sources.map(x => x.kind === 'cdj' ? x : {...x, id:'pi-1/'+x.id, origin:'bridge'})};
    const piLink = {...link, id:'bridge:pi-1:link:session', origin:'bridge', transport:'playing', bpm:124};
    const both = {...withLink, bridge:remote.bridge, sources:[...withLink.sources,piLink]};
    render(both);
    check(inputCard(piLink.id).textContent.includes('Ableton Link · Pi') && inputCard(piLink.id).textContent.includes('124.0')
      && !channel(1).textContent.includes('Ableton Link') && linkCard().textContent.includes('136.0'), 'local and Pi Link');
    render({...both,bridge:{...both.bridge,connected:false}});
    cleared(inputCard(piLink.id), 'Liaison perdue');
    check(linkCard().textContent.includes('136.0'), 'Pi loss cleared local Link');
    render({...both,bridge:{...both.bridge,id:'pi-2'}});
    cleared(inputCard(piLink.id), 'Liaison perdue');
    render(both); check(inputCard(piLink.id).querySelector('.playing'), 'Pi Link recovery');
    render(remote);
    check(!inputCard(piLink.id) && !linkCard(), 'removed Link retained');
    check(el('bridge-status').textContent.includes('RTT 7 ms') && inputCard('pi-1/midi:live').textContent.includes('Pi'), 'bridge link');
    check(inputCard('pi-1/xone').textContent.includes('HPF ON'), 'Pi Xone notes missing');
    render({...remote, bridge:{...remote.bridge, connected:false, error:'Délai dépassé'}});
    check(el('bridge-status').textContent.includes('perdue') && !el('bridge-status').textContent.includes('RTT')
      && inputCard('pi-1/midi:live').querySelector('.source-bpm').textContent === '—'
      && inputCard('pi-1/xone').querySelector('[data-control=fader2] b').textContent === 'Inconnu', 'bridge loss');
    check(!inputCard('pi-1/xone').textContent.includes('HPF ON') && inputCard('pi-1/xone').textContent.includes('HPF —'),
      'stale Xone controls after loss');
    render({...remote, bridge:{...remote.bridge, connected:false}, sources:[]});
    check(!inputCard('pi-1/xone') && el('bridge-status').textContent.includes('perdue'), 'lost bridge kept old card');
    render({...remote, sources:remote.sources.map(x => x.origin !== 'bridge' ? x : ({...x, sessionId:'reconnect', fresh:false, ageMs:null, portLost:true}))});
    check(inputCard('pi-1/midi:live').textContent.includes('Port perdu'), 'unplug before first MIDI event');
    render({...live, sources:[], inputError:'Port perdu'});
    check(!el('live-inputs').hidden && el('input-error').textContent === 'Port perdu' && !el('live-sources').children.length, 'input error');

    for (const inputs of [live, both, withLink]) {
      render(inputs); await settle(); sizeDecks();
      check(document.documentElement.scrollWidth <= innerWidth + 1, `live inputs overflow ${document.documentElement.scrollWidth}/${innerWidth}`);
      for (const node of document.querySelectorAll('.live-source, .live-control'))
        check(node.scrollWidth <= node.clientWidth + 1, 'live input clipping ' + node.className);
      check(el('wave-1').clientHeight >= 38, 'wave too short with live inputs');
      if (innerWidth >= 940 && innerHeight >= 720)
        check(document.querySelectorAll('.deck')[3].getBoundingClientRect().bottom <= innerHeight+1, 'four decks fit with live inputs');
    }

    el('inputs-open').click(); await tick(); await tick();
    const body = () => inputCalls.at(-1)?.body;
    const apply = async () => { el('inputs-form').dispatchEvent(new Event('submit', {cancelable:true})); await tick(); await tick(); };
    check(el('inputs-dialog').open && inputCalls.length === 1 && !inputCalls[0].method, 'ports listed on demand');
    check(el('input-clock').value === 'a' && el('input-clock').selectedOptions[0].textContent === 'Machine <b> · USB', 'configured port');
    check(el('input-xone').selectedOptions[0].textContent.includes('indisponible'), 'lost port not flagged');
    await apply(); check(inputCalls.length === 1, 'unavailable port posted');
    el('input-xone').value = ''; inputReply = {ok:false, body:{error:'Port occupé'}};
    await apply();
    check(body() === '{"clock":"a","xone":""}' && inputCalls.at(-1).method === 'POST'
      && inputCalls.at(-1).headers['Content-Type'] === 'application/json', 'input POST');
    check(el('inputs-message').textContent === 'Port occupé' && !el('inputs-apply').disabled, 'input error reply');
    inputReply = {ok:true, body:{ports:[], clock:'', xone:'', error:''}};
    el('input-clock').value = ''; await apply();
    check(body() === '{"clock":"","xone":""}' && el('inputs-message').textContent === 'Entrées appliquées.', 'disable inputs');
    el('inputs-refresh').click(); await tick(); await tick();
    check(!inputCalls.at(-1).method, 'refresh');
    check(window.fixturePosts === 0, 'inputs changed output settings');

    check(!el('pi-tabs').hidden && !piCalls.length, 'unexpected Pi API call');
    const piClick = async node => { node.click(); await tick(); await tick(); };
    await piClick(el('pi-open'));
    check(!el('pi-panel').hidden && el('inputs-form').hidden && el('pi-search').disabled
      && piCalls.length === 1 && piCalls[0] === null, 'opening Pi tab must not initiate discovery');
    el('pi-adapter').value = 'en0';
    el('pi-adapter').dispatchEvent(new Event('change'));
    piReply = {...piBase, adapter:'en0', searching:true, peers:[piPeer]};
    await piClick(el('pi-search'));
    const piCard = () => el('pi-peers').firstElementChild;
    check(piCalls[1]?.action === 'search' && piCalls[1].adapter === 'en0' && piCard().textContent.includes(piPeer.code)
      && piCard().querySelector('button').disabled, 'Pi search and explicit code verification');
    piCard().querySelector('details').open = true;
    check(el('inputs-dialog').scrollWidth <= el('inputs-dialog').clientWidth + 1, 'Pi certificate overflow');
    piCard().querySelector('input').click();
    const measured = {id:'mix', left:-4, right:-3, rms:-3.5, low:-12, mid:-8, high:-15, peak:-1.2, alert:true};
    piReply = {...piReply, saved:true, connected:true, searching:false, meters:{state:'live', threshold:-3, channels:[measured]}};
    await piClick(piCard().querySelector('button'));
    check(piCalls[2]?.action === 'pair' && piCalls[2].fingerprint === piPeer.fingerprint && el('pi-discovery').hidden,
      'Pi approval must pin the selected fingerprint');
    check(el('pi-levels').textContent.includes('USB 11/12') && el('pi-levels').textContent.includes('Alerte')
      && el('pi-levels').textContent.includes('-1,2') && piCard().querySelector('button').disabled,
      'Pi meters or forget confirmation');
    piReply = {...piReply, connected:false, meters:null};
    await new Promise(resolve => setTimeout(resolve, 300));
    check(!el('pi-levels').children.length && el('pi-audio').hidden && el('pi-status').textContent === 'Hors ligne',
      'Pi meters retained after disconnect');
    piCard().querySelector('input').click();
    piReply = piBase;
    await piClick(piCard().querySelector('button'));
    check(piCalls.at(-1)?.action === 'forget' && piCalls.at(-1).fingerprint === piPeer.fingerprint, 'forget wrong Pi');
    await piClick(el('pi-local'));
    piReply = null;
    await piClick(el('pi-open'));
    check(el('pi-status').textContent.includes('manuelle') && el('pi-discovery').hidden, 'manual configuration conflict');
    await piClick(el('pi-local'));

    window.fetch = async () => { throw new Error('offline'); };
    await poll();
    check(el('live-inputs').hidden && !el('live-sources').children.length && el('inputs-open').hidden
      && !el('inputs-dialog').open && !el('input-clock').options.length, 'ghost inputs after server loss');
    window.fetch = liveFetch; render(live);
    check(channel(1).value === 'cdj:1', 'mapping lost on same session');
    render(sample); check(el('live-inputs').hidden, 'panel left after unconfiguration');

    const base = {...live, referenceId:'cdj:1', lightReference:{id:'',sessionId:'',active:true,locked:false,revision:7},
      sources:live.sources.map(x => x.kind === 'midi' ? {...x, transport:'playing'} : x)};
    render({...base, captureRemaining:null}); regie('open').click();
    const choose = () => regieCard('midi:live').querySelector('button');
    check(el('seq-open').hidden && !el('local-file'), 'remote transport exposed');
    check(regie('dialog').open && regie('lock').hidden && choose().hidden, 'remote comparison must be read only');
    check(regieCard('xone').querySelector('[data-channel="1"]').value === 'cdj:1', 'preserve Xone channel association');
    const phased = () => ({...base, sources:base.sources.map(x => x.kind === 'cdj' ? {...x, phase:.8} : x)});
    render(phased());
    check(regie('pulses').firstElementChild.textContent !== '—', 'missing fresh projection');
    await new Promise(resolve => setTimeout(resolve, 150));
    check(regie('pulses').firstElementChild.textContent === '—', 'expired pulse retained');
    render(phased(), performance.now() - 300);
    check(!regie('pulses').classList.contains('available'), 'slow HTTP response restored old forecast');
    const changes = [];
    let conflict = false;
    window.fetch = async (url, options) => {
      if (url !== '/api/reference') return liveFetch(url, options);
      changes.push(options);
      const change = JSON.parse(options.body);
      const result = {...base, selectedDeck:0, referenceId:change.id, outputBpm:128,
        lightReference:{...change,revision:change.revision+1,active:true}};
      return {ok:!conflict, status:conflict ? 409 : 200, json:async () => conflict ? {error:'Révision périmée'} : result};
    };
    render(base); choose().click();
    check(regie('confirm-dialog').open && !changes.length, 'implicit reference POST');
    render({...base, sources:base.sources.map(x => ({...x, sessionId:'other'}))});
    check(!regie('confirm-dialog').open && !changes.length, 'obsolete confirmation');
    render(base); choose().click(); regie('confirm').click(); await tick();
    const transfer = JSON.parse(changes[0].body);
    check(changes.length === 1 && changes[0].method === 'POST' && transfer.id === 'midi:live'
      && transfer.sessionId === 'midi:live:1' && transfer.revision === 7 && transfer.locked === false, 'transfer request');
    check(regie('bpm').textContent === '128.0' && el('deck-select').disabled, 'explicit reference');
    conflict = true;
    regie('lock').click(); regie('confirm').click(); await tick();
    check(changes.length === 2 && JSON.parse(changes[1].body).locked && regie('message').textContent.includes('périmée')
      && regie('lock').textContent === 'Verrouiller', 'conflict must not lock');
    window.fetch = async () => { throw new Error('offline'); };
    await poll();
    check(!regie('sources').children.length && regie('bpm').textContent === '—' && regie('lock').hidden, 'stale reference after loss');
    regie('close').click();
    window.fetch = liveFetch;
  } catch (error) { failures.push(error.stack || String(error)); }
  document.body.dataset.browserCheck = failures.length ? `FAIL: ${failures.join('; ')}` : 'PASS';
  if (window.parent !== window) window.parent.postMessage({result:document.body.dataset.browserCheck, measurements:document.body.dataset.measurements}, '*');
})();
