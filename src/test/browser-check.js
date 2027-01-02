const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {pathToFileURL} = require('node:url');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'djlink-browser-'));
try {
  const web = 'src/main/resources/web';
  for (const name of ['style.css', 'motion.js', 'waves.js', 'simulation.js', 'player.js', 'palette.js', 'wave-renderer.js', 'rhythm.js', 'regie.js', 'timecode.js', 'local-player.js', 'app.js', 'pi.js']) fs.copyFileSync(`${web}/${name}`, path.join(dir, name));
  fs.copyFileSync('src/test/browser-fixture.js', path.join(dir, 'fixture.js'));
  let html = fs.readFileSync(`${web}/index.html`, 'utf8').replaceAll('src="/', 'src="').replaceAll('href="/style.css', 'href="style.css');
  // Hold MIDI discovery open while the first state arrives. No real network requests.
  const preload = `<script>if (location.search === '?simulation=1') document.documentElement.setAttribute('data-offline', '');
    window.fixturePosts = 0; window.fixtureRequests = 0; window.fetch = (url, options) => {
    window.fixtureRequests++;
    if (options?.method === 'POST') window.fixturePosts++;
    if (url === '/api/midi') return new Promise(resolve => { window.sendPorts = resolve; });
    if (url === '/api/state') return new Promise(resolve => { window.sendState = resolve; });
    return new Promise(() => {});
  };</script>`;
  html = html.replace('<head>', `<head>${preload}`)
    .replace('</head>', '<script src="fixture.js" defer></script></head>');
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  const browser = process.env.BROWSER || (process.platform === 'win32' ? `${process.env['PROGRAMFILES(X86)']}\\Microsoft\\Edge\\Application\\msedge.exe` : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  for (const [width, height] of [
    [1440,900], [1280,800], [1470,956], [1512,982], [1728,1117],
    [1280,720], [1366,768], [1536,864], [1920,1080], [2560,1440],
    [1280,620], [1366,650], [1024,650], [940,800], [768,1024], [390,844], [320,740]
  ]) {
    try {
      const parent = `<html><body><iframe width="${width}" height="${height}" style="border:0" src="index.html"></iframe><iframe width="${width}" height="${height}" style="border:0" src="index.html?simulation=1"></iframe><script>addEventListener('message', e => {
        if (e.data.simulation) document.body.dataset.simulationCheck = e.data.result;
        else { document.body.dataset.browserCheck = e.data.result; document.body.dataset.measurements = e.data.measurements; }
      });</script></body></html>`;
      const parentPath = path.join(dir, `parent-${width}-${height}.html`); fs.writeFileSync(parentPath, parent);
      const result = spawnSync(browser, ['--headless', '--disable-gpu', '--no-first-run', `--user-data-dir=${path.join(dir, `profile-${width}-${height}`)}`, '--window-size=1500,1000', '--virtual-time-budget=5000', '--dump-dom', pathToFileURL(parentPath).href], {encoding:'utf8', timeout:30000});
      const marker = result.stdout?.match(/data-browser-check="([^"]+)"/);
      if (result.status !== 0 || !marker || marker[1] !== 'PASS') throw new Error(`${width}px: ${result.error?.message || result.signal || marker?.[1] || result.stderr || 'no result'}`);
      const simulation = result.stdout.match(/data-simulation-check="([^"]+)"/);
      if (simulation?.[1] !== 'PASS') throw new Error(`Simulator: ${simulation?.[1] || 'no result'}`);
      const measurement = result.stdout.match(/data-measurements="([^"]+)/);
      const measured = JSON.parse(measurement[1].replaceAll('&quot;', '"'));
      if (measured[0].width !== width) throw new Error(`Requested ${width}px, got ${measured[0].width}px`);
      if (width >= 940 && measured.some(m => m.deck4 > height + 1)) throw new Error(`Fourth deck at ${measured.map(m=>m.deck4)} exceeds ${width}×${height}`);
      console.log(`OK — ${width}×${height}, grid wave ${measured[0].wave}px, rows ${measured[0].rowsHeight}px`);
    } catch (error) {
      console.error(width+'×'+height, error.message);
      process.exitCode = 1;
    }
  }
} finally { fs.rmSync(dir, {recursive:true, force:true}); }
