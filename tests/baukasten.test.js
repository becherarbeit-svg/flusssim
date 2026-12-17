// Tests für den Szenario-Baukasten (eigene Szenarien, Prompt-Vorlage, Szenario aus einer Beschreibung).
// Ausführen: node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../importer.js');
const B = require('../baukasten.js');
const S = require('../engine.js');

const run = m => new S.Simulation({ objects: m.objects, links: m.links },
  { duration: m.settings.duration, warmup: m.settings.warmup, seed: 1, calendar: m.settings.calendar, unit: m.settings.unit }).run();
const byName = (m, n) => m.objects.find(o => o.name === n);

test('Szenario-Definition wird bereinigt', () => {
  const d = B.sanitizeDef({ label: '  Wohngeld  ', base: 'unsinn', names: { source: 'Post', queue: '', foo: 'x' },
    costs: { costHour: '70', botMonth: -5, botCase: 'abc' }, icons: { bot: '🤖', unbekannt: 'x' }, colors: { bot: '#ABCDEF', mensch: 'rot' }, key: 'boese' });
  assert.equal(d.label, 'Wohngeld');
  assert.equal(d.base, 'behoerde');
  assert.deepEqual(d.names, { source: 'Post' });
  assert.deepEqual(d.costs, { costHour: 70, botMonth: 0 });
  assert.deepEqual(d.icons, { bot: '🤖' });
  assert.deepEqual(d.colors, { bot: '#abcdef' });
  assert.equal(d.key, undefined);
  assert.equal(B.sanitizeDef(null).label, 'Eigenes Szenario');
});

test('Prompt enthält Beschreibung, Format und Regeln', () => {
  const p = B.buildPrompt('Bei uns kommen 40 Anträge am Tag an.');
  assert.match(p, /40 Anträge am Tag/);
  assert.match(p, /"format": "flowtomation-szenario"/);
  assert.match(p, /NUR mit einem JSON-Objekt/);
  assert.match(p, /Minuten/);
  // das Beispiel im Prompt ist selbst gültig
  assert.doesNotThrow(() => B.fromDescription(B.extractJSON(p.slice(p.indexOf('{'), p.indexOf('Regeln:')))));
});

test('JSON aus einer KI-Antwort herauslösen (Codeblock, Text drumherum, typische Fehler)', () => {
  const j = { format: 'flowtomation-szenario', schritte: [] };
  assert.deepEqual(B.extractJSON('Gern! Hier ist das Szenario:\n```json\n' + JSON.stringify(j) + '\n```\nViel Erfolg'), j);
  assert.deepEqual(B.extractJSON('{ "a": 1, "b": [1, 2,], }'), { a: 1, b: [1, 2] });
  assert.throws(() => B.extractJSON('Leider kann ich das nicht.'), /kein JSON/);
  assert.throws(() => B.extractJSON('{ "a": }'), /fehlerhaft/);
});

test('Beispiel-Beschreibung wird zu einem lauffähigen Modell mit Körben und Clearing', () => {
  const r = B.fromDescription(B.EXAMPLE);
  const m = r.model;
  assert.deepEqual(r.warnings, []);
  assert.equal(r.needsVolume, false);
  assert.equal(r.def.label, 'Kfz-Zulassung');
  assert.equal(r.def.item, 'Antrag');
  assert.equal(r.def.icons.sink, '✅');
  assert.equal(r.def.costs.costHour, 60);
  assert.deepEqual(S.validate(m), []);
  // Körbe vor Menschen, nicht vor Wartezeiten
  assert.ok(byName(m, 'Korb: Unterlagen prüfen'));
  assert.ok(byName(m, 'Korb: Bescheid erstellen'));
  assert.ok(!m.objects.some(o => o.name === 'Korb: Rückfrage beim Halter'));
  const pruef = byName(m, 'Unterlagen prüfen');
  assert.equal(pruef.servers, 2);
  assert.deepEqual(pruef.dist, { type: 'dreieck', a: 4, b: 8, c: 15 });
  assert.equal(pruef.routing, 'prozent');
  assert.deepEqual(m.links.filter(l => l.from === pruef.id && !l.error).map(l => l.weight).sort(), [15, 85]);
  // Rückfrage geht zurück in den Korb, nicht direkt an den Arbeitsplatz
  const rf = byName(m, 'Rückfrage beim Halter');
  assert.equal(rf.worker, 'extern');
  assert.equal(m.links.find(l => l.from === rf.id).to, byName(m, 'Korb: Unterlagen prüfen').id);
  // Fehlerquote → Clearing
  assert.ok(m.objects.some(o => o.clearing));
  assert.ok(m.links.some(l => l.error && l.from === pruef.id));
  // Dienstzeiten → Kalender und Aufkommensprofil
  assert.equal(m.settings.calendar.on, true);
  assert.equal(m.settings.calendar.workStart, 450);
  assert.equal(m.settings.calendar.workEnd, 930);
  const src = m.objects.find(o => o.type === 'source');
  assert.equal(src.profile.hours[3], 0);
  assert.equal(src.profile.hours[10], 100);
  assert.equal(src.profile.days[6], 0);
  // alle Objekte haben eine Position, keine überlappt
  const pos = new Set(m.objects.map(o => o.x + ',' + o.y));
  assert.equal(pos.size, m.objects.length);
  // Produkte, Zusatz-Ausgabe und Strecke
  assert.deepEqual(m.settings.products.map(p => p.id), ['antrag', 'bescheid', 'datensatz']);
  assert.equal(src.product, 'antrag');
  assert.equal(byName(m, 'Bescheid erstellen').product, 'bescheid');
  const copy = m.links.find(l => l.copy);
  assert.equal(copy.product, 'datensatz');
  assert.equal(copy.to, byName(m, 'Fahrzeugregister').id);
  assert.deepEqual(m.links.find(l => l.transport).transport, { mode: 'post', meters: 2000 });
  assert.equal(r.def.icons.item, '📄');
  const res = run(m);
  assert.ok(res.overall['Durchsatz gesamt'] > 100, 'Fälle kommen durch');
  assert.ok(res.products.bescheid.count > 100 && res.products.datensatz.count >= res.products.bescheid.count);
});

test('Darstellung, unbekannte Produkte und Strecken ohne Entfernung', () => {
  const r = B.fromDescription({ darstellung: 'Symbole', produkte: [{ id: 'x', name: 'Teil', art: 'physisch' }, { id: 'x' }],
    schritte: [{ id: 'e', typ: 'eingang', abstand: 5, produkt: 'gibtsnicht' }, { id: 's', typ: 'arbeitsplatz', name: 'S', dauer: 3, ergebnis: 'x' },
      { id: 'a', typ: 'ausgang', name: 'A' }],
    verbindungen: [{ von: 'e', nach: 's', zusatz: true }, { von: 'e', nach: 's' }, { von: 's', nach: 'a', strecke: { mittel: 'Förderband' } }] });
  assert.equal(r.def.style, 'symbol');
  assert.deepEqual(r.model.settings.products, [{ id: 'x', name: 'Teil', kind: 'physisch', icon: '📦' }]);
  assert.ok(!r.model.links.some(l => l.copy || l.transport));
  const w = r.warnings.join('\n');
  assert.match(w, /gibtsnicht/);
  assert.match(w, /nur an Arbeitsplätzen/);
  assert.match(w, /keine Entfernung/);
  const r2 = B.fromDescription({ schritte: [{ id: 'e', typ: 'eingang' }, { id: 'a', typ: 'ausgang' }],
    verbindungen: [{ von: 'e', nach: 'a', strecke: { mittel: 'Förderband', meter: 30 } }] });
  assert.equal(r2.model.links[0].transport.mode, 'band');
  assert.equal(B.sanitizeDef({ style: 'symbol', icons: { item: 'data:image/png;base64,AAAA', bot: 'data:text/html;base64,AAAA' } }).icons.item, 'data:image/png;base64,AAAA');
  assert.ok(!B.sanitizeDef({ icons: { bot: 'data:text/html;base64,AAAA' } }).icons.bot.startsWith('data:image'), 'nur Bilder als Data-URL');
});

test('Lückenhafte Beschreibung: fehlende Anteile, Ausgang, Dauer und unbekannte Angaben', () => {
  const r = B.fromDescription({
    name: 'Werkstatt', grafik: 'Fertigung', zeiteinheit: 'Minuten', dienstzeiten: null,
    schritte: [
      { id: 'a', typ: 'eingang', name: 'Aufträge' },
      { id: 'b', typ: 'arbeitsplatz', name: 'Prüfen', besetzung: 'KI' },
      { id: 'c', typ: 'arbeitsplatz', name: 'Reparieren', besetzung: 'Zauberer', dauer: 30 },
      { id: 'd', typ: 'arbeitsplatz', name: 'Ersatzteil bestellen', besetzung: 'wartezeit', dauer: { typisch: 600 } },
      { id: 'x', typ: 'kaffeepause', name: 'Pause' },
    ],
    verbindungen: [{ von: 'a', nach: 'b' }, { von: 'b', nach: 'c', anteil: 70 }, { von: 'b', nach: 'd' }, { von: 'd', nach: 'c' }, { von: 'c', nach: 'zzz' }],
  });
  const m = r.model;
  assert.equal(r.def.base, 'fertigung');
  assert.equal(r.needsVolume, true);
  assert.equal(m.settings.calendar.on, false);
  assert.equal(byName(m, 'Prüfen').worker, 'bot');
  assert.equal(byName(m, 'Reparieren').worker, 'mensch');
  assert.deepEqual(byName(m, 'Reparieren').dist, { type: 'dreieck', a: 18, b: 30, c: 48 });
  assert.deepEqual(byName(m, 'Ersatzteil bestellen').dist, { type: 'exp', a: 600 });
  assert.ok(byName(m, 'Puffer: Prüfen'), 'Warteschlangen heißen wie im Grafik-Stil Fertigung');
  const pr = byName(m, 'Prüfen');
  assert.deepEqual(m.links.filter(l => l.from === pr.id).map(l => l.weight), [70, 30]);
  assert.ok(m.objects.some(o => o.type === 'sink'), 'Ausgang ergänzt');
  assert.deepEqual(S.validate(m), []);
  const w = r.warnings.join('\n');
  assert.match(w, /kaffeepause/);
  assert.match(w, /Zauberer/);
  assert.match(w, /zzz/);
  assert.match(w, /keinen Ausgang/);
  assert.match(w, /keine Dauer/);
  assert.ok(run(m).overall['Durchsatz gesamt'] > 0);
});

test('Anteile, die nicht 100 ergeben, werden umgerechnet', () => {
  const r = B.fromDescription({ schritte: [
    { id: 'e', typ: 'eingang', abstand: 5 }, { id: 's', typ: 'arbeitsplatz', name: 'S', dauer: 3 },
    { id: 'a', typ: 'ausgang', name: 'A' }, { id: 'b', typ: 'ausgang', name: 'B' }, { id: 'c', typ: 'ausgang', name: 'C' }],
  verbindungen: [{ von: 'e', nach: 's' }, { von: 's', nach: 'a', anteil: 50 }, { von: 's', nach: 'b', anteil: 50 }, { von: 's', nach: 'c', anteil: 50 }] });
  const ws = r.model.links.filter(l => l.from === byName(r.model, 'S').id).map(l => l.weight);
  assert.equal(ws.reduce((a, b) => a + b, 0), 100);
  assert.match(r.warnings.join(), /150 %/);
});

test('Keine Beschreibung oder kein Eingang: verständliche Fehler', () => {
  assert.throws(() => B.fromDescription({ name: 'x' }), /schritte/);
  assert.throws(() => B.fromDescription({ schritte: [{ typ: 'ausgang', name: 'Ende' }] }), /keinen Eingang/);
  assert.equal(B.isScenarioJSON({ objects: [], links: [] }), false);
  assert.equal(B.isScenarioJSON(B.EXAMPLE), true);
});
