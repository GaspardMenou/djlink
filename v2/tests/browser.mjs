import { testTablet } from './tablet.mjs';
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server.ts';

const directory = await mkdtemp(join(tmpdir(), 'djlink-v2-'));
const browser = await chromium.launch(
  process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: process.platform === 'win32' ? 'msedge' : 'chrome' }
);
const srv = await startServer({ port: 0, directory });
const errors = [];
const nav = (page, name) => page.getByRole('link', { name, exact: true }).click();
const button = (page, name) => page.getByRole('button', { name, exact: true });
const capture = async (page, name) => {
  if (process.env.DJLINK_SCREENSHOTS)
    await page.screenshot({ path: join(process.env.DJLINK_SCREENSHOTS, name + '.png') });
};
async function open() {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  page.setDefaultTimeout(5000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (!r.url().startsWith(srv.url + '/') && !r.url().startsWith('data:font/')) errors.push(r.url());
  });
  await page.goto(srv.url);
  await page.locator('.strip .wave canvas').last().waitFor();
  return page;
}
try {
  const a = await open(),
    b = await open();
  assert.deepEqual(await a.locator('header a').allTextContents(), [
    'Mix',
    'Cabine',
    'Mon écran',
    'Configuration',
  ]);
  assert.equal(await a.locator('header button, header select').count(), 0);
  await nav(a, 'Configuration');
  await button(a, 'Piloter la simulation').click();
  await nav(b, 'Configuration');
  await button(b, 'Lecture seule').waitFor();
  await nav(a, 'Mix');
  await nav(b, 'Mix');
  assert.ok(await button(b, 'Pause 1').isDisabled());
  await a.waitForFunction(() =>
    [...document.querySelectorAll('.wave canvas')].every((c) => c.width > 500 && c.height > 80)
  );
  await a.evaluate(() => document.fonts.ready);
  await capture(a, 'mix');
  const channel = (p, id) => p.getByRole('article', { name: 'Platine ' + id });
  await channel(a, 1).getByText('ON AIR', { exact: true }).waitFor();
  await channel(a, 2).getByText('OFF AIR', { exact: true }).waitFor();
  await channel(a, 4).getByText('AIR ?', { exact: true }).waitFor();
  const fader = (page, id) => channel(page, id).getByRole('meter', { name: 'Fader de voie ' + id });
  const expectPosition = async (page, id, value) => {
    if (value === null) return fader(page, id).waitFor({ state: 'detached' });
    await channel(page, id)
      .locator('.wave .fader[aria-valuenow="' + value + '"]')
      .waitFor();
    assert.equal(await fader(page, id).innerText(), '');
    assert.ok(
      await fader(page, id).evaluate((el) => {
        const rail = el.getBoundingClientRect(),
          bar = el.firstElementChild.getBoundingClientRect();
        const wave = el.parentElement.querySelector('canvas').getBoundingClientRect();
        return (
          Math.abs(wave.right - rail.left) < 1 &&
          Math.abs(rail.bottom - bar.bottom) < 1 &&
          Math.abs(bar.height - (rail.height * Number(el.ariaValueNow)) / 127) < 1 &&
          getComputedStyle(el).pointerEvents === 'none' &&
          el.tabIndex < 0
        );
      })
    );
  };
  await expectPosition(a, 1, 119);
  await expectPosition(a, 2, 38);
  await expectPosition(a, 3, 0);
  await expectPosition(a, 4, null);
  assert.equal(await a.locator('.identity .fader').count(), 0);
  const colors = a.getByRole('combobox', { name: 'Couleurs des ondes' });
  const position = a.getByRole('combobox', { name: 'Position des infos' });
  await nav(a, 'Configuration');
  await colors.selectOption('contrast');
  await nav(a, 'Mix');
  await capture(a, 'contrast');
  await nav(a, 'Configuration');
  await colors.selectOption('rgb');
  await position.selectOption('below');
  await nav(a, 'Mix');
  const isAbove = () =>
    channel(a, 1).evaluate(
      (el) =>
        el.querySelector('.identity').getBoundingClientRect().top <
        el.querySelector('.wave').getBoundingClientRect().top
    );
  assert.equal(await isAbove(), false);
  await capture(a, 'rgb');
  await nav(a, 'Configuration');
  await colors.selectOption('3band');
  await position.selectOption('above');
  await nav(a, 'Mix');
  assert.equal(await isAbove(), true);
  const expectZoom = (page, seconds, count = 4) =>
    page.waitForFunction(
      ({ seconds, count }) => {
        const waves = [...document.querySelectorAll('.wave')];
        return waves.length === count && waves.every((wave) => wave.dataset.span === seconds.toFixed(3));
      },
      { seconds, count }
    );
  const wave = (id) => channel(a, id).locator('.wave canvas');
  await expectZoom(a, 8);
  await wave(3).hover();
  await a.mouse.wheel(0, -100);
  await a.waitForFunction(() => Number(document.querySelectorAll('.wave')[2].dataset.span) < 7);
  const spans = await a.locator('.wave').evaluateAll((nodes) => nodes.map((n) => n.dataset.span));
  assert.equal(new Set(spans).size, 1);
  await expectZoom(a, 8 * Math.exp(-0.25));
  await expectZoom(b, 8);
  // Deck 4 has no fader. Its keyboard input still controls the entire display.
  await wave(4).press('-');
  await expectZoom(a, 8);
  await wave(2).press('+');
  await expectZoom(a, 8 * Math.exp(-0.25));
  await wave(1).dblclick();
  await expectZoom(a, 8);

  const rail = a.locator('.loopRail');
  await rail.getByText('IN', { exact: true }).waitFor();
  await rail.getByText('OUT', { exact: true }).waitFor();
  await rail.getByText('4 temps').waitFor();
  assert.equal(
    await a
      .locator('.loopTag')
      .innerText()
      .then((s) => /\d+:\d+/.test(s)),
    false
  );
  await a.keyboard.press('s');
  await a.locator('.stage').waitFor();
  assert.ok(await button(a, 'Pause 1').isHidden());
  assert.ok(await button(a, 'Sortir').isHidden());
  await rail.getByText('OUT', { exact: true }).waitFor();
  await a.waitForFunction(() =>
    [...document.querySelectorAll('.wave canvas')].every((c) => {
      const row = c.getContext('2d').getImageData(0, Math.floor(c.height / 2), c.width, 1).data;
      return row.some((value, i) => i % 4 === 2 && value > 180);
    })
  );
  await expectPosition(a, 2, 38);
  await capture(a, 'stage');
  await a.keyboard.press('Escape');
  await a.locator('.stage').waitFor({ state: 'detached' });
  const deck = (page) => page.getByRole('article', { name: 'Platine 2' });
  // Detect long coloured posts without counting the light grey playhead or the peaks.
  const markers = () =>
    deck(a)
      .locator('.wave canvas')
      .first()
      .evaluate((canvas) => {
        const w = canvas.width,
          h = canvas.height;
        const pixels = canvas.getContext('2d').getImageData(0, 0, w, h).data;
        const columns = [];
        for (let x = 0; x < w; x++) {
          let length = 0;
          for (let y = 0; y < h; y++) {
            const i = 4 * (y * w + x);
            // The amber loop boundary is distinct from the orange midrange and cue marks.
            if (pixels[i] === 255 && pixels[i + 1] === 210 && pixels[i + 2] === 63) length++;
          }
          if (length > h * 0.55) columns.push(x);
        }
        return [columns.at(0), columns.at(-1)];
      });
  // A fader crops the canvas, but time still maps to the full row width.
  const rowWidth = await deck(a)
    .locator('.wave')
    .evaluate((el) => el.getBoundingClientRect().width);
  const checkScale = (posts, beats, seconds) => {
    // At 200 BPM each beat lasts 300 ms. The two 3px markers add 2px to their centre distance.
    assert.equal(posts[1] - posts[0] - 2, Math.round((rowWidth * 0.3 * beats) / seconds));
  };
  checkScale(await markers(), 4, 8);
  await button(deck(a), '¼').click();
  await deck(b).getByText('¼ temps').waitFor();
  await deck(a).getByText('¼ temps').waitFor();
  await a.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  const first = await markers();
  checkScale(first, 0.25, 8);
  await capture(a, 'quarter');
  await a.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  const second = await markers();
  assert.ok(
    second.every((v, i) => Math.abs(v - first[i]) <= 3),
    JSON.stringify({ first, second })
  );
  await deck(a).locator('.wave').hover();
  await a.mouse.wheel(0, -150);
  const closer = 8 * Math.exp(-150 / 400);
  await expectZoom(a, closer);
  checkScale(await markers(), 0.25, closer);
  await expectZoom(b, 8);
  await button(deck(a), '?').click();
  await deck(b).getByText('Boucle active').waitFor();
  await deck(a).getByText('Boucle active').waitFor();
  await a.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  assert.deepEqual(await markers(), [undefined, undefined]);
  assert.equal(await rail.locator('.in, .out').count(), 0);
  await capture(a, 'unknown');
  await button(rail, 'Sortir').click();
  await deck(b).locator('.loopTag').waitFor({ state: 'detached' });
  await button(deck(a), '1').click();
  await deck(b).getByText('1 temps').waitFor();
  await button(deck(a), 'D').click();
  await deck(b).locator('.loopTag').waitFor({ state: 'detached' });
  await button(deck(a), '4').click();
  await deck(b).getByText('4 temps').waitFor();
  for (const [width, height] of [
    [1280, 720],
    [1024, 768],
    [820, 960],
    [768, 1024],
    [390, 844],
    [320, 720],
  ]) {
    await a.setViewportSize({ width, height });
    await a.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    if (width === 390) await capture(a, 'mobile');
    assert.ok(
      await a.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('.controls,.transport,.identity')].every(
            (el) => el.scrollWidth <= el.clientWidth + 1
          )
      ),
      'débordement ' + width
    );
  }
  // A maximally magnified loop must still leave the exit target fully on a phone.
  await a.emulateMedia({ reducedMotion: 'reduce' });
  const looping = deck(a).locator('.wave canvas');
  for (let i = 0; i < 20; i++) await looping.press('+');
  await a.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  assert.ok(await button(deck(a), 'Sortir').evaluate((el) => el.getBoundingClientRect().right <= innerWidth));
  await expectZoom(a, 0.1);
  // At this zoom a quarter beat fills 75% of the row. OUT must clear the fader.
  await a.setViewportSize({ width: 1366, height: 768 });
  await button(deck(a), '¼').click();
  await deck(a).getByText('¼ temps').waitFor();
  await a.waitForFunction(
    (width) => document.querySelector('.loopRail')?.getBoundingClientRect().width === width,
    Math.round(rowWidth * 0.75)
  );
  assert.ok(
    await rail.locator('.out').evaluate((out) => {
      const fader = out.closest('.wave').querySelector('.fader');
      return out.getBoundingClientRect().right <= fader.getBoundingClientRect().left;
    })
  );
  checkScale(await markers(), 0.25, 0.1);
  await looping.press('0');
  await expectZoom(a, 8);
  await button(deck(a), '4').click();
  await deck(b).getByText('4 temps').waitFor();
  // Changing a simulated channel on A updates the listening console on B.
  await nav(b, 'Cabine');
  await nav(a, 'Configuration');
  await button(a, 'Mixeur et entrées').click();
  await a.getByLabel('Fader 2', { exact: true }).press('Home');
  await b.locator('.console [role=meter][aria-label="Fader de voie 2"][aria-valuenow="0"]').waitFor();
  await a.getByLabel('Fader 2', { exact: true }).press('End');
  await b.locator('.console [role=meter][aria-label="Fader de voie 2"][aria-valuenow="127"]').waitFor();
  assert.equal(await b.locator('.player').count(), 4);
  assert.equal(await b.locator('.console .travel').count(), 3);
  assert.equal(await b.locator('.console button').count(), 0);
  await capture(b, 'cabine');
  await nav(a, 'Cabine');
  const fader2 = a.getByRole('slider', { name: 'Fader de voie 2' });
  await fader2.waitFor();
  assert.equal(await b.locator('.console input[type=range]:enabled').count(), 0);
  assert.equal(await a.locator('.platter').count(), 0);
  const area = await fader2.boundingBox();
  await a.mouse.move(area.x + area.width / 2, area.y + 16);
  await a.mouse.down();
  await a.mouse.move(area.x + area.width / 2, area.y + area.height / 2, { steps: 5 });
  const meter2 = b.getByRole('meter', { name: 'Fader de voie 2' });
  await b.waitForFunction(
    () => Math.abs(Number(document.querySelector('[aria-label="Fader de voie 2"]').ariaValueNow) - 64) < 3
  );
  await a.mouse.up();
  await fader2.press('Home');
  await b.locator('.console [role=meter][aria-label="Fader de voie 2"][aria-valuenow="0"]').waitFor();
  await fader2.press('ArrowUp');
  await b.locator('.console [role=meter][aria-label="Fader de voie 2"][aria-valuenow="1"]').waitFor();
  assert.ok(
    await meter2.evaluate((el) => el.closest('.channel').querySelector('.air').textContent === 'OFF AIR')
  );
  await button(a, 'Passer en lecture seule').click();
  await button(a, 'Activer les faders').waitFor();
  await button(a, 'Activer les faders').click();
  await fader2.waitFor();
  await fader2.press('End');
  await b.locator('.console [role=meter][aria-label="Fader de voie 2"][aria-valuenow="127"]').waitFor();
  await nav(a, 'Mon écran');
  await nav(b, 'Mon écran');
  await button(a, 'Personnaliser').click();
  const startDrag = async (handle) => {
    const box = await handle.boundingBox();
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await a.mouse.move(x, y);
    await a.mouse.down();
    return { x, y };
  };
  const top = (tile) => tile.evaluate((e) => e.getBoundingClientRect().top);
  const widthOf = (tile) => tile.evaluate((e) => e.getBoundingClientRect().width);
  const waves = a.locator('.tile[data-kind=wave]');
  const y1 = await top(waves.first()),
    y2 = await top(waves.last());
  const grip = await startDrag(button(a, 'Déplacer Forme d’onde 1'));
  await a.mouse.move(grip.x, grip.y + y2 - y1, { steps: 8 });
  // Assert before pointerup. Both waves have already moved, the second display has not.
  assert.equal(await top(waves.first()), y2);
  assert.equal(await top(waves.last()), y1);
  assert.ok((await top(b.locator('.tile').first())) < (await top(b.locator('.tile').nth(1))));
  await a.mouse.up();
  const w1 = await widthOf(waves.first());
  const corner = await startDrag(button(a, 'Redimensionner Forme d’onde 1'));
  await a.mouse.move(corner.x - 160, corner.y, { steps: 6 });
  assert.ok((await widthOf(waves.first())) < w1);
  await a.mouse.up();
  await a.getByLabel('Platine pour Forme d’onde 1').selectOption('3');
  await waves.first().getByText('Marée Électrique').waitFor();
  const library = await startDrag(button(a, 'Ajouter Morceau'));
  await a.mouse.move(library.x, y1 + 80, { steps: 4 });
  await a.locator('.tile[data-kind=track]').waitFor();
  await a.mouse.up();
  await button(a, 'Annuler la dernière modification').click();
  assert.equal(await a.locator('.tile[data-kind=track]').count(), 0);
  assert.ok(await button(a, 'Ajouter Mixeur').isDisabled());
  assert.ok(await button(a, 'Ajouter Tempo master').isDisabled());
  assert.equal(await a.locator('.bank input').count(), 0);
  await button(a, 'Réglages Mixeur 3').click();
  await button(a, 'Voies reçues').click();
  assert.equal(await a.locator('.bank .channel').count(), 3);
  assert.equal(await a.locator('.bank [aria-valuenow="0"]').count(), 1);
  await button(a, 'Voies reçues').click();
  await button(a, 'CH 4').click();
  await button(a, 'Compact').click();
  assert.equal(await a.locator('.moduleOptions').getByLabel('Largeur').inputValue(), '2');
  await button(a, 'Terminé').click();
  const fileReady = a.waitForEvent('download');
  await button(a, 'Exporter l’écran').click();
  const screenPath = await (await fileReady).path();
  await button(a, 'Modèle initial').click();
  await waves.first().getByText('Verre Fumé').waitFor();
  await a.getByLabel('Importer un écran').setInputFiles(screenPath);
  await waves.first().getByText('Marée Électrique').waitFor();
  await capture(a, 'edition');
  await button(a, 'Publier').click();
  await button(a, 'Personnaliser').waitFor();
  await b.locator('.tile[data-kind=wave]').first().getByText('Marée Électrique').waitFor();
  assert.equal(await b.locator('.bank .channel').count(), 3);
  await a.locator('.bank input[aria-label="Fader de voie 2"]').press('Home');
  await b.locator('.bank [aria-label="Fader de voie 2"][aria-valuenow="0"]').waitFor();
  await button(b, 'Personnaliser').click();
  assert.ok(await button(b, 'Publier').isDisabled());
  await button(b, 'Ajouter Platine').click();
  assert.equal(await b.locator('.tile[data-kind=player]').count(), 1);
  await button(b, 'Réglages Platine 7').click();
  await button(b, 'Compact').click();
  await button(b, 'Terminé').click();
  await button(b, 'Garder ici').click();
  await b.reload();
  await b.locator('.tile[data-kind=player] .wave canvas').waitFor();
  assert.equal(await b.locator('.tile[data-kind=player]').evaluate((el) => el.style.gridColumnEnd), 'span 2');
  assert.equal(await a.locator('.tile[data-kind=player]').count(), 0);
  await button(b, 'Suivre le serveur').click();
  assert.equal(await b.locator('.tile[data-kind=player]').count(), 0);
  await nav(b, 'Mix');
  await nav(a, 'Configuration');
  await button(a, 'Affichage du Mix').click();
  await button(a, 'Monter 2').click();
  await button(a, 'Masquer 3').click();
  await a.getByLabel('Zoom par défaut').selectOption('4');
  // A local export never contains session privileges or transport state.
  const exported = a.waitForEvent('download');
  await button(a, 'Exporter').click();
  const path = await (await exported).path();
  const { readFile } = await import('node:fs/promises');
  const copy = JSON.parse(await readFile(path, 'utf8'));
  assert.deepEqual(copy, {
    version: 1,
    layout: { revision: 0, order: [2, 1, 3, 4], hidden: [3], zoom: 4 },
  });
  await button(a, 'Recharger').click();
  await a.locator('.settings input[type=file]').setInputFiles(path);
  await a.getByText(/Copie importée/).waitFor();
  await button(a, 'Enregistrer').click();
  await a.getByText('Révision 1').waitFor();
  await capture(a, 'workspace');
  // The receiving browser paints independently of the sender.
  await b.getByRole('article', { name: 'Platine 3' }).waitFor({ state: 'detached' });
  await expectZoom(b, 4, 3);
  assert.equal(await b.locator('.strip').count(), 3);
  assert.equal(await b.locator('.strip').first().getAttribute('aria-label'), 'Platine 2');
  await nav(a, 'Configuration');
  await button(a, 'Mixeur et entrées').click();
  await a.getByLabel('Antenne 2').selectOption('true');
  await channel(b, 2).getByText('ON AIR', { exact: true }).waitFor();
  await a.getByLabel('Fader 2', { exact: true }).press('End');
  await expectPosition(b, 2, 127);
  await button(a, 'Fader inconnu 2').click();
  await expectPosition(b, 2, null);
  await button(a, 'Simulation').click();
  await button(a, 'Déconnecter').first().click();
  await b.getByText(/Signal perdu/).waitFor();
  await expectPosition(b, 1, null);
  await capture(a, 'diagnostic');
  // Use only an injected MIDI input. No device discovery or permission request in CI.
  await a.evaluate(() => {
    const port = Object.assign(new EventTarget(), {
      state: 'connected',
      id: 'mock',
      name: 'DJM-V10 virtuel',
      open: async () => {},
      close: async () => {},
    });
    const az = {
      ...port,
      id: 'az',
      name: 'XDJ-AZ',
      open: async () => {
        throw new Error('Port non pris en charge');
      },
    };
    const access = Object.assign(new EventTarget(), {
      inputs: new Map([
        [port.id, port],
        [az.id, az],
      ]),
    });
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: async () => access });
    window.midiTest = { port, access };
  });
  await button(a, 'Mixeur et entrées').click();
  await button(a, 'Choisir une entrée MIDI locale').click();
  await a.getByLabel('Source des faders').selectOption('az');
  await a.getByText(/Modèle non pris en charge/).waitFor();
  await a.getByText('Mix', { exact: true }).click();
  await channel(a, 2).getByText('AIR ?', { exact: true }).waitFor();
  assert.equal(await a.locator('.fader').count(), 0);
  await nav(a, 'Configuration');
  await button(a, 'Mixeur et entrées').click();
  await a.getByLabel('Source des faders').selectOption('mock');
  await a.getByLabel('Voie MIDI 2').selectOption('5');
  await a.evaluate(() => {
    const cc = (status, key, value) =>
      window.midiTest.port.dispatchEvent(
        Object.assign(new Event('midimessage'), { data: new Uint8Array([status, key, value]) })
      );
    cc(0xb1, 0x6d, 94);
    cc(0x91, 0x6d, 127);
    cc(0xb1, 0x11, 0);
  });
  await a.getByText('Mix', { exact: true }).click();
  await expectPosition(a, 2, 94);
  await nav(a, 'Cabine');
  assert.equal(await a.locator('.console .travel input').count(), 0);
  await a
    .locator('.console .channel')
    .filter({ hasText: 'CH 5' })
    .locator('[role=meter][aria-valuenow="94"]')
    .waitFor();
  await nav(a, 'Mix');
  await channel(a, 2).getByText('AIR ?', { exact: true }).waitFor();
  await channel(b, 2).getByText('ON AIR', { exact: true }).waitFor();
  await expectPosition(b, 2, null);
  await a.evaluate(() => {
    const { port, access } = window.midiTest;
    port.state = 'disconnected';
    access.dispatchEvent(new Event('statechange'));
  });
  await expectPosition(a, 2, null);
  await nav(a, 'Cabine');
  await a.locator('.console .noTravel').first().waitFor();
  assert.equal(await a.locator('.console .travel').count(), 0);
  await a.close();
  await nav(b, 'Configuration');
  await button(b, 'Piloter la simulation').click();
  await button(b, 'Passer en lecture seule').waitFor();
  await b.reload();
  await button(b, 'Piloter la simulation').waitFor();
  await nav(b, 'Mix');
  await b.getByText(/Signal perdu/).waitFor();
  assert.deepEqual(errors, []);
  console.log('OK · Deux écrans, boucles, perte, reconnexion, disposition, 7 formats.');
  await testTablet(browser);
} finally {
  await browser.close();
  await srv.close();
  await rm(directory, { recursive: true, force: true });
}
