// Tests für Engine und Szenarien. Ausführen: node --test simulator/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../engine.js');
const SC = require('../scenarios.js');

const clone = x => JSON.parse(JSON.stringify(x));
const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} statt ${expected} ± ${tol}`);

function line({ arrival, service, servers = 1, cap = 0, worker = 'mensch', efficiency = 80 }) {
  return {
    objects: [
      { id: 'a', type: 'source', name: 'Ein', dist: arrival },
      { id: 'q', type: 'queue', name: 'WS', capacity: cap },
      { id: 'w', type: 'activity', name: 'Platz', servers, dist: service, worker, efficiency },
      { id: 'z', type: 'sink', name: 'Aus' },
    ],
    links: [{ from: 'a', to: 'q' }, { from: 'q', to: 'w' }, { from: 'w', to: 'z' }],
  };
}

// Erlang-C: mittlere Wartezeit im M/M/c-System
function erlangCWq(lambda, mu, c) {
  const a = lambda / mu, rho = a / c;
  let sum = 0, term = 1;
  for (let k = 0; k < c; k++) { if (k) term *= a / k; sum += term; }
  const last = term * a / c;
  const pw = (last / (1 - rho)) / (sum + last / (1 - rho));
  return pw / (c * mu - lambda);
}

test('Verteilungen haben die richtigen Mittelwerte', () => {
  const rnd = S.mulberry32(42), N = 200000;
  const mean = d => { let s = 0; for (let i = 0; i < N; i++) s += S.sample(d, rnd); return s / N; };
  near(mean({ type: 'fest', a: 3 }), 3, 1e-9, 'fest');
  near(mean({ type: 'exp', a: 5 }), 5, 0.06, 'exp');
  near(mean({ type: 'gleich', a: 2, b: 8 }), 5, 0.03, 'gleich');
  near(mean({ type: 'normal', a: 10, b: 2 }), 10, 0.03, 'normal');
  near(mean({ type: 'dreieck', a: 2, b: 3, c: 7 }), 4, 0.03, 'dreieck');
  for (let i = 0; i < 1000; i++) assert.ok(S.sample({ type: 'normal', a: 1, b: 5 }, rnd) >= 0, 'nie negativ');
});

test('M/M/1 entspricht der Warteschlangentheorie', () => {
  const r = new S.Simulation(line({ arrival: { type: 'exp', a: 5 }, service: { type: 'exp', a: 4 } }),
    { duration: 400000, warmup: 2000, seed: 3 }).run();
  near(r.objects.q['Ø Wartezeit'], 16, 1.2, 'Wq');
  near(r.objects.w['Auslastung %'], 80, 1.5, 'Auslastung');
  near(r.overall['Ø Bestand im System'], 4, 0.35, 'L');
  near(r.overall['Ø Durchlaufzeit'], 20, 1.3, 'W');
});

test('M/M/3 entspricht Erlang-C', () => {
  const r = new S.Simulation(line({ arrival: { type: 'exp', a: 4 }, service: { type: 'exp', a: 10 }, servers: 3 }),
    { duration: 400000, warmup: 2000, seed: 9 }).run();
  const wq = erlangCWq(1 / 4, 1 / 10, 3);
  near(r.objects.q['Ø Wartezeit'], wq, wq * 0.1, 'Wq Erlang-C');
  near(r.objects.w['Auslastung %'], 83.3, 1.5, 'Auslastung');
});

test('gleicher Startwert → identisches Ergebnis, anderer → anderes', () => {
  const m = SC.behoerde.example(), o = { duration: 3000, seed: 5 };
  const a = new S.Simulation(m, o).run(), b = new S.Simulation(m, o).run(), c = new S.Simulation(m, { ...o, seed: 6 }).run();
  assert.deepEqual(a.overall, b.overall);
  assert.notDeepEqual(a.overall, c.overall);
});

test('Bot verkürzt die Bearbeitungszeit um den Effizienzfaktor', () => {
  const run = (worker, efficiency) => new S.Simulation(
    line({ arrival: { type: 'fest', a: 10 }, service: { type: 'fest', a: 6 }, worker, efficiency }), { duration: 1000 }).run();
  near(run('mensch', 80).objects.w['Ø Bearbeitungszeit'], 6, 1e-9, 'Mensch');
  near(run('bot', 50).objects.w['Ø Bearbeitungszeit'], 3, 1e-9, 'Bot 50 %');
  near(run('bot', 80).objects.w['Ø Bearbeitungszeit'], 1.2, 1e-9, 'Bot 80 %');
  near(run('bot', 100).objects.w['Ø Bearbeitungszeit'], 0, 1e-9, 'Bot 100 %');
  assert.equal(S.timeFactor({ worker: 'bot', efficiency: 150 }), 0, 'obere Grenze');
  assert.equal(S.timeFactor({ worker: 'bot', efficiency: -20 }), 1, 'untere Grenze');
  assert.equal(S.timeFactor({ worker: 'bot' }), 1 - 0.8, 'Standard 80 %');
  assert.equal(S.timeFactor({ worker: 'mensch', efficiency: 90 }), 1, 'Mensch ignoriert Faktor');
  assert.equal(S.timeFactor({ worker: 'extern', efficiency: 90 }), 1, 'Wartezeit ignoriert Faktor');
});

test('Tausch Mensch → Bot ändert die Ankünfte nicht (faire Vergleiche)', () => {
  const m = SC.behoerde.example(), bot = clone(m);
  bot.objects.find(o => o.id === 'b5').worker = 'bot';
  const o = { duration: 5000, seed: 11, record: true };
  const a = new S.Simulation(m, o).run(), b = new S.Simulation(bot, o).run();
  assert.equal(a.objects.b1['Erzeugt'], b.objects.b1['Erzeugt']);
  // Schritte vor dem Tausch verhalten sich identisch
  assert.deepEqual(a.objects.b3, b.objects.b3);
  assert.deepEqual(a.series.q.b2, b.series.q.b2);
});

test('prozentuale Weiterleitung trifft die Anteile', () => {
  const m = {
    objects: [{ id: 'a', type: 'source', name: 'E', dist: { type: 'exp', a: 1 } },
      { id: 'w', type: 'activity', name: 'W', servers: 1000, dist: { type: 'fest', a: 0 }, routing: 'prozent' },
      { id: 'z1', type: 'sink', name: 'Z1' }, { id: 'z2', type: 'sink', name: 'Z2' }],
    links: [{ from: 'a', to: 'w' }, { from: 'w', to: 'z1', weight: 70 }, { from: 'w', to: 'z2', weight: 30 }],
  };
  const r = new S.Simulation(m, { duration: 50000, seed: 2 }).run();
  const share = r.objects.z1['Fertig'] / (r.objects.z1['Fertig'] + r.objects.z2['Fertig']);
  near(share, 0.7, 0.01, 'Anteil 70 %');
});

test('Reihum verteilt abwechselnd', () => {
  const m = {
    objects: [{ id: 'a', type: 'source', name: 'E', dist: { type: 'fest', a: 1 }, routing: 'reihum' },
      { id: 'z1', type: 'sink', name: 'Z1' }, { id: 'z2', type: 'sink', name: 'Z2' }, { id: 'z3', type: 'sink', name: 'Z3' }],
    links: [{ from: 'a', to: 'z1' }, { from: 'a', to: 'z2' }, { from: 'a', to: 'z3' }],
  };
  const r = new S.Simulation(m, { duration: 300 }).run();
  assert.deepEqual([r.objects.z1['Fertig'], r.objects.z2['Fertig'], r.objects.z3['Fertig']], [100, 100, 100]);
});

test('begrenzte Kapazität: Abweisung und Blockieren', () => {
  const m = {
    objects: [{ id: 'a', type: 'source', name: 'E', dist: { type: 'fest', a: 1 } },
      { id: 'q', type: 'queue', name: 'Q', capacity: 2 },
      { id: 'w1', type: 'activity', name: 'W1', servers: 1, dist: { type: 'fest', a: 1 } },
      { id: 'q2', type: 'queue', name: 'Q2', capacity: 1 },
      { id: 'w2', type: 'activity', name: 'W2', servers: 1, dist: { type: 'fest', a: 3 } },
      { id: 'z', type: 'sink', name: 'Z' }],
    links: [{ from: 'a', to: 'q' }, { from: 'q', to: 'w1' }, { from: 'w1', to: 'q2' }, { from: 'q2', to: 'w2' }, { from: 'w2', to: 'z' }],
  };
  const r = new S.Simulation(m, { duration: 3000 }).run();
  assert.ok(r.objects.q['Max. Länge'] <= 2, 'Kapazität eingehalten');
  assert.ok(r.objects.q2['Max. Länge'] <= 1, 'Kapazität 2 eingehalten');
  assert.ok(r.objects.a['Abgewiesen'] > 1500, 'Überlauf wird abgewiesen');
  assert.ok(r.objects.w1['Blockiert %'] > 50, 'W1 ist blockiert');
  near(r.objects.w2['Auslastung %'], 100, 0.5, 'Engpass voll ausgelastet');
  assert.equal(r.bottleneck.id, 'w1', 'Engpass-Erkennung zählt Blockade mit');
});

test('Mengenbilanz bleibt bei Schleifen (Nachforderung) erhalten', () => {
  const m = SC.behoerde.example();
  const sim = new S.Simulation(m, { duration: 9600, seed: 4 });
  const r = sim.run();
  let inside = 0;
  for (const n of Object.values(sim.nodes)) {
    if (n.type === 'queue') inside += n.items.length;
    if (n.type === 'activity') inside += n.working + n.blocked.length;
  }
  const created = r.objects.b1['Erzeugt'] - r.objects.b1['Abgewiesen'];
  assert.equal(created, r.objects.b11['Fertig'] + inside, 'erzeugt = fertig + im System');
  assert.equal(r.overall['Bestand am Ende'], inside);
});

test('Aufwärmphase setzt Statistiken zurück', () => {
  const m = line({ arrival: { type: 'fest', a: 1 }, service: { type: 'fest', a: 0.5 } });
  const a = new S.Simulation(m, { duration: 1000 }).run(), b = new S.Simulation(m, { duration: 1000, warmup: 400 }).run();
  assert.equal(a.objects.z['Fertig'], 999); // der Antrag bei t = 1000 wird erst nach Laufzeitende fertig
  assert.equal(b.objects.z['Fertig'], 600);
  near(b.period, 600, 1e-9, 'Auswertungszeitraum');
});

test('Zeitreihe wird aufgezeichnet', () => {
  const r = new S.Simulation(SC.behoerde.example(), { duration: 3000, record: true }).run();
  assert.ok(r.series.t.length >= 290 && r.series.t.length <= 302, 'ca. 300 Messpunkte');
  assert.deepEqual(Object.keys(r.series.q).sort(), ['b2', 'b4', 'b7', 'b9']);
  assert.equal(r.series.q.b4.length, r.series.t.length);
});

test('Modellprüfung findet Fehler', () => {
  assert.deepEqual(S.validate(SC.behoerde.example()), []);
  const errs = S.validate({ objects: [{ id: 'x', type: 'activity', name: 'X' }], links: [] });
  assert.equal(errs.length, 4);
});

test('Versuche und gepaarter Vergleich', () => {
  const m = SC.behoerde.example(), o = { duration: 4800, warmup: 480, seed: 1 };
  const base = S.trials(m, o, 10);
  assert.equal(base.runs.length, 10);
  const d = base.overall['Ø Durchlaufzeit'];
  assert.ok(d.lo <= d.mean && d.mean <= d.hi);
  const same = S.pairedDiff(base.runs, S.trials(clone(m), o, 10).runs, r => r.overall['Ø Durchlaufzeit']);
  assert.equal(same.mean, 0); assert.equal(same.significant, false);
});

test('Behörde: Bot am Engpass hilft mehr als an einem unkritischen Schritt', () => {
  const m = SC.behoerde.example(), s = m.settings, o = { duration: s.duration, warmup: s.warmup, seed: 1 };
  const base = S.trials(m, o, 15);
  const swap = id => { const x = clone(m); x.objects.find(a => a.id === id).worker = 'bot'; return S.trials(x, o, 15); };
  const dlz = r => r.overall['Ø Durchlaufzeit'];
  const fach = S.pairedDiff(base.runs, swap('b8').runs, dlz);
  const bescheid = S.pairedDiff(base.runs, swap('b10').runs, dlz);
  const voll = swap('b5');
  assert.ok(fach.significant && fach.mean < 0, 'Bot in der Fachprüfung verkürzt signifikant');
  assert.ok(fach.mean < bescheid.mean * 3, 'Engpass-Tausch wirkt deutlich stärker');
  // Stauverlagerung: Bot bei Vollständigkeit → Korb vor der Fachprüfung wird voller
  assert.ok(voll.objects.b7['Ø Wartezeit'].mean > base.objects.b7['Ø Wartezeit'].mean, 'Stau verlagert sich');
});

test('alle Beispielszenarien sind gültig und lauffähig', () => {
  for (const [key, sc] of Object.entries(SC)) {
    const m = sc.example();
    assert.deepEqual(S.validate(m), [], key);
    const r = new S.Simulation(m, { duration: m.settings.duration, warmup: m.settings.warmup }).run();
    assert.ok(r.overall['Durchsatz gesamt'] > 0, key + ' liefert Durchsatz');
    for (const t of ['source', 'queue', 'activity', 'sink']) assert.ok(sc.names[t], key + ' Begriff ' + t);
  }
});
