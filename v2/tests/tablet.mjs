import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { startServer } from '../src/server.ts';

const button = (p, name) => p.getByRole('button', { name, exact: true });
const nav = (p, name) => p.getByRole('link', { name, exact: true }).click();
async function probe(origin, protocol, source = origin) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(origin + '/stream', protocol ? [protocol] : [], {
      origin: source,
      handshakeTimeout: 4000,
    });
    ws.on('error', reject);
    ws.on('unexpected-response', (_, res) => {
      res.resume();
      resolve(res.statusCode);
    });
    ws.once('open', () => ws.send(JSON.stringify({ type: 'claim' })));
    ws.once('close', resolve);
  });
}

async function gestures(page) {
  const wave = page.locator('.strip .wave canvas').first();
  await wave.evaluate((el) => {
    const fire = (type, points) => {
      const touches = points.map((clientX) => ({ clientX, clientY: 100 }));
      const event = new Event(type, { cancelable: true, bubbles: true });
      Object.assign(event, { touches, targetTouches: touches });
      el.dispatchEvent(event);
    };
    fire('touchstart', [100, 200]);
    fire('touchmove', [50, 250]);
    fire('touchend', []);
  });
  const scale = (span) =>
    page.waitForFunction((value) => {
      const waves = [...document.querySelectorAll('.strip .wave')];
      return waves.length === 4 && waves.every((w) => Number(w.dataset.span) === value);
    }, span);
  await scale(4);
  await wave.tap();
  await wave.tap();
  await scale(8);
}

// Simulate an ordered Wi-Fi stall without changing the server or using the LAN.
function delayMessages() {
  window.held = null;
  window.WebSocket = class extends WebSocket {
    set onmessage(handler) {
      super.onmessage = (event) => {
        if (window.held) window.held.push(() => handler(event));
        else handler(event);
      };
    }
  };
}
async function jitter(page) {
  const result = await page.evaluate(async () => {
    const progress = document.querySelector('.strip .played');
    const start = performance.now();
    const until = async (ms) => {
      while (performance.now() - start < ms) await new Promise((r) => requestAnimationFrame(r));
    };
    window.held = [];
    await until(420);
    const ctx = document.querySelector('.strip .wave canvas').getContext('2d');
    const original = ctx.drawImage;
    let draws = 0;
    ctx.drawImage = function (...args) {
      draws++;
      return original.apply(this, args);
    };
    const before = progress.getBoundingClientRect().right;
    await until(700);
    ctx.drawImage = original;
    const after = progress.getBoundingClientRect().right;
    const queue = window.held;
    window.held = null;
    queue.forEach((deliver) => deliver());
    return {
      before,
      after,
      draws,
      count: queue.length,
      online: !!document.querySelector('.strip[data-on-air=true]'),
    };
  });
  assert.ok(
    result.count > 0 && result.draws > 1 && result.online && result.after > result.before,
    JSON.stringify(result)
  );
  // A prolonged loss must actually be reported. Drop the backlog and allow a fresh connection.
  await page.evaluate(() => {
    window.held = [];
  });
  await page.locator('.alert').waitFor();
  assert.equal(await page.locator('.strip[data-on-air=true]').count(), 0);
  await page.evaluate(() => {
    window.held = null;
  });
  await page.locator('.strip[data-on-air=true] .wave canvas').waitFor();
  await page.locator('.alert').waitFor({ state: 'detached' });
}

// The second viewer must continue following the operator while the first is asleep.
async function wakeUp(browser, pc, page, link, api, headers) {
  const meter = (p) => p.locator('.console [aria-label="Fader de voie 2"]');
  const input = pc.getByRole('slider', { name: 'Fader de voie 2' });
  const other = await browser.newPage({ viewport: { width: 1024, height: 768 }, hasTouch: true });
  other.setDefaultTimeout(7500);
  async function viewers(expected) {
    await pc.waitForFunction(
      async ({ api, headers, expected }) =>
        (await (await fetch(api, { headers })).json()).viewers === expected,
      { api, headers, expected },
      { polling: 100 }
    );
  }
  try {
    await other.goto(link.href);
    await nav(other, 'Cabine');
    await meter(other).waitFor();
    await viewers(2);
    await nav(page, 'Configuration');
    await page.waitForFunction(() => document.querySelectorAll('.reception dd')[2]?.textContent === '1');
    const [messages, frames] = await page.locator('.reception dd').allTextContents();
    assert.ok(parseInt(messages) >= 500 && parseInt(frames) > 0);
    await nav(page, 'Cabine');
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('online'));
    });
    await viewers(1);
    // A background PC tab still owns the simulation.
    await pc.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await input.press('End');
    await other.locator('.console [aria-label="Fader de voie 2"][aria-valuenow="127"]').waitFor();
    for (const p of [pc, page])
      await p.evaluate(() => {
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('online'));
        window.dispatchEvent(new Event('pageshow'));
      });
    await page.locator('.console [aria-label="Fader de voie 2"][aria-valuenow="127"]').waitFor();
    await viewers(2);
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await viewers(1);
    await input.press('Home');
    await other.locator('.console [aria-label="Fader de voie 2"][aria-valuenow="0"]').waitFor();
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
    await page.locator('.console [aria-label="Fader de voie 2"][aria-valuenow="0"]').waitFor();
    await viewers(2);
    await nav(page, 'Configuration');
    await page.waitForFunction(() =>
      document.querySelectorAll('.reception dd')[1]?.textContent.includes('ms')
    );
    assert.equal(await page.locator('.reception dd').last().textContent(), '1');
    assert.equal(await button(page, 'Piloter la simulation').count(), 0);
    assert.ok(await input.isEnabled());
  } finally {
    await other.close();
  }
  await viewers(1);
}

export async function testTablet(browser) {
  const directory = await mkdtemp(join(tmpdir(), 'djlink-tablet-'));
  let hasAddress = true;
  const srv = await startServer({
    port: 0,
    directory,
    adapters: () => (hasAddress ? [{ name: 'test', address: '127.0.0.1', cidr: '127.0.0.1/8' }] : []),
  });
  const pc = await browser.newPage();
  const page = await browser.newPage({
    viewport: { width: 820, height: 1180 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
  });
  const errors = [];
  for (const p of [pc, page]) {
    p.setDefaultTimeout(7500);
    p.on('pageerror', (err) => errors.push(err.message));
  }
  try {
    const headers = { 'X-DJLink': 'display' };
    const api = srv.url + '/sharing';
    assert.equal((await (await fetch(api, { headers })).json()).link, undefined);
    assert.equal((await fetch(api, { method: 'POST', headers })).status, 403);
    assert.equal(
      (await fetch(api, { method: 'POST', headers: { ...headers, Origin: srv.url, 'X-Address': '0.0.0.0' } }))
        .status,
      409
    );
    await pc.goto(srv.url + '/#configuration');
    await button(pc, 'Tablette').click();
    async function share() {
      await button(pc, 'Activer le partage').click();
      await pc.locator('.invite svg').waitFor();
      return new URL(await pc.locator('.invite code').textContent());
    }
    const link = await share();
    const protocol = 'djlink.' + link.hash.slice(6);
    assert.equal((await fetch(link.origin + '/sharing', { headers })).status, 404);
    assert.equal(await probe(link.origin), 403);
    assert.equal(await probe(link.origin, protocol, srv.url), 403);
    assert.equal(await probe(link.origin, protocol), 1008);
    await page.addInitScript(delayMessages);
    await page.goto(link.href);
    await page.locator('.strip .wave canvas').last().waitFor();
    assert.ok(page.url().endsWith('/view#mix'));
    await page.reload();
    await page.locator('.strip .wave canvas').last().waitFor();
    await gestures(page);
    await jitter(page);
    await nav(pc, 'Cabine');
    await button(pc, 'Activer les faders').click();
    await pc.getByRole('slider', { name: 'Fader de voie 2' }).press('Home');
    await nav(page, 'Cabine');
    await page.locator('.console [aria-label="Fader de voie 2"][aria-valuenow="0"]').waitFor();
    assert.equal(await page.locator('.console input:enabled,.deskClock button').count(), 0);
    await wakeUp(browser, pc, page, link, api, headers);
    for (const name of ['Mix', 'Cabine', 'Mon écran', 'Configuration']) {
      await nav(page, name);
      for (const [w, h] of [
        [744, 1133],
        [768, 1024],
        [820, 1180],
        [834, 1194],
        [1024, 1366],
      ]) {
        for (const [width, height] of [
          [w, h],
          [h, w],
        ]) {
          await page.setViewportSize({ width, height });
          const issues = await page.evaluate(async (name) => {
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const issues = [];
            if (document.documentElement.scrollWidth > innerWidth) issues.push('width');
            const nodes = document.querySelectorAll(
              name === 'Mix'
                ? '.strip .wave canvas'
                : name === 'Cabine'
                  ? '.lanes > .channel'
                  : name === 'Mon écran'
                    ? '.tile'
                    : '.preferences'
            );
            if (!nodes.length) issues.push('empty');
            for (const el of nodes) {
              const box = el.getBoundingClientRect();
              if (!box.width || box.right > innerWidth + 1 || box.bottom > innerHeight + 1)
                issues.push([el.className, box.right, box.bottom]);
            }
            return issues;
          }, name);
          assert.deepEqual(issues, [], name + ' ' + width + '×' + height + ' ' + JSON.stringify(issues));
          if (process.env.DJLINK_SCREENSHOTS && w === 820 && name !== 'Configuration')
            await page.screenshot({
              scale: 'css',
              path: join(process.env.DJLINK_SCREENSHOTS, 'ipad-' + name + '-' + width + '.png'),
            });
        }
      }
    }
    assert.equal(await button(page, 'Piloter la simulation').count(), 0);
    await nav(page, 'Mon écran');
    await nav(pc, 'Configuration');
    await button(pc, 'Mixeur et entrées').click();
    const air = (id, value) => pc.getByLabel('Antenne ' + id, { exact: true }).selectOption(value);
    await air(2, 'true');
    await page.locator('.simultaneous[data-count="2"]').waitFor();
    await page
      .locator('[data-kind=time]')
      .getByText(/Platine 01/)
      .waitFor();
    await air(1, 'false');
    await page
      .locator('[data-kind=time]')
      .getByText(/Platine 02/)
      .waitFor();
    await page.locator('.waveTitle').first().getByText('Orbite Basse').waitFor();
    await air(4, 'true');
    await page.locator('.waveTitle').last().getByText('Dernier Métro pour Vénus').waitFor();
    await button(page, 'Personnaliser').tap();
    await button(page, 'Réglages Temps restant 6').tap();
    await page.getByLabel('Source du module').selectOption('allAir');
    await page.locator('[data-kind=time] .simultaneous[data-count="2"]').waitFor();
    assert.equal(await button(page, 'Publier').count(), 0);
    await button(page, 'Garder ici').tap();
    await page.reload();
    await button(page, 'Suivre le serveur').waitFor();
    await page.locator('[data-kind=time] .simultaneous[data-count="2"]').waitFor();
    hasAddress = false;
    await button(pc, 'Tablette').click();
    await pc.getByText(/n’est plus disponible/).waitFor();
    assert.equal(await pc.locator('.invite').count(), 0);
    hasAddress = true;
    await button(pc, 'Arrêter le partage').click();
    await page.locator('.alert').waitFor();
    await button(page, 'Réessayer').waitFor();
    const next = await share();
    assert.ok(next.hash !== link.hash);
    assert.equal(await probe(next.origin, protocol), 403);
    await button(pc, 'Arrêter le partage').click();
    await button(pc, 'Activer le partage').waitFor();
    assert.deepEqual(errors, []);
    console.log(
      'OK · Partage isolé, deux tablettes, lecture seule, zoom tactile, gigue, veille, reconnexion, 5 formats dans les deux orientations.'
    );
  } finally {
    await Promise.all([page.close(), pc.close()]);
    await srv.close();
    await rm(directory, { force: true, recursive: true });
  }
}
