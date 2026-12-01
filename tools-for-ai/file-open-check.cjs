// Do the pages work when opened straight from the disk (double click, file://), without tools-for-ai/serve.cjs?
//   node tools-for-ai/file-open-check.cjs [folder, default v/04-11]
// For every page: requests that failed and pictures that did not load.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');

const ROOT = path.resolve(__dirname, '..'), DIR = path.resolve(ROOT, process.argv[2] || 'v/04-11');
const pages = fs.readdirSync(DIR).filter((f) => f.endsWith('.html'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find(fs.existsSync);
const port = 9300 + Math.floor(Math.random() * 600);
const chrome = spawn(CHROME, ['--headless=new', '--user-data-dir=' + path.join(os.tmpdir(), 'nik-filecheck-' + port), '--remote-debugging-port=' + port, 'about:blank'], { stdio: 'ignore' });

(async () => {
  let tabs;
  for (let i = 0; i < 50 && !tabs; i++) { await wait(200); tabs = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => null); }
  const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = {}; let failed = [];
  const urls = {};
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.method === 'Network.requestWillBeSent') urls[d.params.requestId] = d.params.request.url;
    if (d.method === 'Network.loadingFailed' && !/^data:/.test(urls[d.params.requestId] || '')) failed.push(urls[d.params.requestId] + ' (' + d.params.errorText + ')');
    if (pending[d.id]) { pending[d.id](d.result || d); delete pending[d.id]; }
  };
  const send = (method, params = {}) => new Promise((r) => { pending[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value;
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 6000, deviceScaleFactor: 1, mobile: false });
  let bad = 0;
  for (const p of pages) {
    failed = [];
    await send('Page.navigate', { url: 'file:///' + path.join(DIR, p).split(path.sep).join('/') });
    await wait(3500);
    const broken = await evaluate(`[...document.images].filter((i) => i.currentSrc && (!i.complete || !i.naturalWidth)).map((i) => i.getAttribute('src'))`);
    const local = failed.filter((u) => /^file:/.test(u)), remote = failed.filter((u) => !/^file:/.test(u));
    if (broken.length || local.length) bad++;
    console.log(`${p.padEnd(24)} ${broken.length || local.length ? `${broken.length} broken pictures, ${local.length} failed files` : 'ok'}${remote.length ? `, ${remote.length} failed web requests` : ''}`);
    for (const u of [...new Set([...broken, ...local])].slice(0, 6)) console.log('    ' + u);
  }
  console.log(`\n${bad} of ${pages.length} pages have problems when opened from the disk`);
  ws.close(); chrome.kill(); process.exit(0);
})().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
