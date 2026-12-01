// Render pages of a PDF to PNG to look at them (pdf.js from the jsdelivr CDN, in headless Chrome).
//   node tools-for-ai/pdf-look.cjs <file.pdf> <pages, e.g. 1-6,40,72> [width in px, default 1400]
// PNGs go to tools-for-ai/out/pdf-look/page-<n>.png
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');

const [pdfArg, pagesArg = '1', widthArg = '1400'] = process.argv.slice(2);
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(__dirname, 'out', 'pdf-look');
fs.mkdirSync(OUT, { recursive: true });
const pages = pagesArg.split(',').flatMap((r) => { const [a, b] = r.split('-').map(Number); return Array.from({ length: (b || a) - a + 1 }, (_, i) => a + i); });
const pdfUrlPath = path.relative(ROOT, path.resolve(pdfArg)).split(path.sep).join('/');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find(fs.existsSync);
const port = 9300 + Math.floor(Math.random() * 600), webPort = port + 1000;
const server = spawn(process.execPath, [path.join(__dirname, 'serve.cjs'), String(webPort)], { stdio: 'ignore' });
const chrome = spawn(CHROME, ['--headless=new', '--user-data-dir=' + path.join(os.tmpdir(), 'nik-pdflook-' + port), '--remote-debugging-port=' + port, 'about:blank'], { stdio: 'ignore' });
const quit = (code) => { chrome.kill(); server.kill(); process.exit(code); };

(async () => {
  let tabs;
  for (let i = 0; i < 50 && !tabs; i++) { await wait(200); tabs = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => null); }
  for (let i = 0; i < 50; i++) { if (await fetch(`http://127.0.0.1:${webPort}/README.md`).then((r) => r.ok).catch(() => false)) break; await wait(200); }
  const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = {};
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (pending[d.id]) { pending[d.id](d.result || d); delete pending[d.id]; } };
  const send = (method, params = {}) => new Promise((r) => { pending[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value; };
  await send('Page.navigate', { url: `http://127.0.0.1:${webPort}/README.md` });
  await wait(1000);
  const CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
  const total = await evaluate(`(async () => {
    const lib = await import('${CDN}pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc = '${CDN}pdf.worker.min.mjs';
    window.doc = await lib.getDocument({ url: '/${pdfUrlPath}', cMapUrl: '${CDN.replace('build/', 'cmaps/')}', cMapPacked: true }).promise;
    return doc.numPages;
  })()`);
  console.log(`${pdfArg}: ${total} pages`);
  for (const n of pages.filter((n) => n <= total)) {
    const png = await evaluate(`(async () => {
      const page = await doc.getPage(${n}), v1 = page.getViewport({ scale: 1 }), v = page.getViewport({ scale: ${+widthArg} / v1.width });
      const c = document.createElement('canvas'); c.width = Math.ceil(v.width); c.height = Math.min(Math.ceil(v.height), 16000);
      await page.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
      return c.toDataURL('image/png').split(',')[1];
    })()`);
    const f = path.join(OUT, `page-${n}.png`);
    fs.writeFileSync(f, Buffer.from(png, 'base64'));
    console.log(path.relative(ROOT, f));
  }
  ws.close(); quit(0);
})().catch((e) => { console.error(e.message || e); quit(1); });
