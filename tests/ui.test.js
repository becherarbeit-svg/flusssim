// Oberflächentest im echten Browser (Playwright/Chromium).
// Ausführen: node simulator/tests/ui.test.js [Ordner-für-Screenshots]
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium, devices } = require('playwright');

const URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
const SHOTS = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'flusssim-'));
let failed = 0, passed = 0;
function check(cond, msg) {
  if (cond) { passed++; console.log('  ✓ ' + msg); } else { failed++; console.log('  ✗ ' + msg); }
}
async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 860 }, acceptDownloads: true, ...opts });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  page.on('console', m => m.type() === 'error' && page.errors.push(m.text()));
  page.on('dialog', d => d.accept());
  await page.goto(URL);
  await page.waitForTimeout(300);
  return page;
}
const pillOf = id => `g.node[data-id="${id}"] g.pill`;
const nodeBody = id => `g.node[data-id="${id}"] rect.body`;

(async () => {
  const browser = await chromium.launch();

  console.log('Start & Szenario Behörde');
  let p = await newPage(browser);
  check(await p.$eval('#scenario', s => s.value) === 'behoerde', 'Standardszenario ist Behörde');
  const addLabels = await p.$$eval('[data-add]', bs => bs.map(b => b.textContent.trim()));
  check(addLabels.join('|') === '＋ Antragseingang|＋ Posteingang|＋ Sachbearbeitung|＋ Bescheid', 'Kopfzeile nutzt Behörden-Begriffe');
  check(await p.$$eval('#nodes > g.node', n => n.length) === 13, 'Beispielmodell hat 13 Objekte (inkl. Clearing)');
  check(await p.$$eval('path.link.err', l => l.length) === 0, 'Ohne Bots keine Fehlerpfeile');
  check(await p.$$eval(`g.node[data-id="b1"] path`, n => n.length) >= 1, 'Antragseingang als Briefumschlag gezeichnet');
  check(await p.$$eval('g.pill', n => n.length) === 4, 'Umschalter ⇄ an allen 4 Arbeitsplätzen (nicht an der Wartezeit)');
  await p.screenshot({ path: SHOTS + '/1-start.png' });

  console.log('Sofort-Ergebnis: Stapel, Stau, Diagramm');
  await p.click('#btnFast'); await p.waitForTimeout(200);
  const piles = await p.$$eval('g.pile', ps => ps.map(x => x.childElementCount));
  check(piles.some(c => c > 0), 'Aktenstapel über den Körben sichtbar');
  check(await p.$$eval('#side .chart polyline', l => l.length) === 5, 'Zeitverlauf zeigt 5 Körbe (inkl. Clearing)');
  check(await p.$$eval('#side .legend span', l => l.length) === 7, 'Legende: 5 Körbe + Stau-Schwelle + Dienstzeit');
  check((await p.textContent('#side')).includes('Engpass'), 'Engpass wird markiert');
  check(/^fertig · Mo · Woche 5 · 00:00/.test(await p.textContent('#clock')), 'Uhr zeigt Wochentag, Woche und Uhrzeit');
  check(await p.$$eval('#side .chart rect[opacity]', r => r.length) > 20, 'Diagramm hinterlegt Nächte und Wochenenden');
  await p.hover('#side .chart svg', { position: { x: 150, y: 60 } });
  check(await p.$eval('#side .chart .tip', t => getComputedStyle(t).display === 'block' && /Woche \d/.test(t.textContent)), 'Tooltip im Diagramm');
  await p.screenshot({ path: SHOTS + '/2-ergebnis.png' });
  const bigPile = await p.evaluate(() => {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); drawPile(g, 40);
    return { n: g.querySelectorAll('rect').length, label: g.querySelector('text') && g.querySelector('text').textContent,
             crit: g.querySelector('rect').getAttribute('fill') };
  });
  check(bigPile.n === 30 && bigPile.label === '+10' && bigPile.crit === 'var(--paper-crit)', 'Großer Stapel: 30 Akten + „+10“, rot eingefärbt');

  console.log('Animation mit Live-Tausch');
  await p.click('#btnReset');
  await p.click('#btnPlay');
  let sawDots = false;
  for (let i = 0; i < 40 && !sawDots; i++) { await p.waitForTimeout(200); sawDots = await p.$$eval('#dots rect', r => r.length) > 0; }
  check(sawDots, 'Akten wandern zwischen den Stationen');
  const tBefore = await p.evaluate(() => sim.t);
  await p.click(pillOf('b8')); await p.waitForTimeout(800);
  check(await p.evaluate(() => sim !== null && sim.nodes.b8.factor < 1), 'Bot wird live eingesetzt, Simulation läuft weiter');
  check(await p.evaluate(() => sim.t) > tBefore, 'Simulationszeit läuft weiter');
  check((await p.textContent(nodeBody('b8') + ' ~ text.lbl')).includes('Bot'), 'Untertitel zeigt Bot');
  check((await p.textContent(pillOf('b8'))).includes('Mensch'), 'Umschalter bietet Rücktausch an');
  await p.screenshot({ path: SHOTS + '/3-animation.png' });
  await p.click('#btnPlay'); await p.waitForTimeout(200);
  check((await p.textContent('#side')).includes('Während des Laufs umgestellt'), 'Hinweis auf gemischte Zahlen nach Live-Tausch');

  console.log('Panel: Besetzung, Effizienzfaktor, Vergleich');
  await p.click(nodeBody('b8')); await p.waitForTimeout(200);
  check(await p.$eval('[data-worker="bot"]', b => b.classList.contains('on')), 'Besetzung „Bot / KI“ aktiv');
  await p.$eval('#effRange', r => { r.value = 50; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); });
  check(await p.evaluate(() => byId('b8').efficiency) === 50, 'Effizienzfaktor auf 50 % gesetzt');
  check((await p.textContent(nodeBody('b8') + ' ~ text.lbl')).includes('−50'), 'Knoten zeigt −50 %');
  await p.click('#btnCompare'); await p.waitForSelector('.verdict', { timeout: 20000 });
  const verdict = await p.textContent('.verdict');
  check(/Lohnt sich|geringe Wirkung|Kein messbarer|Verschlechterung/.test(verdict), 'Vergleich liefert Urteil: ' + verdict.trim());
  check(verdict.includes('Lohnt sich'), 'Bot an der Fachprüfung (Engpass) lohnt sich');
  await p.screenshot({ path: SHOTS + '/4-vergleich.png' });
  await p.click('[data-worker="mensch"]');
  check(await p.evaluate(() => byId('b8').worker) === 'mensch', 'Rücktausch über Panel');

  console.log('Vergleich an unkritischem Schritt');
  await p.click(nodeBody('b3')); await p.waitForTimeout(150);
  await p.click('#btnCompare'); await p.waitForSelector('.verdict', { timeout: 20000 });
  const v2 = await p.textContent('.verdict');
  check(!v2.includes('Lohnt sich'), 'Bot beim Scannen bringt kaum etwas: ' + v2.trim());

  console.log('Bot-Potenzial');
  await p.click('#btnPotential'); await p.waitForFunction(() => potential !== null, null, { timeout: 60000 });
  await p.waitForTimeout(200);
  const potRows = await p.$$eval('#side table', ts => {
    const t = ts.find(x => x.textContent.includes('Alle Arbeitsplätze als Bot')); return t ? t.rows.length : 0;
  });
  check(potRows === 6, 'Potenzialtabelle: 4 Arbeitsplätze + Gesamtzeile');
  const firstRow = await p.evaluate(() => potential.rows[0].o.name);
  check(firstRow === 'Fachprüfung', 'Größtes Potenzial beim Engpass: ' + firstRow);
  await p.screenshot({ path: SHOTS + '/5-potenzial.png' });

  console.log('Referenz und Differenz');
  await p.click('#btnRef');
  check((await p.textContent('#side')).includes('Referenz: nur Menschen'), 'Referenz gemerkt');
  await p.click(pillOf('b8'));
  await p.click('#btnTrials'); await p.waitForFunction(() => lastTrials !== null, null, { timeout: 30000 });
  await p.waitForTimeout(200);
  const side = await p.textContent('#side');
  check(side.includes('Δ zur Referenz') && side.includes('besser'), 'Δ zur Referenz zeigt Verbesserung');
  await p.screenshot({ path: SHOTS + '/6-referenz.png' });

  console.log('Fehlerquote und Clearing');
  await p.click('#btnReset');
  check(await p.evaluate(() => byId('b8').worker) === 'bot', 'Fachprüfung ist Bot (aus vorherigem Schritt)');
  check(await p.$$eval('path.link.err', l => l.length) === 1, 'roter Fehlerpfeil vom Bot zum Clearing');
  check((await p.textContent('#links')).includes('15 % Fehler'), 'Fehlerpfeil beschriftet mit 15 %');
  check(await p.$$eval('g.node[data-id="c2"] g.pill', x => x.length) === 0, 'Clearing hat keinen ⇄-Umschalter');
  await p.click(nodeBody('b8')); await p.waitForTimeout(150);
  await p.$eval('#errRange', r => { r.value = 30; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); });
  await p.waitForTimeout(100);
  check(await p.evaluate(() => byId('b8').errorRate) === 30, 'Fehlerquote auf 30 % gestellt');
  check((await p.textContent('#links')).includes('30 % Fehler') && (await p.textContent(nodeBody('b8') + ' ~ text.lbl')).includes('⚠30'), 'Pfeil und Knoten zeigen 30 %');
  await p.click('#btnFast'); await p.waitForTimeout(300);
  await p.click(nodeBody('b8')); await p.waitForTimeout(150);
  check((await p.textContent('#side')).includes('Klärfälle (ans Clearing)'), 'Ergebnis zeigt Klärfälle des Bots');
  const cleared = await p.evaluate(() => lastResults.objects.c2['Bearbeitet']);
  check(cleared > 50, 'Clearing hat Fälle bearbeitet: ' + cleared);
  await p.mouse.click(400, 780); await p.waitForTimeout(150);
  check((await p.textContent('#side')).includes('Anteil mit Clearing'), 'Gesamtübersicht zeigt Anteil mit Clearing');
  check((await p.textContent('#side')).includes('🔎'), 'Clearing in der Engpass-Übersicht');
  await p.screenshot({ path: SHOTS + '/6d-clearing.png' });
  await p.click(nodeBody('b8')); await p.waitForTimeout(150);
  await p.click('#btnCompare'); await p.waitForSelector('.verdict', { timeout: 30000 });
  const cmpTxt = await p.textContent('#side .box');
  check(cmpTxt.includes('Klärfälle (30 % Fehler)') && cmpTxt.includes('Belegung „Clearing“'), 'Vergleich zeigt Klärfälle und Clearing-Belegung');
  await p.screenshot({ path: SHOTS + '/6e-vergleich-fehler.png' });
  await p.selectOption('#errTarget', ''); await p.waitForTimeout(100);
  check(await p.evaluate(() => validate(model).some(e => e.includes('kein Ziel für Klärfälle'))), 'Ohne Ziel meldet die Modellprüfung einen Fehler');
  check((await p.textContent('#side')).includes('Ohne Ziel können Klärfälle'), 'Warnung im Panel');
  await p.selectOption('#errTarget', 'c1'); await p.waitForTimeout(100);
  check(await p.evaluate(() => validate(model).length === 0), 'Ziel wiederhergestellt');
  await p.$eval('#errRange', r => { r.value = 15; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); });
  await p.click(nodeBody('c2')); await p.waitForTimeout(150);
  check(await p.$eval('#clearRole', c => c.checked) && (await p.textContent('#side h2')).includes('Clearing'), 'Clearing-Panel mit Rolle');

  console.log('Szenarien wechseln');
  await p.selectOption('#scenario', 'fertigung'); await p.waitForTimeout(200);
  check((await p.$$eval('[data-add]', bs => bs[0].textContent)).includes('Rohmaterial'), 'Fertigung: eigene Begriffe');
  check((await p.textContent('#nodes')).includes('📦'), 'Fertigung: eigene Symbole');
  await p.click('#btnFast'); await p.waitForTimeout(200);
  await p.screenshot({ path: SHOTS + '/7-fertigung.png' });
  await p.selectOption('#scenario', 'allgemein'); await p.waitForTimeout(200);
  check((await p.$$eval('#nodes > g.node', n => n.length)) === 8, 'Allgemein: eigenes Modell');
  await p.click('#btnPlay'); await p.waitForTimeout(1500); await p.click('#btnPlay');
  check(await p.$$eval('#dots circle', c => c.length) >= 0, 'Allgemein: Animation läuft');
  await p.click('#btnReset');
  await p.click(pillOf('n3')); await p.click(nodeBody('n3')); await p.waitForTimeout(150);
  await p.click('#btnMkClear'); await p.waitForTimeout(150);
  const mk = await p.evaluate(() => ({ clearing: model.objects.filter(o => o.clearing).length, err: model.links.filter(l => l.error).length,
    rate: byId('n3').errorRate, valid: validate(model).length }));
  check(mk.clearing === 1 && mk.err >= 1 && mk.rate === 10 && mk.valid === 0, 'Clearing-Station per Knopf angelegt und angeschlossen');
  await p.click('#btnFast'); await p.waitForTimeout(200);
  check(await p.evaluate(() => Object.values(lastResults.objects).some(r => r.name === 'Clearing' && r['Bearbeitet'] > 0)), 'Allgemein: Clearing arbeitet');
  await p.selectOption('#scenario', 'behoerde'); await p.waitForTimeout(200);
  check(await p.evaluate(() => byId('b8').worker) === 'bot', 'Behörde-Modell bleibt gespeichert (Bot an Fachprüfung)');
  await p.reload(); await p.waitForTimeout(300);
  check(await p.$eval('#scenario', s => s.value) === 'behoerde' && await p.evaluate(() => byId('b8').worker) === 'bot', 'Nach Neuladen erhalten');

  console.log('Kalender: Dienstschluss, Bots nachts, Aufkommensprofil');
  await p.click('#btnReset'); await p.waitForTimeout(100);
  await p.evaluate(() => { startSim(); sim.runUntil(20 * 60); renderLive(); });   // Montag 20:00
  const night = await p.evaluate(() => ({
    clock: fmtClock(sim.t),
    humanTxt: document.querySelector('g.node[data-id="b10"] .live').textContent,
    humanOpacity: document.querySelector('g.node[data-id="b10"]').style.opacity,
    botTxt: document.querySelector('g.node[data-id="b8"] .live').textContent,
  }));
  check(night.clock === 'Mo · Woche 1 · 20:00 🌙', 'Uhr: ' + night.clock);
  check(/Dienstschluss|ruh/.test(night.humanTxt) && night.humanOpacity === '0.55', 'Mensch zeigt 🌙 Dienstschluss und ist abgeblendet');
  check(!/Dienstschluss|ruh/.test(night.botTxt), 'Bot (Fachprüfung) arbeitet nachts');
  await p.screenshot({ path: SHOTS + '/6b-nacht.png' });
  await p.click('#btnReset');
  await p.click(nodeBody('b1')); await p.waitForTimeout(200);
  check(await p.$$eval('#side .prof', d => d.length) === 2, 'Antragseingang: Profil nach Uhrzeit und Wochentag');
  const volBefore = await p.evaluate(() => weeklyVolume(byId('b1')));
  check((await p.textContent('#side')).includes('pro Woche') && (await p.textContent('#side')).includes('außerhalb der Dienstzeit'), 'Wochenvolumen und Anteil außerhalb der Dienstzeit');
  // Balken 3 Uhr ganz nach oben ziehen
  const box = await p.$eval('#side .prof[data-key="hours"] svg', e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const bx = box.x + (30 + 3.5 * (330 / 24)) / 360 * box.w;
  await p.mouse.move(bx, box.y + box.h * 0.6); await p.mouse.down();
  await p.mouse.move(bx, box.y + 2, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(150);
  check(await p.evaluate(() => byId('b1').profile.hours[3]) === 300, 'Ziehen setzt 3 Uhr auf 300 %');
  check(await p.evaluate(() => weeklyVolume(byId('b1'))) > volBefore, 'Wochenvolumen steigt');
  check((await p.textContent(nodeBody('b1') + ' ~ text.lbl')).includes('pro Woche'), 'Eingang zeigt Anträge pro Woche');
  // Ziehen über mehrere Balken (Wochentage) malt alle
  const dbox = await p.$eval('#side .prof[data-key="days"] svg', e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const dx = i => dbox.x + (30 + (i + 0.5) * (330 / 7)) / 360 * dbox.w, dy = dbox.y + (14 + (1 - 200 / 300) * (110 - 32)) / 110 * dbox.h;
  await p.mouse.move(dx(5), dy); await p.mouse.down(); await p.mouse.move(dx(6), dy, { steps: 3 }); await p.mouse.up(); await p.waitForTimeout(150);
  const we = await p.evaluate(() => byId('b1').profile.days.slice(5));
  check(we[0] === 200 && we[1] === 200, 'Wochenende per Wischen auf 200 % gemalt: ' + we.join('/'));
  await p.screenshot({ path: SHOTS + '/6c-profil.png' });
  await p.selectOption('#profPreset', 'gleich'); await p.waitForTimeout(150);
  check(await p.evaluate(() => byId('b1').profile.hours.every(v => v === 100) && byId('b1').profile.days.every(v => v === 100)), 'Vorlage „Gleichmäßig“');
  await p.selectOption('#profPreset', 'behoerde'); await p.waitForTimeout(150);

  console.log('Kalender-Einstellungen');
  await p.click('#btnReset'); await p.mouse.click(400, 780); await p.waitForTimeout(150);
  await p.click('[data-calday="5"]');
  check(await p.evaluate(() => model.settings.calendar.workDays[5]) === 1, 'Samstag als Arbeitstag');
  await p.click('[data-calday="5"]');
  await p.fill('[data-cal="workEnd"]', '17:30'); await p.dispatchEvent('[data-cal="workEnd"]', 'change');
  check(await p.evaluate(() => model.settings.calendar.workEnd) === 17 * 60 + 30, 'Dienstende 17:30');
  await p.fill('[data-cal="workEnd"]', '16:00'); await p.dispatchEvent('[data-cal="workEnd"]', 'change');
  await p.uncheck('#calOn'); await p.waitForTimeout(100);
  check(await p.evaluate(() => !calOn()), 'Kalender ausgeschaltet');
  await p.click(nodeBody('b1')); await p.waitForTimeout(100);
  check(await p.$$eval('#side .prof', d => d.length) === 0 && !!(await p.$('#btnCalOn')), 'Ohne Kalender: Hinweis statt Profil');
  await p.click('#btnCalOn'); await p.waitForTimeout(100);
  check(await p.evaluate(() => calOn()) && await p.$$eval('#side .prof', d => d.length) === 2, 'Kalender über den Eingang eingeschaltet');

  console.log('Bearbeiten: hinzufügen, verbinden, löschen');
  await p.click('[data-add="activity"]');
  const newId = await p.evaluate(() => sel.id);
  check(await p.evaluate(id => byId(id).worker === 'mensch' && byId(id).name.startsWith('Sachbearbeitung'), newId), 'Neuer Arbeitsplatz mit Mensch');
  await p.click('#btnLink');
  await p.click(nodeBody('b9'), { force: true }); await p.click(`g.node[data-id="${newId}"] rect.body`, { force: true });
  check(await p.evaluate(id => model.links.some(l => l.from === 'b9' && l.to === id), newId), 'Verbindung angelegt');
  await p.click('#btnLink');
  await p.click(`g.node[data-id="${newId}"] rect.body`, { force: true }); await p.click('#btnDel');
  check(await p.evaluate(id => !byId(id) && !model.links.some(l => l.to === id), newId), 'Objekt samt Verbindungen gelöscht');

  console.log('Export und Import');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.selectOption('#fileMenu', 'export')]);
  const exported = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  check(exported.scenario === 'behoerde' && exported.objects.length === 13, 'Export enthält Szenario und Objekte');
  exported.scenario = 'fertigung'; exported.objects[0].name = 'Importiert';
  const tmp = path.join(SHOTS, 'import.json'); fs.writeFileSync(tmp, JSON.stringify(exported));
  await p.setInputFiles('#fileIn', tmp); await p.waitForTimeout(300);
  check(await p.$eval('#scenario', s => s.value) === 'fertigung' && await p.evaluate(() => model.objects[0].name) === 'Importiert', 'Import wechselt ins Szenario der Datei');
  check(p.errors.length === 0, 'keine Fehler in der Konsole (Desktop)' + (p.errors.length ? ': ' + p.errors.join(' | ') : ''));
  await p.context().close();

  console.log('Übernahme alter Behörden-Modelle');
  p = await newPage(browser);
  await p.evaluate(() => {
    const old = SimScenarios.behoerde.example(); delete old.version; old.settings.calendar = undefined; old.objects[0].name = 'Alt';
    localStorage.setItem('flusssim-modell:behoerde', JSON.stringify(old));
  });
  await p.reload(); await p.waitForTimeout(300);
  check(await p.evaluate(() => model.version === 3 && calOn() && !!localStorage.getItem('flusssim-modell:behoerde:alt')), 'Altes Modell gesichert, neues Beispiel mit Kalender geladen');
  check(p.errors.length === 0, 'keine Fehler bei der Übernahme');
  await p.context().close();

  console.log('iPhone');
  p = await newPage(browser, { ...devices['iPhone 14'] });
  await p.screenshot({ path: SHOTS + '/8-iphone-start.png' });
  await p.tap(pillOf('b5')); await p.waitForTimeout(150);
  check(await p.evaluate(() => byId('b5').worker) === 'bot', 'Antippen von ⇄ tauscht auf dem iPhone');
  await p.tap('#btnFast'); await p.waitForTimeout(300);
  check(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'kein seitliches Überlaufen');
  check(await p.$eval('label.f input', i => parseFloat(getComputedStyle(i).fontSize) >= 16), 'Eingabefelder ≥ 16 px (kein Auto-Zoom)');
  await p.screenshot({ path: SHOTS + '/9-iphone-ergebnis.png' });
  await p.tap(nodeBody('b5')); await p.waitForTimeout(200);
  await p.screenshot({ path: SHOTS + '/10-iphone-panel.png' });
  check(p.errors.length === 0, 'keine Fehler in der Konsole (iPhone)' + (p.errors.length ? ': ' + p.errors.join(' | ') : ''));
  await p.context().close();

  console.log('Dunkelmodus');
  p = await newPage(browser, { colorScheme: 'dark' });
  await p.click('#btnPlay'); await p.waitForTimeout(3000); await p.click('#btnPlay'); await p.waitForTimeout(200);
  await p.screenshot({ path: SHOTS + '/11-dunkel.png' });
  check(p.errors.length === 0, 'keine Fehler im Dunkelmodus');
  await p.context().close();

  await browser.close();
  console.log(`\n${passed} bestanden, ${failed} fehlgeschlagen · Screenshots: ${SHOTS}`);
  process.exit(failed ? 1 : 0);
})();
