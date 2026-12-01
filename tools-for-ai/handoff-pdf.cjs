// Handoff for the platform: one PDF with every page of v/04-11 on a computer (1440 px) and a phone (390 px),
// plus the title, contents and texts from tools-for-ai/handoff-texts.md; optionally the ZIP of the repo.
//   node tools-for-ai/handoff-pdf.cjs                 screenshots + PDF
//   node tools-for-ai/handoff-pdf.cjs --skip-shots    PDF again from the screenshots already taken (after editing the texts)
//   node tools-for-ai/handoff-pdf.cjs --only index,about   screenshots of these pages only (to check the look)
//   node tools-for-ai/handoff-pdf.cjs --zip           also the ZIP: the committed repo (git archive HEAD) without brief/ (README.md in the root explains it)
// Pages and their order come from the list «Усі сторінки» in v/04-11/pages.html. Output goes to handoff/.
// The screenshots hide the cookie banner (it covers the content); everything else is the page as it opens.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');

const ROOT = path.resolve(__dirname, '..'), SITE = 'v/04-11', OUT = path.join(ROOT, 'handoff'), SHOTS = path.join(OUT, 'shots');
const args = process.argv.slice(2), has = (k) => args.includes(k), opt = (k) => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1]; };
const skipShots = has('--skip-shots'), only = opt('--only') ? opt('--only').split(',').map((s) => s.replace(/\.html$/, '')) : null;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
fs.mkdirSync(SHOTS, { recursive: true });

// ---- pages: groups and links from pages.html
const listHtml = fs.readFileSync(path.join(ROOT, SITE, 'pages.html'), 'utf8').split('<h2>Усі сторінки')[1].split('<h2>')[0];
const PAGES = []; let group = '';
for (const m of listHtml.matchAll(/<h3>([^<]+)<\/h3>|<li><a href="([^"]+)">([^<]+)<\/a>/g)) {
  if (m[1]) group = m[1].trim(); else PAGES.push({ file: m[2], name: m[2].replace(/\.html$/, ''), title: m[3].trim().replace(/'/g, '’'), group });
}

// ---- texts
const TEXT = {};
fs.readFileSync(path.join(__dirname, 'handoff-texts.md'), 'utf8').split(/^## /m).slice(1).forEach((b) => { const [h, ...rest] = b.split('\n'); TEXT[h.trim()] = rest.join('\n').trim(); });
const md = (s) => s.split(/\n\s*\n/).map((p) => p.trim().startsWith('- ') ? '<ul>' + p.trim().split('\n').map((l) => `<li>${esc(l.replace(/^- /, ''))}</li>`).join('') + '</ul>' : `<p>${esc(p.trim())}</p>`).join('');

// ---- browser and local server
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find(fs.existsSync);
const port = 9300 + Math.floor(Math.random() * 600), webPort = port + 1000;
const server = spawn(process.execPath, [path.join(__dirname, 'serve.cjs'), String(webPort)], { stdio: 'ignore' });
const chrome = spawn(CHROME, ['--headless=new', '--hide-scrollbars', '--user-data-dir=' + path.join(os.tmpdir(), 'nik-handoff-' + port), '--remote-debugging-port=' + port, 'about:blank'], { stdio: 'ignore' });
const quit = (code) => { chrome.kill(); server.kill(); process.exit(code); };
const BASE = `http://127.0.0.1:${webPort}/`;

(async () => {
  let tabs;
  for (let i = 0; i < 50 && !tabs; i++) { await wait(200); tabs = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => null); }
  for (let i = 0; i < 50; i++) { if (await fetch(BASE + SITE + '/index.html').then((r) => r.ok).catch(() => false)) break; await wait(200); }
  const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = {};
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (pending[d.id]) { pending[d.id](d.result || d); delete pending[d.id]; } };
  const send = (method, params = {}) => new Promise((r) => { pending[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value;
  await send('Page.enable');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });

  const metaFile = path.join(SHOTS, 'meta.json');
  const meta = fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, 'utf8')) : {};

  // one page at one width; returns the pieces saved as JPEG: a stack of chunks (computer) or columns cut between blocks (phone)
  async function shoot(p, kind) {
    const phone = kind === 'm', W = phone ? 390 : 1440, VH = phone ? 844 : 900, dpr = phone ? 2 : 1;
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: VH, deviceScaleFactor: dpr, mobile: phone });
    await send('Emulation.setTouchEmulationEnabled', { enabled: phone });
    await send('Page.navigate', { url: BASE + SITE + '/' + p.file });
    await wait(4000);
    // blocks sized by the screen height (100vh and the like) keep their size from a normal screen before the screen is stretched to the whole page
    await evaluate(`(async () => {
      const s = document.createElement('style');
      s.textContent = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}.cookie{display:none!important}';
      document.head.appendChild(s);
      document.querySelectorAll('img').forEach((i) => (i.loading = 'eager'));
      for (const e of document.querySelectorAll('.hgrid, .stage, .vbox')) { const h = e.getBoundingClientRect().height + 'px'; e.style.minHeight = h; if (!e.matches('.hgrid')) e.style.height = h; }
      // the A/B bar of the news page stays where it is seen on the first screen, not at the very bottom of the stretched page
      for (const e of document.querySelectorAll('.cmp')) { const r = e.getBoundingClientRect(); if (r.height) Object.assign(e.style, { position: 'absolute', top: r.top + scrollY + 'px', bottom: 'auto' }); }
      await document.fonts.ready;
      await Promise.all([...document.images].map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })));
    })()`);
    let h = 0;
    for (let k = 0; k < 4; k++) {
      const nh = await evaluate('Math.ceil(document.documentElement.scrollHeight)');
      if (nh === h) break;
      h = nh;
      await send('Emulation.setDeviceMetricsOverride', { width: W, height: h, deviceScaleFactor: dpr, mobile: phone });
      await wait(1500);
    }
    await evaluate(`Promise.all([...document.images].map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 5000); })))`);
    let cuts = [];
    if (phone) {
      // columns about three phone screens high, cut between whole sections when possible, else between blocks inside one
      // a cut is safe where it crosses no picture, text, button or field, and no box drawn with a background, border or shadow
      // (cards, panels, call-to-action blocks); boxes taller than two phone screens may be cut, there is no other way
      const major = await evaluate(`[...new Set([...document.querySelectorAll('header, section, footer, main > *')].map((e) => Math.round(e.getBoundingClientRect().top + scrollY)))].sort((a, b) => a - b)`);
      const atoms = await evaluate(`(() => {
        const TAGS = 'img, svg, video, canvas, picture, a, button, p, h1, h2, h3, h4, h5, li, dt, dd, tr, figure, input, select, textarea, label, blockquote, article';
        // a box: a background, a shadow or a border on at least three sides (a single line, like a timeline rule, is not a box)
        const drawn = (s) => s.backgroundColor !== 'rgba(0, 0, 0, 0)' || s.backgroundImage !== 'none' || s.boxShadow !== 'none' || ['Top', 'Right', 'Bottom', 'Left'].filter((k) => parseFloat(s['border' + k + 'Width']) > 0 && s['border' + k + 'Style'] !== 'none').length >= 3;
        // whole bands (sections, the page wrappers) may be cut between the blocks inside them; header and footer stay whole
        const BANDS = 'section, main, main > :not(header):not(footer), body > :not(header):not(footer), section .wrap, main > .wrap';
        return [...document.querySelectorAll('body *')].filter((e) => !e.matches(BANDS) && (e.matches(TAGS) || drawn(getComputedStyle(e))))
          .map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.height > 0 && r.width > 0 && r.height < 1700)
          .map(([e, r]) => [Math.round(r.top + scrollY), Math.round(r.bottom + scrollY),e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\\s+/).join('.') : '')]);
      })()`);
      // a heading (or the small label above it) stays with what follows it: no cut in the 120 px under its bottom edge
      const heads = await evaluate(`[...document.querySelectorAll('h1, h2, h3, h4, h5, .kick, time')].map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0).map((r) => Math.round(r.bottom + scrollY))`);
      // edges are rounded, not floored and ceiled: blocks that touch then share one edge, and that edge is a fine place to cut
      const safe = (t) => !atoms.some(([a, b]) => a < t && t < b) &&!heads.some((b) => t >= b - 1 && t < b + 120);
      // columns of about the same height, each about three phone screens (2600 px), at most 7
      const n = Math.min(7, Math.max(1, Math.ceil(h / 2600))), colH = Math.ceil(h / n);
      for (let y = 0; y < h;) {
        // each column aims at an even share of what is left, so the last one is not a stub
        const left = n - cuts.length, share = (h - y) / Math.max(1, left);
        if (left <= 1 || h - y <= colH * 0.6) { cuts.push([y, h - y]); break; }
        const lo = y + Math.round(share * 0.75), hi = y + Math.round(share * 1.2);
        // nearest to the even height: first between sections, then anywhere safe, else a plain cut
        const aim = y + Math.round(share), near = (list) => list.sort((a, c) => Math.abs(a - aim) - Math.abs(c - aim))[0];
        let b = near(major.filter((t) => t > lo && t <= hi && safe(t)));
        if (!b) { const any = []; for (let t = lo; t <= hi; t++) if (safe(t)) any.push(t); b = near(any); }
        if (!b) {
          // no safe place: say what is in the way, so the cause is visible instead of guessed
          const block = (t) => atoms.filter(([a, c]) => a < t && t < c).map(([a, c, name]) => `${name} ${a}–${c}`);
          // the place with the fewest obstacles, and what exactly is in the way there
          const why = (t) => [...block(t), ...heads.filter((b) => t >= b - 1 && t < b + 120).map((b) => `heading ends ${b}`)];
          let best = lo; for (let t = lo; t <= hi; t++) if (why(t).length < why(best).length) best = t;
          console.log(`  ! ${p.name}, phone: no safe cut between ${lo} and ${hi}, cut at ${aim}; closest to safe is ${best}, in the way there: ${why(best).join(', ')}`);
          b = aim;
        }
        cuts.push([y, b - y]); y = b;
      }
    } else for (let y = 0; y < h; y += 4000) cuts.push([y, Math.min(4000, h - y)]);
    const files = [];
    for (const [i, [y, ch]] of cuts.entries()) {
      const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82, clip: { x: 0, y, width: W, height: ch, scale: 1 } });
      const f = `${p.name}-${kind}-${i}.jpg`;
      fs.writeFileSync(path.join(SHOTS, f), Buffer.from(shot.data, 'base64'));
      files.push({ f, h: ch });
    }
    return { h, files };
  }

  if (!skipShots) {
    for (const p of PAGES) {
      if (only && !only.includes(p.name)) continue;
      for (const old of fs.readdirSync(SHOTS).filter((f) => f.startsWith(p.name + '-') && /^-[dm]-\d+\.jpg$/.test(f.slice(p.name.length)))) fs.unlinkSync(path.join(SHOTS, old));
      meta[p.name] = { d: await shoot(p, 'd'), m: await shoot(p, 'm') };
      console.log(`${p.name.padEnd(20)} computer ${meta[p.name].d.h} px, phone ${meta[p.name].m.h} px in ${meta[p.name].m.files.length} columns`);
      fs.writeFileSync(metaFile, JSON.stringify(meta, null, 1));
    }
  }
  const missing = PAGES.filter((p) => !meta[p.name]);
  if (missing.length) { console.log('no screenshots yet for: ' + missing.map((p) => p.name).join(', ') + ' — run without --skip-shots / --only'); if (only) quit(0); }

  // ---- the PDF document
  const today = new Date().toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT }).toString().trim();
  let tag = ''; try { tag = execFileSync('git', ['describe', '--tags', '--exact-match', 'HEAD'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch {}
  const PW = 1536, PH = 1086, M = 48, HEAD = 120;
  const pagesCss = [], body = [];
  const pageNo = (p) => String(PAGES.indexOf(p) + 1).padStart(2, '0');
  const textPage = (id, title, inner) => `<section class="tp" id="${id}"><div class="bar"></div><h1>${esc(title)}</h1>${inner}${id === 'contents' ? '' : '<a class="back" href="#contents">← Зміст</a>'}</section>`;

  body.push(`<section class="tp cover" id="cover"><div class="bar"></div>
    <p class="kicker">${esc(TEXT['Підзаголовок'])}</p><h1 class="big">${esc(TEXT['Назва'])}</h1>
    <table class="facts">
      <tr><th>Виконавець</th><td>${esc(TEXT['Виконавець'])}</td></tr>
      <tr><th>Замовник</th><td>${esc(TEXT['Замовник'])}</td></tr>
      <tr><th>Дата передачі</th><td>${today}</td></tr>
      <tr><th>Обсяг</th><td>${PAGES.length} сторінок сайту, кожна для комп'ютера і для телефону — ${PAGES.length * 2} макетів</td></tr>
      <tr><th>Версія</th><td>${tag ? esc(tag) + ', ' : ''}коміт ${commit}</td></tr>
    </table></section>`);

  const groups = [...new Set(PAGES.map((p) => p.group))];
  // three columns of about the same length: groups go to the next column once a third of the lines is used
  const blocks = [`<h3>Опис</h3><ol class="plain"><li><a href="#delivered">Що передано</a></li><li><a href="#concept">Концепція і стиль</a></li><li><a href="#tz">Відповідність ТЗ</a></li><li><a href="#ideas">Ідеї розвитку</a></li></ol>`]
    .concat(groups.map((g) => `<h3>${esc(g)}</h3><ol class="plain">${PAGES.filter((p) => p.group === g).map((p) => `<li><a href="#d-${p.name}"><span>${pageNo(p)}</span>${esc(p.title)}</a> <a class="ph" href="#m-${p.name}">телефон</a></li>`).join('')}</ol>`));
  const lines = (b) => (b.match(/<li>/g) || []).length + 2, total = blocks.reduce((a, b) => a + lines(b), 0), cols = [[]];
  let used = 0;
  for (const b of blocks) { if (used >= total / 3 * cols.length && cols.length < 3) cols.push([]); cols[cols.length - 1].push(b); used += lines(b); }
  body.push(textPage('contents', 'Зміст', `<div class="toc">${cols.map((c) => `<div>${c.join('')}</div>`).join('')}</div>`));

  body.push(textPage('delivered', 'Що передано', `<div class="txt">${md(TEXT['Що передано'])}</div>${TEXT['Примітка'] ? `<div class="note">${md(TEXT['Примітка'])}</div>` : ''}`));

  const COLORS = [['--ink', '#13385D', 'Основний синій: заголовки, шапка, темні смуги'], ['--ink-d', '#0D2A47', 'Темний синій: футер, темні блоки'], ['--red', '#C8102E', 'Червоний: кнопки, акценти'], ['--red-h', '#A50D26', 'Червоний при наведенні, червоний текст'], ['--text', '#36434F', 'Основний текст'], ['--muted', '#59636E', 'Другорядний текст'], ['--line', '#DDE3E9', 'Лінії й рамки'], ['--paper', '#F4F6F8', 'Світло-сірий фон смуг']];
  body.push(textPage('concept', 'Концепція і стиль', `<div class="txt lead">${md(TEXT['Концепція'])}</div><div class="txt small">${md(TEXT['Брендбук'])}</div>
    <div class="swatches">${COLORS.map(([v, hex, what]) => `<div><i style="background:${hex}"></i><b>${hex}</b><small>${esc(what)}</small></div>`).join('')}</div>
    <div class="fonts"><div><span class="f1">Geologica</span><small>Текст і заголовки · 300–800</small></div><div><span class="f2">JetBrains Mono</span><small>Мітки, цифри, коди · 400–600</small></div></div>`));

  const byFile = Object.fromEntries(PAGES.map((p) => [p.file, p]));
  const tzLines = TEXT['Відповідність ТЗ'].split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(2));
  const tzRow = (l) => { const i = l.indexOf(':'), sec = l.slice(0, i).trim(), rest = l.slice(i + 1).trim();
    const files = rest.split(',').map((s) => s.trim()).sort((a, b) => PAGES.indexOf(byFile[a]) - PAGES.indexOf(byFile[b]));
    const cell = files.every((f) => byFile[f]) ? files.map((f) => `<a href="#d-${byFile[f].name}">${pageNo(byFile[f])} ${esc(byFile[f].title)}</a>`).join('<br>') : `<span class="${/наступн/.test(rest) ? 'later' : ''}">${esc(rest)}</span>`;
    return `<tr><th>${esc(sec)}</th><td>${cell}</td></tr>`; };
  const half = Math.ceil(tzLines.length / 2);
  body.push(textPage('tz', 'Відповідність ТЗ', `<div class="tz"><table>${tzLines.slice(0, half).map(tzRow).join('')}</table><table>${tzLines.slice(half).map(tzRow).join('')}</table></div>`));

  for (const p of PAGES) {
    const head = (kind, w) => `<header class="ph-head" style="width:${w - 2 * M}px"><div><small>${pageNo(p)} · ${esc(p.group)}</small><h2>${esc(p.title)} — ${kind === 'd' ? 'комп’ютер' : 'телефон'}</h2></div><div class="r"><small>${SITE}/${p.file} · ${kind === 'd' ? '1440 px' : '390 px'}</small><a href="#contents">← Зміст</a></div></header>`;
    // computer: the chunks one under another; scaled down only if the page would be taller than a PDF allows
    const d = meta[p.name].d, s = Math.min(1, 18500 / (d.h + HEAD + M));
    const dh = Math.ceil(HEAD + d.h * s + M);
    pagesCss.push(`@page d-${p.name}{size:${PW}px ${dh}px;margin:0}#d-${p.name}{page:d-${p.name};height:${dh}px}`);
    body.push(`<section class="shot" id="d-${p.name}">${head('d', PW)}<div class="stack" style="width:${1440 * s}px">${d.files.map((f) => `<img src="shots/${f.f}" style="width:${1440 * s}px;height:${f.h * s}px">`).join('')}</div></section>`);
    // phone: columns side by side
    const m = meta[p.name].m, colMax = Math.max(...m.files.map((f) => f.h)), n = m.files.length;
    const mw = Math.max(PW, 2 * M + n * 390 + (n - 1) * 40), mh = Math.ceil(HEAD + 28 + colMax + M);
    pagesCss.push(`@page m-${p.name}{size:${mw}px ${mh}px;margin:0}#m-${p.name}{page:m-${p.name};height:${mh}px}`);
    body.push(`<section class="shot" id="m-${p.name}">${head('m', mw)}<div class="cols">${m.files.map((f, i) => `<figure><figcaption>${i + 1} / ${n}</figcaption><img src="shots/${f.f}" style="width:390px;height:${f.h}px"></figure>`).join('')}</div></section>`);
  }

  body.push(textPage('ideas', 'Ідеї розвитку', `<div class="txt">${md(TEXT['Ідеї розвитку'])}</div>`));

  const title = `${TEXT['Назва']} — ${TEXT['Підзаголовок']}`;
  const html = `<!doctype html><html lang="uk"><head><meta charset="utf-8"><title>${esc(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
<style>
@font-face{font-family:'Geologica';font-weight:300 800;src:url(../assets/58ce8622-Geologica-cyrillic.woff2) format('woff2');unicode-range:U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116}
@font-face{font-family:'Geologica';font-weight:300 800;src:url(../assets/129ad3ba-Geologica-latin.woff2) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
@page text{size:${PW}px ${PH}px;margin:0}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font-family:Geologica,sans-serif;color:#36434f;background:#fff}
a{color:inherit;text-decoration:none}
section{break-after:page;overflow:hidden;box-sizing:border-box;position:relative}
.tp{page:text;width:${PW}px;height:${PH}px;padding:96px 112px}
.bar{position:absolute;left:0;top:0;width:100%;height:10px;background:#13385d}.bar::after{content:'';position:absolute;left:0;top:0;width:160px;height:10px;background:#c8102e}
h1{margin:0 0 48px;font-size:48px;line-height:1.1;font-weight:700;color:#13385d;letter-spacing:-.01em}
.back{position:absolute;right:112px;top:112px;font-size:16px;color:#59636e}
.cover{display:flex;flex-direction:column;justify-content:center}
.cover .kicker{margin:0 0 20px;font-family:'JetBrains Mono',monospace;font-size:20px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#c8102e}
.cover .big{font-size:84px;max-width:1100px;margin-bottom:72px}
.facts{border-collapse:collapse;font-size:24px}.facts th{text-align:left;font-weight:500;color:#59636e;padding:12px 48px 12px 0;vertical-align:top}.facts td{padding:12px 0;color:#13385d;font-weight:600}
.facts tr+tr th,.facts tr+tr td{border-top:1.5px solid #dde3e9}
.toc{display:grid;grid-template-columns:1fr 1fr 1fr;gap:0 56px}
.toc h3{margin:0 0 8px;font-family:'JetBrains Mono',monospace;font-size:14px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:#c8102e}
.plain{list-style:none;margin:0 0 28px;padding:0;font-size:18px;line-height:1.35}.plain li{padding:4px 0;color:#13385d}
.plain span{display:inline-block;width:36px;font-family:'JetBrains Mono',monospace;font-size:15px;color:#59636e}
.plain .ph{font-size:14px;color:#59636e;margin-left:6px;text-decoration:underline;text-decoration-color:#dde3e9;text-underline-offset:3px}
.txt{max-width:1100px;font-size:24px;line-height:1.5}.txt p{margin:0 0 20px}.txt ul{margin:0;padding:0 0 0 28px}.txt li{margin:0 0 16px}.txt li::marker{color:#c8102e}
.note{max-width:1100px;margin-top:40px;padding-top:20px;border-top:1.5px solid #dde3e9;font-size:16px;line-height:1.5;color:#59636e}.note p{margin:0}
.txt.lead{font-size:30px;line-height:1.45;color:#13385d;margin-bottom:28px}.txt.small{font-size:20px;margin-bottom:20px}
.swatches{display:grid;grid-template-columns:repeat(4,1fr);gap:20px 24px;margin-bottom:36px}
.swatches i{display:block;height:84px;border-radius:12px;box-shadow:inset 0 0 0 1.5px rgba(0,0,0,.06);margin-bottom:10px}
.swatches b{display:block;font-family:'JetBrains Mono',monospace;font-size:16px;color:#13385d}.swatches small{font-size:14px;color:#59636e}
.fonts{display:grid;grid-template-columns:1fr 1fr;gap:24px}.fonts>div{padding:20px 24px;border-radius:12px;background:#f4f6f8}
.fonts span{display:block;font-size:40px;color:#13385d;margin-bottom:6px}.f1{font-family:Geologica;font-weight:700}.f2{font-family:'JetBrains Mono',monospace;font-weight:600}.fonts small{font-size:16px;color:#59636e}
.tz{display:grid;grid-template-columns:1fr 1fr;gap:56px}.tz table{border-collapse:collapse;font-size:15px;align-self:start}
.tz th{text-align:left;font-weight:500;color:#36434f;padding:7px 20px 7px 0;width:46%;vertical-align:top}.tz td{padding:7px 0;color:#13385d;vertical-align:top}
.tz tr+tr th,.tz tr+tr td{border-top:1px solid #dde3e9}.tz .later{color:#59636e}
.shot{padding:0 ${M}px ${M}px}
.ph-head{height:${HEAD}px;display:flex;align-items:center;justify-content:space-between;gap:24px;box-sizing:border-box;border-bottom:3px solid #13385d;margin-bottom:0}
.ph-head small{font-family:'JetBrains Mono',monospace;font-size:14px;color:#59636e;letter-spacing:.04em}
.ph-head h2{margin:6px 0 0;font-size:30px;font-weight:700;color:#13385d}
.ph-head .r{text-align:right}.ph-head .r a{display:block;margin-top:8px;font-size:15px;color:#59636e}
.stack{box-shadow:0 0 0 1px #dde3e9}.stack img{display:block}
.cols{display:flex;gap:40px;align-items:flex-start;padding-top:0}
.cols figure{margin:0}.cols figcaption{height:28px;line-height:28px;font-family:'JetBrains Mono',monospace;font-size:13px;color:#59636e}
.cols img{display:block;box-shadow:0 0 0 1px #dde3e9}
${pagesCss.join('\n')}
</style></head><body>
${body.join('\n')}
</body></html>`;
  fs.writeFileSync(path.join(OUT, 'handoff.html'), html);

  await send('Emulation.clearDeviceMetricsOverride');
  await send('Page.navigate', { url: BASE + 'handoff/handoff.html' });
  await wait(3000);
  await evaluate(`(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; }))); })()`);
  const pdf = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true, generateDocumentOutline: true, generateTaggedPDF: true, transferMode: 'ReturnAsStream' });
  if (!pdf.stream) { console.error('printToPDF failed', pdf); quit(1); }
  const chunks = [];
  for (;;) { const r = await send('IO.read', { handle: pdf.stream, size: 8 << 20 }); chunks.push(Buffer.from(r.data, r.base64Encoded ? 'base64' : 'utf8')); if (r.eof) break; }
  await send('IO.close', { handle: pdf.stream });
  const stamp = new Date().toISOString().slice(0, 10), pdfFile = path.join(OUT, `NIK-redesign-handoff-${stamp}.pdf`);
  fs.writeFileSync(pdfFile, Buffer.concat(chunks));
  console.log(`\nPDF: ${path.relative(ROOT, pdfFile)} (${(fs.statSync(pdfFile).size / 1048576).toFixed(1)} MB)`);

  if (has('--zip')) {
    const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT }).toString().trim();
    if (dirty) console.log('! uncommitted changes are NOT in the ZIP (it is built from the last commit):\n' + dirty);
    const zipFile = path.join(OUT, `NIK-redesign-handoff-${stamp}.zip`);
    execFileSync('git', ['archive', '--format=zip', '-o', zipFile, 'HEAD', '--', '.', ':(exclude)brief'], { cwd: ROOT });
    console.log(`ZIP: ${path.relative(ROOT, zipFile)} (${(fs.statSync(zipFile).size / 1048576).toFixed(1)} MB), commit ${commit}`);
  }
  ws.close(); quit(0);
})().catch((e) => { console.error(e); quit(1); });
