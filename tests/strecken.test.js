// Tests für Strecken (Transport), Zusatz-Ausgaben und Produkte im Rechenkern. Ausführen: node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../engine.js');

const L = (from, to, extra = {}) => ({ from, to, weight: 100, ...extra });
const base = (links, more = []) => ({
  objects: [
    { id: 'e', type: 'source', name: 'Eingang', dist: { type: 'fest', a: 10 }, routing: 'erste', product: 'roh' },
    { id: 'a', type: 'activity', name: 'A', servers: 1, dist: { type: 'fest', a: 2 }, worker: 'mensch', routing: 'erste', product: 'teil' },
    { id: 'z', type: 'sink', name: 'Ende', routing: 'erste' },
    ...more,
  ], links,
});
const run = (m, o = {}) => new S.Simulation(m, { duration: 1000, seed: 1, ...o }).run();

test('Fahrzeit: Entfernung, Geschwindigkeit, Laden', () => {
  assert.equal(S.tripMinutes({ mode: 'auto', meters: 35000 }), 60);            // 35 km bei 35 km/h
  assert.equal(S.tripMinutes({ mode: 'auto', meters: 10000, kmh: 60, load: 5 }), 15);
  assert.equal(S.tripMinutes({ mode: 'band', meters: 30 }), 1);                // 30 m bei 1,8 km/h
  assert.equal(S.tripMinutes(null), 0);
});

test('Strecke verlängert die Durchlaufzeit genau um die Fahrzeit', () => {
  const ohne = run(base([L('e', 'a'), L('a', 'z')]));
  const mit = run(base([L('e', 'a'), L('a', 'z', { transport: { mode: 'auto', meters: 17500 } })]));   // 30 min
  assert.ok(Math.abs(ohne.overall['Ø Durchlaufzeit'] - 2) < 1e-9);
  assert.ok(Math.abs(mit.overall['Ø Durchlaufzeit'] - 32) < 1e-9);
  const tr = Object.values(mit.objects).find(r => r.type === 'transport');
  assert.equal(tr.name, 'Auto');
  assert.equal(tr.from, 'a'); assert.equal(tr.to, 'z');
  assert.ok(tr['Fahrten'] >= 95);
  assert.ok(Math.abs(tr['Ø Fahrzeit'] - 30) < 1e-9);
  assert.ok(Math.abs(tr['Kilometer'] - tr['Fahrten'] * 17.5) < 1e-9);
});

test('Zeiteinheit Stunden: Fahrzeit wird umgerechnet', () => {
  const m = base([L('e', 'a'), L('a', 'z', { transport: { mode: 'lkw', meters: 100000 } })]);   // 2 h
  m.objects[0].dist.a = 5; m.objects[1].dist.a = 0.5;
  const r = run(m, { unit: 'Stunden', duration: 500 });
  assert.ok(Math.abs(r.overall['Ø Durchlaufzeit'] - 2.5) < 1e-9);
});

test('Begrenzte Fahrzeuge mit Rückfahrt werden zum Engpass', () => {
  // alle 10 min ein Teil, Fahrt 30 min hin + 30 min zurück, 1 Fahrzeug → höchstens 1 Fahrt je 60 min
  const tr = { mode: 'auto', meters: 17500, vehicles: 1, back: true, costKm: 0.5 };
  const m = base([L('e', 'a'), L('a', 'z', { transport: tr })]);
  const r = run(m, { duration: 6000 });
  const t = Object.values(r.objects).find(x => x.type === 'transport');
  assert.ok(t['Fahrten'] <= 101 && t['Fahrten'] >= 98, 'Fahrten ' + t['Fahrten']);
  assert.ok(t['Auslastung Fahrzeuge %'] > 99);
  assert.ok(Math.abs(t['Kosten'] - t['Fahrten'] * 35 * 0.5) < 1e-6, 'Kosten mit Rückfahrt');
  assert.ok(r.overall['Kosten gesamt'] >= t['Kosten']);
  // mit 7 Fahrzeugen kein Stau mehr
  const r3 = run(base([L('e', 'a'), L('a', 'z', { transport: { ...tr, vehicles: 7 } })]), { duration: 6000 });
  assert.ok(Object.values(r3.objects).find(x => x.type === 'transport')['Fahrten'] >= 595);
});

test('Förderband (unbegrenzt) mit Schwankung', () => {
  const r = run(base([L('e', 'a'), L('a', 'z', { transport: { mode: 'band', meters: 60, vary: 20 } })]), { duration: 3000 });
  const t = Object.values(r.objects).find(x => x.type === 'transport');
  assert.ok(Math.abs(t['Ø Fahrzeit'] - 2) < 0.1);
  assert.equal(t['Auslastung Fahrzeuge %'], undefined);
});

test('Produkte: Start-Produkt, Ergebnis eines Schritts und Zusatz-Ausgabe', () => {
  const m = base([L('e', 'a'), L('a', 'z'), { from: 'a', to: 'reg', copy: true, product: 'daten', qty: 2 }],
    [{ id: 'reg', type: 'sink', name: 'Register', routing: 'erste' }]);
  const r = run(m);
  assert.equal(r.products.teil.count, r.overall['Durchsatz gesamt']);
  assert.equal(r.products.daten.count, 2 * r.overall['Durchsatz gesamt']);
  assert.equal(r.products.daten['Ø Durchlaufzeit'], null);
  assert.ok(Math.abs(r.products.teil['Ø Durchlaufzeit'] - 2) < 1e-9);
  assert.equal(r.objects.reg['Nebenprodukte'], r.products.daten.count);
  assert.equal(r.objects.reg['Fertig'], 0, 'Nebenprodukte zählen nicht als fertige Fälle');
  assert.equal(r.objects.a['Zusatz-Ausgaben'], r.products.daten.count);
  assert.ok(r.overall['Bestand am Ende'] <= 1);
  assert.deepEqual(S.validate(m), []);
});

test('Ohne Ergebnis-Produkt bleibt das Start-Produkt', () => {
  const m = base([L('e', 'a'), L('a', 'z')]); delete m.objects[1].product;
  assert.ok(run(m).products.roh.count > 0);
});

test('Zusatz-Ausgabe zählt nicht als Weiterleitung (Prüfung)', () => {
  const m = base([L('e', 'a'), { from: 'a', to: 'z', copy: true }]);
  assert.match(S.validate(m).join(), /„A“ hat keine ausgehende Verbindung/);
});

test('Nebenprodukte durchlaufen weitere Schritte, ohne Bestand und Durchsatz zu verfälschen', () => {
  const m = base([L('e', 'a'), L('a', 'z'), { from: 'a', to: 'b', copy: true, product: 'brief' }, L('b', 'post', { transport: { mode: 'post', meters: 1000 } })],
    [{ id: 'b', type: 'activity', name: 'Kuvertieren', servers: 1, dist: { type: 'fest', a: 1 }, worker: 'bot', routing: 'erste' },
     { id: 'post', type: 'sink', name: 'Versand', routing: 'erste' }]);
  const r = run(m, { duration: 2000 });
  assert.ok(r.products.brief.count > 190);
  assert.ok(Math.abs(r.overall['Ø Durchlaufzeit'] - 2) < 1e-9);
  assert.ok(r.overall['Ø Bestand im System'] < 0.3);
});

test('Bus als Verkehrsmittel', () => {
  assert.equal(S.tripMinutes({ mode: 'bus', meters: 65000 }), 60);
  assert.equal(S.MODES.bus.icon, '🚌');
});

test('Szenario Betrugs-Roundtrip: Rundreise, Geld als Ergebnis, Bot-Variante deckt mehr auf', () => {
  const SC = require('../scenarios.js');
  const m = SC.roundtrip.example();
  assert.deepEqual(S.validate(m), []);
  // Busstrecken Rumänien → München → Berlin → Düsseldorf → Rumänien
  const busKm = m.links.filter(l => l.transport && l.transport.mode === 'bus' && !l.from.endsWith('_vk')).map(l => [l.from, l.to, l.transport.meters / 1000]);
  assert.deepEqual(busKm, [['ro', 'm_an', 1300], ['m_ab', 'b_an', 585], ['b_ab', 'd_an', 560], ['d_ab', 'heim', 1950]]);
  const bot = m.variants.find(v => v.name === 'Bot-Datenabgleich').snap;
  assert.deepEqual(S.validate(bot), []);
  assert.equal(bot.objects.filter(o => o.worker === 'bot').length, 6);
  const opts = { ...m.settings, seed: 1 };
  const a = S.trials(m, opts, 5), b = S.trials(bot, opts, 5);
  assert.equal(a.objects.ro['Erzeugt'].mean, 13 * 40, 'jeden Montag ein Bus mit 40 Personen');
  assert.ok(a.products.geld.count.mean > 1000, 'Anlaufstellen bringen Geld');
  assert.ok(a.objects.kasse['Nebenprodukte'].mean === a.products.geld.count.mean, 'alles Geld landet in der Kasse in Rumänien');
  assert.ok(b.products.geld.count.mean < a.products.geld.count.mean, 'mit Bot weniger Geld für die Bande');
  assert.ok(b.products.verfahren.count.mean > 1.5 * a.products.verfahren.count.mean, 'mit Bot deutlich mehr Verfahren');
});
