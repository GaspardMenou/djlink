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

export async function testTablet(browser) {
  const directory = await mkdtemp(join(tmpdir(), 'djlink-tablet-'));
  const srv = await startServer({
    port: 0,
    directory,
    adapters: () => [{ name: 'test', address: '127.0.0.1', cidr: '127.0.0.1/8' }],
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
    await page.goto(link.href);
    await page.locator('.strip .wave canvas').last().waitFor();
    assert.ok(page.url().endsWith('/view#mix'));
    await page.reload();
    await page.locator('.strip .wave canvas').last().waitFor();
    await gestures(page);
    await nav(pc, 'Cabine');
    await button(pc, 'Activer les faders').click();
    await pc.getByRole('slider', { name: 'Fader de voie 2' }).press('Home');
    await nav(page, 'Cabine');
    await page.locator('.console [aria-label="Fader de voie 2"][aria-valuenow="0"]').waitFor();
    assert.equal(await page.locator('.console input:enabled,.deskClock button').count(), 0);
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
    await button(pc, 'Tablette').click();
    await button(pc, 'Arrêter le partage').click();
    await page.locator('.alert').waitFor();
    const next = await share();
    assert.ok(next.hash !== link.hash);
    assert.equal(await probe(next.origin, protocol), 403);
    await button(pc, 'Arrêter le partage').click();
    await button(pc, 'Activer le partage').waitFor();
    assert.deepEqual(errors, []);
    console.log(
      'OK · Partage isolé, lecture seule, zoom tactile, 5 tailles de tablette dans les deux orientations.'
    );
  } finally {
    await Promise.all([page.close(), pc.close()]);
    await srv.close();
    await rm(directory, { force: true, recursive: true });
  }
}
