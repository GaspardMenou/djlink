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
    if (!r.url().startsWith(srv.url + '/')) errors.push(r.url());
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
  await capture(a, 'mix');
  const deck = (page) => page.getByRole('article', { name: 'Platine 2' });
  await button(deck(a), '¼').click();
  await deck(b).getByText('¼ temps').waitFor();
  await button(deck(a), '?').click();
  await deck(b).getByText('Boucle active').waitFor();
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
  assert.equal(await b.locator('.strip').count(), 3);
  assert.equal(await b.locator('.strip').first().getAttribute('aria-label'), 'Platine 2');
  await a.getByText('Diagnostic', { exact: true }).click();
  await button(a, 'Déconnecter').first().click();
  await b.getByText(/Signal perdu/).waitFor();
  await capture(a, 'diagnostic');
  await a.close();
  await button(b, 'Prendre la main').click();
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
