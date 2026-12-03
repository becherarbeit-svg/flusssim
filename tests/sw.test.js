// Prüft, dass ein Update sofort ankommt (Service Worker + Browser-Cache wie bei GitHub Pages).
// Ausführen: node simulator/tests/sw.test.js
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
let version = 'A';
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let f = path.join(ROOT, decodeURIComponent(u.pathname.replace(/^\/simulator\//, '/')));
  if (f.endsWith('/')) f += 'index.html';
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  let body = fs.readFileSync(f);
  if (f.endsWith('index.html')) body = Buffer.from(body.toString().replace('bereit · v1.0', 'bereit · v1.0-' + version));
  const type = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png' }[path.extname(f)];
  // wie GitHub Pages: 10 Minuten Browser-Cache
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'max-age=600', 'ETag': '"' + version + f.length + '"' });
  res.end(body);
});
let failed = 0;
const check = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) failed++; };
server.listen(0, '127.0.0.1', async () => {
  const url = `http://127.0.0.1:${server.address().port}/simulator/`;
  const browser = await chromium.launch(), ctx = await browser.newContext(), p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(url); await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 10000 });
  await p.reload(); await p.waitForTimeout(500);
  check((await p.textContent('#clock')).includes('v1.0-A'), 'Version A läuft, Service Worker aktiv');
  version = 'B';
  // wie das Öffnen der App vom Home-Bildschirm: normale Navigation, kein Neuladen
  await p.goto('about:blank'); await p.goto(url); await p.waitForTimeout(1500);
  if (!(await p.textContent('#clock')).includes('-B')) { await p.goto('about:blank'); await p.goto(url); await p.waitForTimeout(800); }
  check((await p.textContent('#clock')).includes('v1.0-B'), 'nach Update: neue Version B spätestens beim zweiten Öffnen (trotz 10-min-Cache)');
  server.close();   // offline
  await p.reload().catch(() => {}); await p.waitForTimeout(500);
  check((await p.textContent('#clock').catch(() => '')).includes('v1.0'), 'offline startet die gespeicherte Version');
  check(errs.length === 0, 'keine Fehler' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await browser.close();
  console.log(failed ? `${failed} fehlgeschlagen` : 'alle bestanden');
  process.exit(failed ? 1 : 0);
});
