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
  await page.locator('.strip').last().waitFor();
  return page;
}
try {
  const a = await open(),
    b = await open();
  await button(a, 'Prendre la main').click();
  await button(b, 'Lecture seule').waitFor();
  assert.ok(await button(b, 'Pause 1').isDisabled());
  await a.waitForFunction(() =>
    [...document.querySelectorAll('canvas')].every((c) => c.width > 500 && c.height > 80)
  );
  await a.evaluate(() => document.fonts.ready);
  await capture(a, 'mix');
  assert.equal(
    await a
      .locator('.loopTag')
      .innerText()
      .then((s) => /\d+:\d+/.test(s)),
    false
  );
  await button(a, 'Scène').click();
  await button(a, 'Régie').waitFor();
  assert.ok(await button(a, 'Pause 1').isHidden());
  await a.waitForFunction(() =>
    [...document.querySelectorAll('canvas')].every((c) => {
      const row = c.getContext('2d').getImageData(0, Math.floor(c.height / 2), c.width, 1).data;
      return row.some((value, i) => i % 4 === 2 && value > 180);
    })
  );
  await capture(a, 'stage');
  await a.keyboard.press('Escape');
  await button(a, 'Scène').waitFor();
  const deck = (page) => page.getByRole('article', { name: 'Platine 2' });
  await button(deck(a), '¼').click();
  await deck(b).getByText('¼ temps').waitFor();
  // The gold loop markers must stay in place while the short loop wraps.
  const markers = () =>
    deck(a)
      .locator('canvas')
      .evaluate((canvas) => {
        const y = 0;
        const row = canvas.getContext('2d').getImageData(0, y, canvas.width, 1).data;
        const columns = [];
        for (let i = 0; i < row.length; i += 4)
          if (row[i] > 245 && row[i + 1] > 200 && row[i + 2] < 85) columns.push(i / 4);
        return [columns.at(0), columns.at(-1)];
      });
  await deck(a).getByText('¼ temps').waitFor();
  await a.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  const first = await markers();
  assert.ok(first[1] - first[0] >= 60, JSON.stringify(first));
  await capture(a, 'quarter');
  await a.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  const second = await markers();
  assert.ok(
    second.every((v, i) => Math.abs(v - first[i]) <= 3),
    JSON.stringify({ first, second })
  );
  await button(deck(a), '?').click();
  await deck(b).getByText('Boucle active').waitFor();
  await deck(a).getByText('Boucle active').waitFor();
  await a.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  assert.deepEqual(await markers(), [undefined, undefined]);
  await capture(a, 'unknown');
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
  await a.setViewportSize({ width: 1366, height: 768 });
  await a.getByText('Disposition', { exact: true }).click();
  await button(a, 'Monter 2').click();
  await button(a, 'Masquer 3').click();
  await a.locator('select').selectOption('4');
  await button(a, 'Enregistrer').click();
  await a.getByText('Révision 1').waitFor();
  await capture(a, 'workspace');
  // The receiving browser paints independently of the sender.
  await b.getByRole('article', { name: 'Platine 3' }).waitFor({ state: 'detached' });
  assert.equal(await b.locator('.strip').count(), 3);
  assert.equal(await b.locator('.strip').first().getAttribute('aria-label'), 'Platine 2');
  await a.getByText('Diagnostic', { exact: true }).click();
  await button(a, 'Déconnecter').first().click();
  await b.getByText(/Signal perdu/).waitFor();
  await capture(a, 'diagnostic');
  await a.close();
  await button(b, 'Prendre la main').click();
  await button(b, 'Libérer la main').waitFor();
  await b.reload();
  await button(b, 'Prendre la main').waitFor();
  await b.getByText(/Signal perdu/).waitFor();
  assert.deepEqual(errors, []);
  console.log('OK · Deux écrans, boucles, perte, reconnexion, disposition, 7 formats.');
} finally {
  await browser.close();
  await srv.close();
  await rm(directory, { recursive: true, force: true });
}
