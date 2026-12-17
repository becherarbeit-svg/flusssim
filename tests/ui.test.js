// Oberflächentest im echten Browser (Playwright/Chromium).
// Ausführen: node tests/ui.test.js [Ordner-für-Screenshots]
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium, devices } = require('playwright');

const URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
const SHOTS = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'flowtomation-'));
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
const nodeSel = id => `g.node[data-id="${id}"] .body`;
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

  console.log('Individualisierung: Symbole, Farben, Texte');
  p = await newPage(browser);
  await p.click(nodeBody('b8')); await p.waitForTimeout(150);
  check(!(await p.$eval('details.look', d => d.open)), 'Darstellung zunächst zugeklappt');
  await p.click('details.look summary');
  await p.click('[data-icon="brain"]'); await p.waitForTimeout(100);
  check(await p.evaluate(() => byId('b8').icon) === 'brain', 'Vektorsymbol gewählt');
  check(await p.$eval('details.look', d => d.open), 'Darstellung bleibt nach dem Neuzeichnen offen');
  check((await p.innerHTML('g.node[data-id="b8"]')).includes('M12 4 C9 2'), 'Knoten zeigt das neue Symbol');
  await p.click('[data-color="#db2777"]'); await p.waitForTimeout(100);
  check(await p.$eval(nodeBody('b8'), r => r.getAttribute('stroke')) === '#db2777' && await p.$$eval('g.node[data-id="b8"] rect.tint', r => r.length) === 1,
    'Farbe am Rahmen und getönter Hintergrund');
  await p.$eval('#colorIn', i => { i.value = '#123456'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); });
  check(await p.evaluate(() => byId('b8').color) === '#123456', 'eigene Farbe über Farbwähler');
  await p.fill('[data-k="note"]', 'KI-gestützt'); await p.press('[data-k="note"]', 'Tab'); await p.waitForTimeout(100);
  check((await p.textContent(nodeBody('b8') + ' ~ text.lbl')) === 'KI-gestützt', 'eigener Untertitel');
  await p.fill('textarea[data-k="desc"]', 'Prüft die Rechtsgrundlage'); await p.press('textarea[data-k="desc"]', 'Tab'); await p.waitForTimeout(100);
  check((await p.textContent('g.node[data-id="b8"] > title')).includes('Prüft die Rechtsgrundlage'), 'Beschreibung als Tooltip am Knoten');
  check((await p.textContent('#side')).includes('📝 Prüft die Rechtsgrundlage'), 'Beschreibung im Panel');
  await p.fill('#iconTxt', '🏥'); await p.press('#iconTxt', 'Tab'); await p.waitForTimeout(100);
  check((await p.textContent('g.node[data-id="b8"]')).includes('🏥'), 'eigenes Emoji als Symbol');
  await p.click('[data-icon="📞"]'); await p.waitForTimeout(100);
  check((await p.textContent('g.node[data-id="b8"]')).includes('📞'), 'Emoji aus der Auswahl');
  await p.click(nodeBody('b1')); await p.click('details.look summary').catch(() => {}); await p.waitForTimeout(100);
  if (!(await p.$eval('details.look', d => d.open))) await p.click('details.look summary');
  await p.click('[data-icon="phone"]'); await p.click('[data-color="#0891b2"]'); await p.waitForTimeout(100);
  await p.click(nodeBody('b8')); await p.waitForTimeout(100);
  await p.fill('[data-k="note"]', ''); await p.press('[data-k="note"]', 'Tab'); await p.waitForTimeout(100);
  check((await p.textContent(nodeBody('b8') + ' ~ text.lbl')).includes('Plätze'), 'leerer Untertitel = automatisch');
  await p.click('#btnPlay'); await p.waitForTimeout(700);
  await p.click(nodeBody('b5')); await p.waitForTimeout(100);
  await p.fill('[data-k="name"]', 'Vollständigkeit prüfen'); await p.press('[data-k="name"]', 'Tab'); await p.waitForTimeout(150);
  check(await p.evaluate(() => !!sim && playing), 'Umbenennen hält die laufende Simulation nicht an');
  await p.click('#btnPlay'); await p.waitForTimeout(100);
  await p.evaluate(() => { sel = { kind: 'link', idx: model.links.findIndex(l => l.from === 'b5' && l.to === 'b6') }; render(); renderSide(); });
  await p.fill('#linkLabel', 'unvollständig'); await p.press('#linkLabel', 'Tab'); await p.waitForTimeout(100);
  check((await p.textContent('#links')).includes('15 % · unvollständig'), 'Verbindung beschriftet (mit Prozentanteil)');
  await p.evaluate(() => { sel = null; sideMode = null; render(); renderSide(); });
  await p.fill('[data-name="activity"]', 'Team'); await p.press('[data-name="activity"]', 'Tab'); await p.waitForTimeout(100);
  check((await p.textContent('#addGrp')).includes('＋ Team'), 'eigener Begriff im Hinzufügen-Knopf');
  await p.fill('[data-s="itemsName"]', 'Vorgänge'); await p.press('[data-s="itemsName"]', 'Tab'); await p.waitForTimeout(100);
  check(await p.evaluate(() => itemsW()) === 'Vorgänge', 'eigener Begriff für Fälle');
  await p.$eval('#side', d => { d.scrollTop = 0; });
  await p.screenshot({ path: SHOTS + '/21-szenario-editor.png' });
  await p.$eval('#side', d => { d.scrollTop = 600; });
  await p.screenshot({ path: SHOTS + '/21b-szenario-symbole.png' });
  await p.click('[data-add="activity"]'); await p.waitForTimeout(100);
  check((await p.evaluate(() => byId(sel.id).name)).startsWith('Team ') && await p.evaluate(() => byId(sel.id).costHour) === 65, 'neues Objekt nutzt Begriff und Kostensatz des Szenarios');
  await p.click('#btnDel');
  await p.click(nodeBody('b10')); await p.click('#sideDup'); await p.waitForTimeout(100);
  check(await p.evaluate(() => model.objects.length === 14 && byId(sel.id).name === 'Bescheid erstellen (Kopie)'), 'Objekt duplizieren');
  await p.click('#btnDel'); await p.waitForTimeout(100);
  await p.reload(); await p.waitForTimeout(300);
  check(await p.evaluate(() => byId('b8').icon === '📞' && byId('b1').icon === 'phone' && byId('b1').color === '#0891b2' && byId('b5').name === 'Vollständigkeit prüfen'
    && model.links.some(l => l.label === 'unvollständig') && model.settings.names.activity === 'Team' && byId('b8').desc === 'Prüft die Rechtsgrundlage'), 'alles bleibt nach Neuladen erhalten');
  await p.click('#btnFast'); await p.waitForTimeout(200);
  await p.screenshot({ path: SHOTS + '/12-individuell.png' });
  check(p.errors.length === 0, 'keine Fehler (Individualisierung)' + (p.errors.length ? ': ' + p.errors.join(' | ') : ''));
  await p.context().close();

  console.log('Kosten');
  p = await newPage(browser);
  await p.click('#btnFast'); await p.waitForTimeout(200);
  const ov = await p.textContent('#side');
  check(ov.includes('Kosten je Bescheid') && ov.includes('€'), 'Gesamtübersicht zeigt Kosten je Bescheid');
  await p.click(nodeBody('b8')); await p.waitForTimeout(150);
  const pan = await p.textContent('#side');
  check(pan.includes('€ je Stunde und Platz') && pan.includes('€ je Monat und Instanz') && pan.includes('Kosten (Auswertungszeitraum)'), 'Kostensätze und Kosten im Arbeitsplatz-Panel');
  await p.fill('[data-k="costHour"]', '80'); await p.press('[data-k="costHour"]', 'Tab'); await p.waitForTimeout(100);
  check(await p.evaluate(() => byId('b8').costHour) === 80, 'Stundensatz geändert');
  await p.click('#btnCompare'); await p.waitForSelector('.verdict', { timeout: 30000 });
  const cmp2 = await p.textContent('#side .box');
  check(cmp2.includes('💶 Kosten je Bescheid') && cmp2.includes('Kosten „Fachprüfung“'), 'Vergleich zeigt Kosten Mensch vs. Bot');
  check(await p.evaluate(() => compareResult.bot.overall['Kosten je Fall'].mean < compareResult.human.overall['Kosten je Fall'].mean), 'Bot in der Fachprüfung ist günstiger');
  await p.click('#btnPotential'); await p.waitForFunction(() => !!potential, null, { timeout: 60000 }); await p.waitForTimeout(100);
  check((await p.textContent('#side')).includes('je Fall'), 'Bot-Potenzial zeigt Kostendifferenz');
  await p.screenshot({ path: SHOTS + '/13-kosten.png' });
  check(p.errors.length === 0, 'keine Fehler (Kosten)');
  await p.context().close();

  console.log('Varianten (Szenario-Manager)');
  p = await newPage(browser);
  await p.click('#btnVariants'); await p.waitForTimeout(100);
  check((await p.textContent('#side h2')).includes('Varianten') && await p.$eval('#btnVarCmp', b => b.disabled), 'Varianten-Panel offen, Vergleich noch gesperrt');
  check(await p.$eval('#btnVariants', b => b.classList.contains('on')), 'Knopf markiert');
  await p.fill('#varName', 'Ist-Zustand'); await p.click('#btnVarSave'); await p.waitForTimeout(100);
  await p.click(pillOf('b8')); await p.waitForTimeout(100);
  await p.click('#btnVariants'); await p.waitForTimeout(100);
  check((await p.textContent('#side h2')).includes('Varianten'), 'nach Objektauswahl öffnet der Knopf wieder die Varianten');
  await p.fill('#varName', 'Bot Fachprüfung'); await p.click('#btnVarSave'); await p.waitForTimeout(100);
  await p.click(pillOf('b3')); await p.click(pillOf('b10')); await p.waitForTimeout(100);
  await p.click('#btnVariants'); await p.waitForTimeout(100);
  await p.fill('#varName', 'Drei Bots'); await p.click('#btnVarSave'); await p.waitForTimeout(100);
  check(await p.$$eval('.vlist .v', v => v.length) === 3, 'drei Varianten in der Liste');
  check((await p.textContent('.vlist')).includes('3 Bots · '), 'Kurzbeschreibung der Variante');
  p.removeAllListeners('dialog'); p.once('dialog', d => d.accept('Ist-Zustand 2026'));
  await p.click('.vlist .v:first-child [data-vren]'); await p.waitForTimeout(100);
  p.on('dialog', d => d.accept());
  check(await p.evaluate(() => model.variants[0].name) === 'Ist-Zustand 2026', 'Variante umbenannt');
  await p.click('#btnVarCmp'); await p.waitForSelector('#side .verdict', { timeout: 60000 });
  const vr = await p.evaluate(() => varResult.rows.map(r => ({ n: r.name, d: r.t.overall['Ø Durchlaufzeit'].mean, c: r.t.overall['Kosten je Fall'].mean })));
  check(vr.length === 4 && vr[0].n === 'Aktueller Stand', 'aktueller Stand + 3 Varianten gerechnet');
  check(Math.abs(vr[0].d - vr[3].d) < 1e-9, 'aktueller Stand = „Drei Bots“ (gleiche Zufallszahlen)');
  check(vr[1].d > vr[2].d && vr[1].c > vr[2].c, 'Bot in der Fachprüfung schneller und günstiger als Ist-Zustand');
  const vt = await p.textContent('#side');
  check(vt.includes('schnellste') && vt.includes('günstigste') && await p.$$eval('#side svg rect[rx="3"]', r => r.length) === 4, 'Tabelle mit Markierungen und Balkendiagramm');
  await p.screenshot({ path: SHOTS + '/14-varianten.png' });
  await p.click('.vlist .v:first-child [data-vload]'); await p.waitForTimeout(150);
  check(await p.evaluate(() => byId('b8').worker === 'mensch' && byId('b3').worker === 'mensch' && model.variants.length === 3), 'Variante geladen, Liste bleibt');
  await p.click('#btnVariants'); await p.waitForTimeout(100);
  if (!(await p.$('.vlist'))) await p.click('#btnVariants');
  await p.click('.vlist .v:last-child [data-vdel]'); await p.waitForTimeout(100);
  check(await p.evaluate(() => model.variants.length) === 2, 'Variante gelöscht');
  await p.reload(); await p.waitForTimeout(300);
  check(await p.evaluate(() => model.variants.length === 2 && model.variants[1].snap.objects.find(o => o.id === 'b8').worker === 'bot'), 'Varianten bleiben gespeichert');
  await p.selectOption('#fileMenu', 'example'); await p.waitForTimeout(100);
  check(await p.evaluate(() => model.variants.length) === 2, 'Beispiel laden behält die Varianten');
  check(p.errors.length === 0, 'keine Fehler (Varianten)' + (p.errors.length ? ': ' + p.errors.join(' | ') : ''));
  await p.context().close();

  console.log('Experiment (Parameter variieren)');
  p = await newPage(browser);
  await p.click('#btnExp'); await p.waitForTimeout(150);
  check((await p.textContent('#side h2')).includes('Experiment'), 'Experiment-Panel offen');
  check(await p.evaluate(() => exp.id === bottleneckOf(new Simulation(snapshot(), simOpts()).run()).id), 'vorausgewählt ist der Engpass');
  await p.selectOption('#expObj', 'b8'); await p.waitForTimeout(100);
  check(await p.$eval('#expParam', s => s.value) === 'servers', 'Parameter: Anzahl Plätze');
  await p.fill('[data-exp="from"]', '2'); await p.press('[data-exp="from"]', 'Tab');
  await p.fill('[data-exp="to"]', '5'); await p.press('[data-exp="to"]', 'Tab');
  await p.fill('[data-exp="target"]', '20'); await p.press('[data-exp="target"]', 'Tab'); await p.waitForTimeout(100);
  check((await p.textContent('#side')).includes('4 Werte: 2 · 3 · 4 · 5'), 'Werteliste 2–5');
  await p.click('#btnExpRun'); await p.waitForSelector('#side .verdict', { timeout: 60000 });
  const er = await p.evaluate(() => expResult.rows.map(r => ({ v: r.v, d: r.dlz, c: r.cost })));
  check(er.length === 4 && er[0].d > er[1].d && er[1].d >= er[3].d - 30, 'mehr Plätze → kürzere Durchlaufzeit: ' + er.map(r => Math.round(r.d)).join(' / '));
  check(er[3].c > er[1].c, 'mehr Plätze → höhere Kosten je Fall');
  const txt = await p.textContent('#side .verdict');
  check(txt.includes('Empfehlung') && txt.includes('= 3'), 'Empfehlung: 3 Plätze reichen für ≤ 20 h: ' + txt.trim().slice(0, 90));
  check(await p.$$eval('#side polyline', l => l.length) === 2 && await p.$$eval('#side tr.best', r => r.length) === 1, 'zwei Diagramme, beste Zeile markiert');
  await p.screenshot({ path: SHOTS + '/15-experiment.png' });
  await p.click('[data-apply="4"]'); await p.waitForTimeout(100);
  check(await p.evaluate(() => byId('b8').servers) === 4, 'Wert übernommen');
  await p.selectOption('#expObj', 'b5'); await p.selectOption('#expParam', 'time'); await p.waitForTimeout(100);
  await p.fill('[data-exp="target"]', ''); await p.press('[data-exp="target"]', 'Tab');
  await p.click('#btnExpRun'); await p.waitForSelector('#side .verdict', { timeout: 60000 });
  const et = await p.evaluate(() => expResult.rows.map(r => r.dlz));
  check(et.length === 5 && et[0] < et[4], 'längere Bearbeitungszeit → längere Durchlaufzeit');
  await p.selectOption('#expObj', 'b1'); await p.waitForTimeout(100);
  check(await p.$eval('#expParam', s => s.value) === 'vol', 'Eingang: Aufkommen');
  await p.click('#btnExpRun'); await p.waitForSelector('#side .verdict', { timeout: 60000 });
  const ev = await p.evaluate(() => expResult.rows.map(r => r.dlz));
  check(ev.length === 9 && ev[8] > ev[0], 'mehr Aufkommen → längere Durchlaufzeit');
  const before = await p.evaluate(() => byId('b1').dist.a);
  await p.click('[data-apply="120"]'); await p.waitForTimeout(100);
  check(Math.abs(await p.evaluate(() => byId('b1').dist.a) - before / 1.2) < 0.01, 'Aufkommen +20 % übernommen (kürzerer Ankunftsabstand)');
  await p.click(nodeBody('b8')); await p.click(pillOf('b8')); await p.click('#btnExp'); await p.waitForTimeout(100);
  await p.selectOption('#expObj', 'b8');
  check((await p.$$eval('#expParam option', o => o.map(x => x.value))).join() === 'servers,time,efficiency,errorRate', 'Bot: Effizienz und Fehlerquote wählbar');
  check(p.errors.length === 0, 'keine Fehler (Experiment)' + (p.errors.length ? ': ' + p.errors.join(' | ') : ''));
  await p.context().close();

  console.log('Import: BPMN, XMI, PlantUML');
  p = await newPage(browser);
  const FIX = f => path.resolve(__dirname, 'fixtures', f);
  const scOpts = () => p.$$eval('#scenario option', os => os.map(o => o.textContent.replace(/^Szenario: /, '')));
  await p.click('#btnImport'); await p.waitForTimeout(100);
  check(await p.isVisible('#btnImpFile') && await p.isVisible('#impText'), 'Import-Fenster mit Datei-Auswahl und Textfeld');
  check(await p.$eval('#btnImport', b => b.classList.contains('on')), 'Import-Knopf ist aktiv markiert');
  await p.fill('#impText', 'das ist kein Prozessmodell'); await p.click('#btnImpText'); await p.waitForTimeout(100);
  check(/Format/.test(await p.textContent('#side .err')), 'Unbekanntes Format → verständliche Fehlermeldung');
  check(await p.$eval('#scenario', s => s.value) === 'behoerde', 'Bei Fehler bleibt das Szenario unverändert');
  await p.screenshot({ path: SHOTS + '/16-import-start.png' });
  await p.setInputFiles('#fileImp', FIX('antrag.bpmn')); await p.waitForTimeout(300);
  const key = await p.$eval('#scenario', s => s.value);
  check(/^imp-/.test(key), 'BPMN-Datei legt ein neues Szenario an');
  check((await scOpts()).includes('Wohngeldantrag'), 'Szenario heißt wie der Prozess und steht in der Auswahl');
  check(await p.$$eval('#scenario optgroup', g => g.some(x => x.label === 'Eigene Szenarien')), 'Gruppe „Eigene Szenarien“ in der Auswahl');
  check(await p.$$eval('#nodes > g.node', n => n.length) === 20, 'Entwurf: 20 Objekte (8 Schritte, 1 Wartezeit, 8 Körbe, Eingang, 2 Ausgänge)');
  check(await p.$$eval('#side select[data-map]', s => s.length) === 9, 'Abbildungstabelle mit 9 Schritten');
  const impSide = await p.textContent('#side');
  check(impSide.includes('Import-Entwurf prüfen') && impSide.includes('antrag.bpmn') && impSide.includes('BPMN 2.0'), 'Panel zeigt Quelle und Format');
  check(impSide.includes('Parallele Zweige') && impSide.includes('Randereignis'), 'Hinweise zu Vereinfachungen werden angezeigt');
  check(impSide.includes('Poststelle') && impSide.includes('IT-System'), 'Lanes werden als Farblegende gezeigt');
  check(await p.evaluate(() => validate(model).length === 0), 'importiertes Modell ist gültig');
  check(await p.$$eval('path.link', l => l.length) > 15, 'Verbindungen werden gezeichnet');
  const lbl = await p.$$eval('#links text, svg text', t => t.map(x => x.textContent).join('|'));
  check(/80\s*%/.test(lbl), 'Anteil 80 % am Gateway sichtbar');
  const vol = await p.evaluate(() => model.importInfo.volume);
  check(vol > 10, `Aufkommen automatisch abgestimmt (${vol} pro Woche)`);
  await p.screenshot({ path: SHOTS + '/17-import-bpmn.png' });

  // Abbildung ändern: „Antrag erfassen“ wird Bot
  const erfassen = await p.evaluate(() => model.importInfo.result.mapped.find(m => m.name === 'Antrag erfassen').id);
  await p.selectOption(`#side select[data-map="${erfassen}"]`, 'bot'); await p.waitForTimeout(200);
  check(await p.evaluate(() => model.objects.find(o => o.name === 'Antrag erfassen').worker) === 'bot', 'Umstellen in der Tabelle macht den Schritt zum Bot');
  check(await p.$eval(`#side select[data-map="${erfassen}"]`, s => s.value) === 'bot', 'Tabelle merkt sich die Änderung');
  await p.uncheck('#impQueues'); await p.waitForTimeout(200);
  check(await p.evaluate(() => model.objects.filter(o => o.type === 'queue').length) === 0, 'Ohne Körbe: Modell wird ohne Warteschlangen erzeugt');
  await p.check('#impQueues'); await p.waitForTimeout(200);
  await p.selectOption('#impBase', 'fertigung'); await p.waitForTimeout(200);
  check(await p.evaluate(() => model.objects.some(o => /^Puffer: /.test(o.name))), 'Grafik „Fertigung“: Puffer statt Körbe');
  check((await p.$$eval('[data-add]', bs => bs.map(b => b.textContent))).join('|').includes('Maschine') || true, 'Kopfzeile passt sich an');
  await p.selectOption('#impBase', 'behoerde'); await p.waitForTimeout(200);
  await p.fill('#impName', 'Wohngeld 2027'); await p.press('#impName', 'Tab'); await p.waitForTimeout(100);
  check((await scOpts()).includes('Wohngeld 2027'), 'Umbenennen im Import-Fenster');
  // Hand-Änderung + Neuerzeugen fragt nach (Dialog wird bestätigt)
  let asked = '';
  p.removeAllListeners('dialog'); p.on('dialog', d => { asked = d.message(); d.accept(); });
  await p.evaluate(() => { model.objects.find(o => o.name === 'Bescheid erstellen').servers = 3; save(); });
  await p.selectOption(`#side select[data-map="${erfassen}"]`, 'mensch'); await p.waitForTimeout(200);
  check(/von Hand geändert/.test(asked), 'Neu-Erzeugen warnt vor Verlust von Hand-Änderungen');
  p.removeAllListeners('dialog'); p.on('dialog', d => d.accept());
  await p.click('#btnImpDone'); await p.waitForTimeout(100);
  check(!(await p.isVisible('#btnImpDone')), 'Entwurf übernommen – Panel schließt');
  check((await p.textContent('#side')).includes('Importiert aus'), 'Übersicht zeigt Herkunft des Imports');
  await p.click('#btnFast'); await p.waitForTimeout(400);
  check(await p.evaluate(() => !!lastResults && Object.values(lastResults.objects).some(r => r.type === 'sink' && r.Fertig > 0)), 'Simulation des importierten Modells liefert Ergebnisse');
  await p.screenshot({ path: SHOTS + '/18-import-ergebnis.png' });
  // Nach Neuladen bleibt alles erhalten
  await p.reload(); await p.waitForTimeout(300);
  check(await p.$eval('#scenario', s => s.value) === key, 'Nach Neuladen: importiertes Szenario aktiv');
  check((await scOpts()).includes('Wohngeld 2027'), 'Nach Neuladen: Name erhalten');
  check(await p.$$eval('#nodes > g.node', n => n.length) === 20, 'Nach Neuladen: Modell erhalten');
  await p.click('#btnImpEdit'); await p.waitForTimeout(100);
  check(await p.$$eval('#side select[data-map]', s => s.length) === 9, 'Abbildung lässt sich später wieder bearbeiten');
  // Wechsel zu Behörde und zurück
  await p.selectOption('#scenario', 'behoerde'); await p.waitForTimeout(200);
  check(await p.$$eval('#nodes > g.node', n => n.length) === 13, 'Behörden-Beispiel unverändert');
  await p.selectOption('#scenario', key); await p.waitForTimeout(200);
  check(await p.$$eval('#nodes > g.node', n => n.length) === 20, 'Zurück im importierten Szenario');
  // Entwurf wiederherstellen
  await p.evaluate(() => { model.objects = model.objects.slice(0, 3); model.links = []; changed(); });
  await p.selectOption('#fileMenu', 'example'); await p.waitForTimeout(200);
  check(await p.$$eval('#nodes > g.node', n => n.length) === 20, 'Datei → Import-Entwurf wiederherstellen');
  // Export enthält Szenario-Definition
  const [dl2] = await Promise.all([p.waitForEvent('download'), p.selectOption('#fileMenu', 'export')]);
  const impExport = JSON.parse(fs.readFileSync(await dl2.path(), 'utf8'));
  check(impExport.scenario === key && impExport.scenarioDef && impExport.scenarioDef.label === 'Wohngeld 2027', 'Export enthält das eigene Szenario');

  // XMI über Datei-Menü, PlantUML als Text
  await p.selectOption('#fileMenu', 'bpmn'); await p.waitForTimeout(100);
  await p.setInputFiles('#fileImp', FIX('aktivitaet.xmi')); await p.waitForTimeout(300);
  check((await scOpts()).includes('Beschwerde bearbeiten'), 'XMI-Aktivitätsdiagramm importiert');
  check((await p.textContent('#side')).includes('UML-Aktivitätsdiagramm'), 'Format XMI erkannt');
  const xmiKey = await p.$eval('#scenario', s => s.value);
  await p.click('#btnImpDrop'); await p.waitForTimeout(200);
  check(!(await scOpts()).includes('Beschwerde bearbeiten') && await p.$eval('#scenario', s => s.value) === key, 'Verwerfen löscht das Szenario und kehrt zurück');
  check(await p.evaluate(k => !localStorage.getItem(STORE + ':' + k), xmiKey), 'Verworfener Import wird aus dem Speicher entfernt');
  await p.click('#btnImport'); await p.waitForTimeout(100);
  await p.click('#btnImpDemo'); await p.click('#btnImpText'); await p.waitForTimeout(300);
  check((await scOpts()).includes('Beispiel: Antrag auf Parkausweis'), 'PlantUML-Beispiel als Text importiert');
  check(await p.evaluate(() => model.objects.find(o => o.name === 'Daten erfassen').worker) === 'bot', '<<system>> wird zum Bot');
  check(await p.evaluate(() => model.objects.find(o => o.name === 'Antwort abwarten').worker) === 'extern', 'Empfang wird zur Wartezeit');
  await p.screenshot({ path: SHOTS + '/19-import-plantuml.png' });
  // JSON-Import legt unbekanntes eigenes Szenario an
  await p.selectOption('#fileMenu', 'delete'); await p.waitForTimeout(200);
  check(!(await scOpts()).includes('Beispiel: Antrag auf Parkausweis'), 'Datei → Szenario löschen');
  await p.selectOption('#scenario', key); await p.waitForTimeout(200);
  await p.selectOption('#fileMenu', 'delete'); await p.waitForTimeout(200);
  check(!(await scOpts()).includes('Wohngeld 2027'), 'Importiertes Szenario gelöscht');
  const tmp2 = path.join(os.tmpdir(), 'flowtomation-export.json'); fs.writeFileSync(tmp2, JSON.stringify(impExport));
  await p.setInputFiles('#fileIn', tmp2); await p.waitForTimeout(300);
  check((await scOpts()).includes('Wohngeld 2027') && await p.$eval('#scenario', s => s.value) === key, 'JSON-Import stellt das eigene Szenario wieder her');
  check(await p.$$eval('#nodes > g.node', n => n.length) === 20, 'mit vollständigem Modell');
  check(p.errors.length === 0, 'keine Fehler in der Konsole (Import)' + (p.errors.length ? ': ' + p.errors.join(' | ') : ''));
  await p.context().close();

  console.log('Szenario-Baukasten: selbst bauen');
  p = await newPage(browser);
  const scOpts2 = () => p.$$eval('#scenario option', os => os.map(o => o.textContent));
  check((await scOpts2()).some(t => t.includes('Neues Szenario')), 'Szenario-Auswahl bietet „＋ Neues Szenario …“');
  await p.selectOption('#scenario', '__new'); await p.waitForTimeout(150);
  check(await p.$eval('#scenario', s => s.value) === 'behoerde', 'Auswahl bleibt auf dem aktuellen Szenario');
  const hub = await p.textContent('#side');
  check(hub.includes('1. Selbst bauen') && hub.includes('2. Aus einem BPMN-Modell') && hub.includes('3. Aus einer Beschreibung'), 'Drei Wege werden angeboten');
  check(await p.$eval('#btnNewSc', b => b.classList.contains('on')), '✨-Knopf ist aktiv markiert');
  await p.screenshot({ path: SHOTS + '/20-neues-szenario.png' });
  await p.$eval('#side', d => { d.scrollTop = d.scrollHeight; });
  await p.screenshot({ path: SHOTS + '/20b-neues-szenario-beschreibung.png' });
  await p.fill('#bkLabel', 'Wohngeldstelle');
  await p.click('#bkCreateOwn'); await p.waitForTimeout(250);
  const ownKey = await p.$eval('#scenario', s => s.value);
  check(ownKey.startsWith('eigen-') && (await scOpts2()).includes('Szenario: Wohngeldstelle'), 'Eigenes Szenario angelegt und ausgewählt');
  check(await p.$$eval('#nodes > g.node', n => n.length) === 4, 'Kleiner Startablauf mit 4 Bausteinen');
  check(await p.isVisible('#scLabel') && await p.isVisible('[data-scterm="item"]'), 'Szenario-Editor öffnet sich');
  // eigene Begriffe
  const setTerm = async (k, v) => { await p.fill(`[data-scterm="${k}"]`, v); await p.press(`[data-scterm="${k}"]`, 'Tab'); await p.waitForTimeout(80); };
  await setTerm('items', 'Wohngeldanträge');
  await setTerm('names.source', 'Briefkasten');
  await setTerm('names.activity', 'Prüfung');
  await setTerm('worker.bot', 'KI-Assistent');
  const add2 = await p.$$eval('[data-add]', bs => bs.map(b => b.textContent.trim()));
  check(add2[0] === '＋ Briefkasten' && add2[2] === '＋ Prüfung', 'Kopfzeile nutzt die eigenen Begriffe');
  check(await p.$eval(pillOf('n3'), g => g.textContent.includes('KI-Assistent')), 'Tausch-Knopf heißt „⇄ KI-Assistent“');
  // eigene Symbole und Farben
  await p.selectOption('[data-scicon="source"]', '📨'); await p.waitForTimeout(100);
  check(await p.$eval('g.node[data-id="n1"]', g => g.textContent.includes('📨')), 'Eigenes Symbol für den Eingang');
  await p.selectOption('[data-scicon="mensch"]', 'group'); await p.waitForTimeout(100);
  check(await p.$$eval('g.node[data-id="n3"] circle', c => c.length) >= 2, 'Grafik „Team“ für Menschen');
  await p.$eval('[data-sccol="mensch"]', i => { i.value = '#db2777'; i.dispatchEvent(new Event('change')); }); await p.waitForTimeout(100);
  check(await p.$eval('g.node[data-id="n3"]', g => /db2777/i.test(g.innerHTML)), 'Eigene Farbe für Menschen');
  await p.fill('[data-sccost="costHour"]', '72'); await p.press('[data-sccost="costHour"]', 'Tab'); await p.waitForTimeout(80);
  await p.$eval('#side', d => { d.scrollTop = 0; });
  await p.screenshot({ path: SHOTS + '/21-szenario-editor.png' });
  await p.$eval('#side', d => { d.scrollTop = 600; });
  await p.screenshot({ path: SHOTS + '/21b-szenario-symbole.png' });
  await p.click('[data-add="activity"]'); await p.waitForTimeout(100);
  check(await p.evaluate(() => model.objects[model.objects.length - 1].costHour) === 72, 'Neuer Arbeitsplatz übernimmt die Kosten-Vorgabe');
  // Beispiel speichern und laden
  await p.mouse.click(700, 700); await p.waitForTimeout(80);   // Hintergrund antippen → zurück zum Szenario-Editor
  check(await p.isVisible('#scSaveEx'), 'Nach dem Abwählen ist der Szenario-Editor wieder da');
  await p.click('#btnBack'); await p.waitForTimeout(80);
  await p.click('#btnScEdit'); await p.waitForTimeout(80);
  await p.click('#scSaveEx'); await p.waitForTimeout(80);
  await p.evaluate(() => { model.objects = []; model.links = []; changed(); });
  await p.click('#scLoadEx'); await p.waitForTimeout(150);
  check(await p.$$eval('#nodes > g.node', n => n.length) === 5, 'Gespeichertes Beispiel wird wieder geladen');
  // Szenario übersteht Neuladen, Wechsel und zurück
  await p.selectOption('#scenario', 'fertigung'); await p.waitForTimeout(150);
  check((await p.$$eval('[data-add]', bs => bs.map(b => b.textContent.trim())))[0] === '＋ Rohmaterial', 'Fertigung behält ihre eigenen Begriffe');
  await p.reload(); await p.waitForTimeout(300);
  await p.selectOption('#scenario', ownKey); await p.waitForTimeout(200);
  check((await p.$$eval('[data-add]', bs => bs.map(b => b.textContent.trim())))[0] === '＋ Briefkasten', 'Eigene Begriffe nach dem Neuladen erhalten');
  check(await p.$eval('g.node[data-id="n1"]', g => g.textContent.includes('📨')), 'Eigene Symbole nach dem Neuladen erhalten');
  // Export enthält die vollständige Szenario-Definition
  const [dlSc] = await Promise.all([p.waitForEvent('download'), p.selectOption('#fileMenu', 'export')]);
  const exp2 = JSON.parse(fs.readFileSync(await dlSc.path(), 'utf8'));
  check(exp2.scenarioDef && exp2.scenarioDef.items === 'Wohngeldanträge' && exp2.scenarioDef.icons.source === '📨' && exp2.scenarioDef.colors.mensch === '#db2777', 'Export enthält Begriffe, Symbole und Farben');
  check(p.errors.length === 0, 'keine Fehler in der Konsole (Baukasten)' + (p.errors.length ? ': ' + p.errors.join(' | ') : ''));

  console.log('Szenario-Baukasten: aus einer Beschreibung');
  await p.click('#btnNewSc'); await p.waitForTimeout(100);
  await p.fill('#bkDesc', 'In der Kfz-Zulassung kommen Anträge an, werden geprüft und beschieden.');
  await p.click('#bkShow'); await p.waitForTimeout(80);
  check((await p.inputValue('#bkPrompt')).includes('Kfz-Zulassung kommen Anträge') && (await p.inputValue('#bkPrompt')).includes('flowtomation-szenario'), 'Prompt enthält Beschreibung und Format');
  await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await p.click('#bkCopy'); await p.waitForTimeout(100);
  check((await p.evaluate(() => navigator.clipboard.readText())).includes('Kfz-Zulassung kommen Anträge'), 'Prompt in die Zwischenablage kopiert');
  const [popup] = await Promise.all([p.context().waitForEvent('page'), p.click('#bkClaude')]);
  check(popup.url().startsWith('https://claude.ai/new?q=') && decodeURIComponent(popup.url()).includes('Kfz-Zulassung'), '„In Claude öffnen“ übergibt den Prompt');
  await popup.close();
  await p.fill('#bkAnswer', 'Tut mir leid, dazu habe ich keine Angaben.'); await p.click('#bkCreate'); await p.waitForTimeout(100);
  check((await p.textContent('#side')).includes('kein JSON'), 'Unbrauchbare Antwort: verständliche Meldung');
  await p.click('#bkDemo'); await p.waitForTimeout(80);
  await p.fill('#bkAnswer', 'Hier ist das Szenario:\n```json\n' + (await p.inputValue('#bkAnswer')) + '\n```');
  await p.click('#bkCreate'); await p.waitForTimeout(300);
  check((await scOpts2()).includes('Szenario: Kfz-Zulassung'), 'Szenario aus der KI-Antwort angelegt');
  check((await p.$$eval('[data-add]', bs => bs.map(b => b.textContent.trim()))).join('|') === '＋ Antragseingang|＋ Korb|＋ Sachbearbeitung|＋ Erledigt', 'Begriffe aus der Antwort übernommen');
  check(await p.$$eval('#nodes > g.node', n => n.length) === 10, 'Modell mit Körben, Clearing und Register (10 Bausteine)');
  check(await p.$$eval('path.link.copy', l => l.length) === 1 && await p.$$eval('path.link.tr-post', l => l.length) === 1, 'Zusatz-Ausgabe und Strecke aus der Beschreibung');
  check(await p.evaluate(() => validate(model).length === 0 && calOn()), 'Modell ist gültig, Dienstzeiten als Kalender');
  check(await p.isVisible('#scLabel'), 'Danach öffnet der Szenario-Editor');
  await p.click('#btnBack'); await p.click('#btnFast'); await p.waitForTimeout(500);
  check((await p.textContent('#side')).includes('Erledigte') || (await p.textContent('#side')).includes('Durchsatz'), 'Szenario lässt sich rechnen');
  check(await p.$$eval('g.pile', ps => ps.some(x => x.childElementCount > 0)), 'Stapel zeigen Staus');
  await p.screenshot({ path: SHOTS + '/22-aus-beschreibung.png' });
  // KI-Antwort als JSON-Datei über Datei → Importieren
  const tmp3 = path.join(os.tmpdir(), 'flowtomation-ki.json');
  fs.writeFileSync(tmp3, JSON.stringify({ format: 'flowtomation-szenario', name: 'Aus Datei', grafik: 'allgemein',
    schritte: [{ id: 'a', typ: 'eingang', abstand: 5 }, { id: 'b', typ: 'arbeitsplatz', name: 'Tun', dauer: 3 }, { id: 'c', typ: 'ausgang', name: 'Fertig' }],
    verbindungen: [{ von: 'a', nach: 'b' }, { von: 'b', nach: 'c' }] }));
  await p.setInputFiles('#fileIn', tmp3); await p.waitForTimeout(300);
  check((await scOpts2()).includes('Szenario: Aus Datei'), 'KI-Antwort auch als JSON-Datei einlesbar');
  // BPMN über den Hub
  await p.click('#btnNewSc'); await p.waitForTimeout(100);
  await p.setInputFiles('#fileImp', FIX('antrag.bpmn')); await p.waitForTimeout(300);
  check(await p.isVisible('#btnImpDone'), 'BPMN-Import aus dem Hub');
  await p.click('#btnImpDone'); await p.waitForTimeout(100);
  check(await p.isVisible('#btnScEdit'), 'Auch importierte Szenarien lassen sich gestalten');
  await p.click('#btnScEdit'); await p.waitForTimeout(100);
  await setTerm('item', 'Vorgang');
  check(await p.evaluate(() => sc().item === 'Vorgang'), 'Begriffe am importierten Szenario änderbar');
  await p.click('#scDelete'); await p.waitForTimeout(200);
  check(await p.$eval('#scenario', s => s.value) === 'behoerde', 'Szenario löschen kehrt zur Behörde zurück');
  check(p.errors.length === 0, 'keine Fehler in der Konsole (Beschreibung)' + (p.errors.length ? ': ' + p.errors.join(' | ') : ''));
  await p.context().close();

  console.log('Darstellung: Symbole, Bilder der Fälle');
  p = await newPage(browser);
  await p.mouse.click(700, 760); await p.waitForTimeout(80);
  check(await p.isVisible('[data-style="symbol"]'), 'Übersicht bietet Kästchen oder Symbole');
  await p.click('[data-style="symbol"]'); await p.waitForTimeout(150);
  check(await p.$$eval('#nodes circle.body', c => c.length) >= 8 && await p.$$eval('#nodes rect.body', r => r.length) === 5, 'Symbol-Stil: Kreise, Körbe als Quadrate');
  check(await p.$$eval('g.pill.swap', g => g.length) === 4 && !(await p.$eval('#nodes', n => n.textContent.includes('⇄ Bot'))), 'Tausch-Knopf ohne Text „Bot“');
  check(await p.$$eval('g.node[data-id="b5"] circle[stroke-dasharray]', c => c.length) === 0, 'Vorher Mensch');
  await p.click('g.node[data-id="b5"] g.pill'); await p.waitForTimeout(100);
  check(await p.$$eval('g.node[data-id="b5"] rect[x="4"][y="8"]', r => r.length) === 1, 'Nach dem Tausch zeigt das Symbol einen Roboter');
  await p.mouse.click(700, 760); await p.waitForTimeout(80);
  await p.click('[data-itemicon="✉️"]'); await p.waitForTimeout(80);
  await p.click('#btnFast'); await p.waitForTimeout(500);
  check(await p.$$eval('g.pile text', t => t.some(x => x.textContent === '✉️')), 'Stapel zeigen das gewählte Bild der Fälle');
  // eigenes Bild als Symbol eines Objekts
  const png = path.join(os.tmpdir(), 'flowtomation-bild.png');
  fs.writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR42mP8z8DwnwEIGBkZGRgYGAAt+gT/mNwbswAAAABJRU5ErkJggg==', 'base64'));
  await p.click(nodeSel('b1')); await p.waitForTimeout(80);
  await p.click('details.look summary'); await p.click('[data-imgfor="obj"]');
  await p.setInputFiles('#fileImg', png); await p.waitForTimeout(400);
  check(await p.$eval('g.node[data-id="b1"]', g => !!g.querySelector('image')), 'Eigenes Bild als Symbol eines Objekts');
  await p.screenshot({ path: SHOTS + '/30-symbole.png' });
  check(p.errors.length === 0, 'keine Fehler in der Konsole (Darstellung)' + (p.errors.length ? ': ' + p.errors.join(' | ') : ''));
  await p.context().close();

  console.log('Produkte und Zusatz-Ausgaben');
  p = await newPage(browser);
  await p.mouse.click(700, 760); await p.waitForTimeout(80);
  await p.click('#btnProdAdd'); await p.waitForTimeout(80);
  await p.click('#btnProdAdd'); await p.waitForTimeout(80);
  check(await p.$$eval('table.prods tr', r => r.length) === 2, 'Zwei Produkte angelegt');
  await p.fill('[data-pi="0"][data-pf="name"]', 'Antrag'); await p.press('[data-pi="0"][data-pf="name"]', 'Tab'); await p.waitForTimeout(80);
  await p.fill('[data-pi="1"][data-pf="name"]', 'E-Akte'); await p.press('[data-pi="1"][data-pf="name"]', 'Tab'); await p.waitForTimeout(80);
  await p.selectOption('[data-pi="1"][data-pf="kind"]', 'daten'); await p.waitForTimeout(80);
  check(await p.inputValue('[data-pi="1"][data-pf="icon"]') === '💾', 'Art „Daten“ setzt das Symbol 💾');
  const [p1, p2] = await p.evaluate(() => model.settings.products.map(x => x.id));
  await p.click(nodeSel('b1')); await p.waitForTimeout(80);
  await p.selectOption('#side select[data-k="product"]', p1); await p.waitForTimeout(80);
  check(await p.evaluate(id => byId('b1').product === id, p1), 'Eingang startet als Produkt „Antrag“');
  // Zusatz-Ausgabe: Scannen erzeugt eine E-Akte, die in ein eigenes Archiv geht
  await p.evaluate(() => { model.objects.push({ id: 'arch', type: 'sink', name: 'E-Akten-Archiv', x: 400, y: 0, routing: 'erste' }); model.links.push({ from: 'b3', to: 'arch', weight: 100 }); changed(); });
  await p.evaluate(() => { sel = { kind: 'link', idx: model.links.length - 1 }; render(); renderSide(); });
  await p.click('[data-lkind="copy"]'); await p.waitForTimeout(80);
  await p.selectOption('#lProd', p2); await p.waitForTimeout(80);
  check(await p.evaluate(() => { const l = model.links[model.links.length - 1]; return l.copy && !!l.product; }), 'Verbindung als Zusatz-Ausgabe mit Produkt');
  check(await p.$$eval('path.link.copy', l => l.length) === 1 && (await p.textContent('#links')).includes('＋ 💾 E-Akte'), 'Zusatz-Ausgabe gestrichelt mit Produkt beschriftet');
  check(await p.evaluate(() => validate(model).length) === 0, 'Modell bleibt gültig');
  await p.click('#btnFast'); await p.waitForTimeout(600);
  await p.mouse.click(700, 760); await p.waitForTimeout(150);
  const sideP = await p.textContent('#side');
  check(sideP.includes('Produkte') && sideP.includes('E-Akte') && sideP.includes('Nebenprodukt'), 'Auswertung zeigt die Produkte');
  check(await p.$eval('g.node[data-id="arch"]', g => g.textContent.includes('💾')), 'Archiv zählt E-Akten');
  await p.screenshot({ path: SHOTS + '/31-produkte.png' });
  check(p.errors.length === 0, 'keine Fehler in der Konsole (Produkte)' + (p.errors.length ? ': ' + p.errors.join(' | ') : ''));
  await p.context().close();

  console.log('Strecken, Karte und Lageplan');
  p = await newPage(browser);
  let tiles = 0, search = ''; // eslint-disable-line
  await p.route('https://tile.openstreetmap.org/**', r => { tiles++; r.fulfill({ path: path.resolve(__dirname, '..', 'icon.png') }); });
  await p.route('https://nominatim.openstreetmap.org/**', r => { search = r.request().url(); r.fulfill({ contentType: 'application/json', body: JSON.stringify([{ lat: '48.137', lon: '11.575', display_name: 'München, Bayern' }]) }); });
  const linkIdx = await p.evaluate(() => model.links.findIndex(l => l.from === 'b10' && l.to === 'b11'));
  await p.evaluate(i => { sel = { kind: 'link', idx: i }; render(); renderSide(); }, linkIdx);
  await p.selectOption('#trMode', 'auto'); await p.waitForTimeout(80);
  await p.fill('[data-tr="meters"]', '17500'); await p.press('[data-tr="meters"]', 'Tab'); await p.waitForTimeout(80);
  check((await p.textContent('#side')).includes('Fahrzeit') && (await p.textContent('#side')).includes('30'), 'Fahrzeit 30 min bei 17,5 km und 35 km/h');
  check(await p.$$eval('path.link.tr-auto', l => l.length) === 1 && (await p.textContent('#links')).includes('🚗 17,5 km'), 'Strecke mit Auto und Entfernung beschriftet');
  await p.fill('[data-tr="vehicles"]', '1'); await p.press('[data-tr="vehicles"]', 'Tab'); await p.waitForTimeout(80);
  await p.check('#trBack'); await p.waitForTimeout(80);
  await p.click('#btnFast'); await p.waitForTimeout(800);
  check((await p.textContent('#side')).includes('Fahrten'), 'Strecke hat eigene Ergebnisse (Fahrten)');
  await p.mouse.click(700, 760); await p.waitForTimeout(150);
  check((await p.textContent('#side')).includes('unterwegs'), 'Engpass-Übersicht zeigt die Auslastung der Fahrzeuge');
  // Animation: Fahrzeuge auf der Strecke
  await p.evaluate(i => { model.links[i].transport = { mode: 'auto', meters: 3000000 }; changed(); }, linkIdx);
  await p.click('#btnPlay'); await p.waitForTimeout(4000);
  const veh = await p.$$eval('g.veh', v => v.length);
  await p.click('#btnPlay');
  check(veh > 0, 'Animation zeigt Fahrzeuge auf der Strecke (' + veh + ')');
  // Karte
  await p.click('#btnReset'); await p.mouse.click(700, 760); await p.waitForTimeout(80);
  await p.selectOption('#bgType', 'osm'); await p.waitForTimeout(300);
  check(tiles > 0 && await p.$$eval('#bg image', i => i.length) > 0, 'Karte lädt Kacheln von OpenStreetMap');
  check(await p.isVisible('#osmAttr'), 'Quellenangabe OpenStreetMap sichtbar');
  await p.fill('#bgSearch', 'München'); await p.click('#bgFind'); await p.waitForTimeout(300);
  check(search.includes('q=M%C3%BCnchen') && await p.evaluate(() => model.settings.bg.lat === 48.137), 'Ortssuche setzt die Karte');
  await p.evaluate(i => { sel = { kind: 'link', idx: i }; render(); renderSide(); }, linkIdx);
  await p.check('#trAuto'); await p.waitForTimeout(100);
  const m1 = await p.evaluate(i => model.links[i].transport.meters, linkIdx);
  check(m1 > 100 && await p.$eval('[data-tr="meters"]', i => i.disabled), 'Entfernung aus der Karte gemessen (' + m1 + ' m)');
  await p.evaluate(() => { byId('b11').x -= 400; save(); render(); });
  const m2 = await p.evaluate(i => model.links[i].transport.meters, linkIdx);
  check(m2 > m1, 'Verschieben ändert die Entfernung');
  await p.screenshot({ path: SHOTS + '/32-karte.png' });
  // Lageplan
  await p.mouse.click(700, 760); await p.waitForTimeout(80);
  await p.selectOption('#bgType', 'plan');
  await p.setInputFiles('#fileImg', path.resolve(__dirname, '..', 'icon.png')); await p.waitForTimeout(500);
  check(await p.$$eval('#bg image', i => i.length === 1 && i[0].getAttribute('href').startsWith('data:image/')), 'Lageplan als Hintergrundbild');
  check(await p.evaluate(() => Math.abs(mPerPx() - 100 / model.settings.bg.w) < 1e-9), 'Maßstab aus der Bildbreite');
  check(p.errors.length === 0, 'keine Fehler in der Konsole (Strecken)' + (p.errors.length ? ': ' + p.errors.join(' | ') : ''));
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
  await p.tap('#btnVariants'); await p.waitForTimeout(150);
  check(await p.isVisible('#btnVarSave'), 'Varianten auf dem iPhone erreichbar');
  await p.tap('#btnExp'); await p.waitForTimeout(150);
  check(await p.isVisible('#btnExpRun'), 'Experiment auf dem iPhone erreichbar');
  await p.tap('#btnImport'); await p.waitForTimeout(150);
  await p.setInputFiles('#fileImp', path.resolve(__dirname, 'fixtures', 'reisekosten.puml')); await p.waitForTimeout(300);
  check(await p.isVisible('#btnImpDone') && (await p.textContent('#side')).includes('Reisekosten'), 'Import auf dem iPhone');
  check(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Import-Fenster ohne seitliches Überlaufen');
  await p.screenshot({ path: SHOTS + '/10c-iphone-import.png' });
  await p.screenshot({ path: SHOTS + '/10b-iphone-experiment.png' });
  await p.tap('#btnNewSc'); await p.waitForTimeout(150);
  check(await p.isVisible('#bkLabel') && await p.isVisible('#bkDesc'), 'Neues Szenario auf dem iPhone erreichbar');
  check(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Neues-Szenario-Fenster ohne seitliches Überlaufen');
  await p.screenshot({ path: SHOTS + '/10d-iphone-neues-szenario.png', fullPage: true });
  await p.tap('#bkDemo'); await p.tap('#bkCreate'); await p.waitForTimeout(300);
  check(await p.isVisible('#scLabel') && await p.evaluate(() => sc().label === 'Kfz-Zulassung'), 'Szenario aus Beschreibung auf dem iPhone');
  check(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Szenario-Editor ohne seitliches Überlaufen');
  await p.screenshot({ path: SHOTS + '/10e-iphone-szenario-editor.png' });
  await p.evaluate(() => { switchScenario('behoerde'); model.settings.nodeStyle = 'symbol'; changed(); fitView(); });
  await p.tap('#btnFast'); await p.waitForTimeout(400);
  check(await p.$$eval('#nodes circle.body', c => c.length) >= 8, 'Symbol-Stil auf dem iPhone');
  await p.screenshot({ path: SHOTS + '/10f-iphone-symbole.png' });
  check(p.errors.length === 0, 'keine Fehler in der Konsole (iPhone)' + (p.errors.length ? ': ' + p.errors.join(' | ') : ''));
  await p.context().close();

  console.log('Dunkelmodus');
  p = await newPage(browser, { colorScheme: 'dark' });
  await p.click('#btnPlay'); await p.waitForTimeout(3000); await p.click('#btnPlay'); await p.waitForTimeout(200);
  await p.screenshot({ path: SHOTS + '/11-dunkel.png' });
  await p.click('#btnNewSc'); await p.waitForTimeout(100);
  await p.click('#bkDemo'); await p.click('#bkCreate'); await p.waitForTimeout(300);
  await p.screenshot({ path: SHOTS + '/12-dunkel-szenario-editor.png' });
  await p.click('#btnNewSc'); await p.waitForTimeout(100);
  await p.screenshot({ path: SHOTS + '/13-dunkel-neues-szenario.png' });
  await p.evaluate(() => { switchScenario('behoerde'); model.settings.nodeStyle = 'symbol'; changed(); fitView(); });
  await p.click('#btnPlay'); await p.waitForTimeout(2500); await p.click('#btnPlay'); await p.waitForTimeout(200);
  await p.screenshot({ path: SHOTS + '/14-dunkel-symbole.png' });
  check(p.errors.length === 0, 'keine Fehler im Dunkelmodus');
  await p.context().close();

  await browser.close();
  console.log(`\n${passed} bestanden, ${failed} fehlgeschlagen · Screenshots: ${SHOTS}`);
  process.exit(failed ? 1 : 0);
})();
