// Tests für Engine und Szenarien. Ausführen: node --test simulator/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../engine.js');
const SC = require('../scenarios.js');

const clone = x => JSON.parse(JSON.stringify(x));
// Simulationsoptionen wie in der App (inkl. Kalender)
const optsOf = (m, extra = {}) => ({ duration: m.settings.duration, warmup: m.settings.warmup, calendar: m.settings.calendar, seed: 1, ...extra });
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
  const m = SC.behoerde.example(), o = optsOf(m, { duration: 20000, seed: 5 });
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
  const o = optsOf(m, { seed: 11, record: true });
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
  const sim = new S.Simulation(m, optsOf(m, { seed: 4, warmup: 0 }));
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
  const m = SC.behoerde.example(), r = new S.Simulation(m, optsOf(m, { record: true })).run();
  assert.ok(r.series.t.length >= 595 && r.series.t.length <= 602, 'ca. 600 Messpunkte im Kalendermodus');
  assert.deepEqual(Object.keys(r.series.q).sort(), ['b2', 'b4', 'b7', 'b9', 'c1']);
  assert.equal(r.series.q.b4.length, r.series.t.length);
});

test('Modellprüfung findet Fehler', () => {
  assert.deepEqual(S.validate(SC.behoerde.example()), []);
  const errs = S.validate({ objects: [{ id: 'x', type: 'activity', name: 'X' }], links: [] });
  assert.equal(errs.length, 4);
});

test('Versuche und gepaarter Vergleich', () => {
  const m = SC.behoerde.example(), o = optsOf(m, { duration: 20160, warmup: 2880 });
  const base = S.trials(m, o, 10);
  assert.equal(base.runs.length, 10);
  const d = base.overall['Ø Durchlaufzeit'];
  assert.ok(d.lo <= d.mean && d.mean <= d.hi);
  const same = S.pairedDiff(base.runs, S.trials(clone(m), o, 10).runs, r => r.overall['Ø Durchlaufzeit']);
  assert.equal(same.mean, 0); assert.equal(same.significant, false);
});

test('Behörde: Bot am Engpass hilft mehr als an einem unkritischen Schritt', () => {
  const m = SC.behoerde.example(), o = optsOf(m);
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
    const r = new S.Simulation(m, optsOf(m)).run();
    assert.ok(r.overall['Durchsatz gesamt'] > 0, key + ' liefert Durchsatz');
    for (const t of ['source', 'queue', 'activity', 'sink']) assert.ok(sc.names[t], key + ' Begriff ' + t);
  }
});

// ---------- Kalender, Dienstzeiten, Aufkommensprofil ----------
const OFFICE = { on: true, workStart: 480, workEnd: 960, workDays: [1, 1, 1, 1, 1, 0, 0] };
const D = S.DAY;

test('Kalender: Dienstzeiten, nächster Dienstbeginn, Arbeitszeit über Nacht und Wochenende', () => {
  const c = new S.Calendar(OFFICE);
  assert.equal(c.onDuty(8 * 60), true, 'Mo 08:00 im Dienst');
  assert.equal(c.onDuty(16 * 60), false, 'Mo 16:00 Feierabend');
  assert.equal(c.onDuty(5 * D + 10 * 60), false, 'Sa 10:00 frei');
  assert.equal(c.nextStart(17 * 60), D + 480, 'Mo abends → Di 08:00');
  assert.equal(c.nextStart(4 * D + 17 * 60), 7 * D + 480, 'Fr abends → Mo 08:00');
  assert.equal(c.addWork(15 * 60, 120), D + 480 + 60, '2 h ab Mo 15:00 → Di 09:00');
  assert.equal(c.addWork(4 * D + 15 * 60, 90), 7 * D + 480 + 30, 'über das Wochenende');
  assert.equal(c.between(0, 7 * D), 5 * 8 * 60, '40 Stunden pro Woche');
  assert.equal(new S.Calendar({ on: true, workStart: 480, workEnd: 960, workDays: [0, 0, 0, 0, 0, 0, 0] }).nextStart(0), Infinity);
});

function shiftLine(worker, arrivalAt) {
  return {
    objects: [
      { id: 'a', type: 'source', name: 'E', dist: { type: 'fest', a: arrivalAt }, limit: 1 },
      { id: 'q', type: 'queue', name: 'Q' },
      { id: 'w', type: 'activity', name: 'W', servers: 1, dist: { type: 'fest', a: 60 }, worker, efficiency: 0 },
      { id: 'z', type: 'sink', name: 'Z' }],
    links: [{ from: 'a', to: 'q' }, { from: 'q', to: 'w' }, { from: 'w', to: 'z' }],
  };
}
test('Menschen arbeiten nur in der Dienstzeit, Bots rund um die Uhr', () => {
  // Antrag kommt Mo 20:00 an, 60 min Bearbeitung
  const human = new S.Simulation(shiftLine('mensch', 20 * 60), { duration: 3 * D, calendar: OFFICE }).run();
  near(human.objects.z['Max. Durchlaufzeit'], (D + 480 + 60) - 20 * 60, 1e-9, 'Mensch: Start Di 08:00, fertig 09:00');
  near(human.objects.q['Max. Wartezeit'], D + 480 - 20 * 60, 1e-9, 'wartet über Nacht im Korb');
  const bot = new S.Simulation(shiftLine('bot', 20 * 60), { duration: 3 * D, calendar: OFFICE }).run();
  near(bot.objects.z['Max. Durchlaufzeit'], 60, 1e-9, 'Bot arbeitet nachts');
  const ext = new S.Simulation(shiftLine('extern', 20 * 60), { duration: 3 * D, calendar: OFFICE }).run();
  near(ext.objects.z['Max. Durchlaufzeit'], 60, 1e-9, 'externe Wartezeit läuft auch nachts');
  // ohne Kalender verhält sich der Mensch wie bisher
  const plain = new S.Simulation(shiftLine('mensch', 20 * 60), { duration: 3 * D }).run();
  near(plain.objects.z['Max. Durchlaufzeit'], 60, 1e-9, 'ohne Kalender keine Dienstzeiten');
});

test('angefangene Arbeit ruht nach Dienstschluss und läuft am nächsten Morgen weiter', () => {
  const r = new S.Simulation(shiftLine('mensch', 15 * 60 + 30), { duration: 3 * D, calendar: OFFICE }).run();
  // Start 15:30, 30 min bis 16:00, Rest 30 min ab Di 08:00
  near(r.objects.z['Max. Durchlaufzeit'], (D + 480 + 30) - (15 * 60 + 30), 1e-9, 'Fertig Di 08:30');
  near(r.objects.w['Ø Bearbeitungszeit'], 60, 1e-9, 'Bearbeitungszeit zählt nur Arbeitszeit');
});

test('Auslastung bezieht sich bei Menschen auf die Dienstzeit', () => {
  // Jede Stunde ein Antrag, 30 min Arbeit → im Dienst gut ausgelastet, über Nacht stapelt sich Arbeit
  const m = line({ arrival: { type: 'fest', a: 60 }, service: { type: 'fest', a: 30 } });
  const r = new S.Simulation(m, { duration: 4 * WEEKS(), warmup: WEEKS(), calendar: OFFICE }).run();
  // 168 Anträge/Woche × 30 min = 84 h Arbeit, aber nur 40 h Dienst → dauerhaft voll ausgelastet
  near(r.objects.w['Auslastung %'], 100, 0.5, 'Mensch: 100 % der Dienstzeit');
  assert.ok(r.objects.q['Aktuell'] > 100, 'Rückstau wächst');
  const b = new S.Simulation(clone(m), { duration: 4 * WEEKS(), warmup: WEEKS(), calendar: OFFICE }).run();
  assert.deepEqual(b.objects.w['Auslastung %'], r.objects.w['Auslastung %']);
  m.objects[2].worker = 'bot'; m.objects[2].efficiency = 0;
  const bot = new S.Simulation(m, { duration: 4 * WEEKS(), warmup: WEEKS(), calendar: OFFICE }).run();
  near(bot.objects.w['Auslastung %'], 50, 0.5, 'Bot: 50 % rund um die Uhr');
});
function WEEKS() { return S.WEEK; }

test('Aufkommensprofil: Uhrzeit und Wochentag steuern die Ankünfte', () => {
  const hours = Array(24).fill(0); hours[9] = 100; hours[14] = 300;
  const days = [200, 100, 100, 100, 100, 0, 0];
  const m = {
    objects: [{ id: 'a', type: 'source', name: 'E', dist: { type: 'exp', a: 2 }, profile: { hours, days } },
      { id: 'z', type: 'sink', name: 'Z' }],
    links: [{ from: 'a', to: 'z' }],
  };
  const sim = new S.Simulation(m, { duration: 20 * S.WEEK, calendar: OFFICE, seed: 3 });
  const byHour = Array(24).fill(0), byDay = Array(7).fill(0);
  sim.nodes.z.accept = function (item) { byHour[Math.floor((item.born % D) / 60)]++; byDay[Math.floor(item.born / D) % 7]++; };
  sim.run();
  const total = byHour.reduce((a, v) => a + v, 0);
  assert.equal(byHour[9] + byHour[14], total, 'nur in den Stunden mit Aufkommen');
  near(byHour[14] / byHour[9], 3, 0.15, '14 Uhr dreimal so stark wie 9 Uhr');
  assert.equal(byDay[5] + byDay[6], 0, 'am Wochenende nichts');
  near(byDay[0] / byDay[1], 2, 0.15, 'Montag doppelt so stark');
  const expected = S.weeklyVolume(m.objects[0]) * 20;
  near(total, expected, expected * 0.03, 'Wochenvolumen wie berechnet');
});

test('Aufkommensprofil mit fester Zwischenankunftszeit überspringt ruhige Stunden', () => {
  const hours = Array(24).fill(0); hours[10] = 100;
  const m = {
    objects: [{ id: 'a', type: 'source', name: 'E', dist: { type: 'fest', a: 10 }, profile: { hours, days: Array(7).fill(100) } },
      { id: 'z', type: 'sink', name: 'Z' }],
    links: [{ from: 'a', to: 'z' }],
  };
  const r = new S.Simulation(m, { duration: 7 * D, calendar: OFFICE }).run();
  assert.ok(r.objects.a['Erzeugt'] >= 6 * 7 && r.objects.a['Erzeugt'] <= 7 * 7, 'ca. 6–7 pro Tag in der 10-Uhr-Stunde: ' + r.objects.a['Erzeugt']);
  const allZero = { ...m, objects: [{ ...m.objects[0], profile: { hours: Array(24).fill(0), days: Array(7).fill(100) } }, m.objects[1]] };
  assert.equal(new S.Simulation(allZero, { duration: 7 * D, calendar: OFFICE }).run().objects.a['Erzeugt'], 0, 'Profil 0 → keine Ankünfte, kein Hängen');
});

test('Behörde mit Dienstzeiten: Bots nutzen die Nacht, Stau verlagert sich', () => {
  const m = SC.behoerde.example(), o = optsOf(m);
  const base = S.trials(m, o, 10);
  const scan = clone(m); scan.objects.find(a => a.id === 'b3').worker = 'bot';
  const t = S.trials(scan, o, 10);
  // Scan-Bot arbeitet nachts → Posteingang leer, dafür wartet mehr im Korb vor der (menschlichen) Prüfung
  assert.ok(t.objects.b2['Ø Wartezeit'].mean < base.objects.b2['Ø Wartezeit'].mean * 0.1, 'Posteingang wird nachts abgearbeitet');
  assert.ok(t.objects.b4['Ø Wartezeit'].mean > base.objects.b4['Ø Wartezeit'].mean * 1.5, 'Korb: Prüfung staut sich stattdessen');
  const all = clone(m); for (const a of all.objects) if (a.type === 'activity' && a.worker === 'mensch') a.worker = 'bot';
  const d = S.pairedDiff(base.runs, S.trials(all, o, 10).runs, r => r.overall['Ø Durchlaufzeit']);
  assert.ok(d.significant && d.mean < -0.5 * base.overall['Ø Durchlaufzeit'].mean, 'Vollautomatisierung mehr als halbiert die Durchlaufzeit');
});

// ---------- Fehlerquoten von Bots und Clearing ----------
function errModel({ errorRate = 20, worker = 'bot', q2cap = 0, w2 = 1, arrival = { type: 'exp', a: 10 } } = {}) {
  return {
    objects: [
      { id: 'a', type: 'source', name: 'E', dist: arrival },
      { id: 'q', type: 'queue', name: 'Q' },
      { id: 'b', type: 'activity', name: 'Bot', servers: 1, dist: { type: 'fest', a: 2 }, worker, efficiency: 50, errorRate, routing: 'prozent' },
      { id: 'q2', type: 'queue', name: 'Q2', capacity: q2cap },
      { id: 'w2', type: 'activity', name: 'W2', servers: 1, dist: { type: 'fest', a: w2 } },
      { id: 'z2', type: 'sink', name: 'Z2' },
      { id: 'z1', type: 'sink', name: 'Z1' },
      { id: 'cq', type: 'queue', name: 'Korb: Clearing' },
      { id: 'c', type: 'activity', name: 'Clearing', servers: 1, dist: { type: 'fest', a: 3 }, clearing: true },
    ],
    links: [{ from: 'a', to: 'q' }, { from: 'q', to: 'b' }, { from: 'b', to: 'z1', weight: 70 }, { from: 'b', to: 'q2', weight: 30 },
      { from: 'q2', to: 'w2' }, { from: 'w2', to: 'z2' }, { from: 'cq', to: 'c' }, { from: 'b', to: 'cq', error: true }],
  };
}
function inSystem(sim) {
  let n = 0;
  for (const x of Object.values(sim.nodes)) {
    if (x.type === 'queue') n += x.items.length;
    if (x.type === 'activity') n += x.working + x.blocked.length;
  }
  return n;
}

test('Fehlerquote: Anteil der Klärfälle, Rückgabe an die richtigen Nachfolger, Mengenbilanz', () => {
  const sim = new S.Simulation(errModel({ errorRate: 20 }), { duration: 300000, seed: 8 });
  const r = sim.run();
  near(r.objects.b['Klärfälle'] / r.objects.b['Bearbeitet'], 0.2, 0.01, 'Klärfall-Quote');
  near(r.objects.c['Bearbeitet'], r.objects.b['Klärfälle'], 3, 'Clearing bearbeitet alle Klärfälle');
  const done = r.objects.z1['Fertig'] + r.objects.z2['Fertig'];
  near(r.objects.z1['Fertig'] / done, 0.7, 0.01, 'Aufteilung 70/30 bleibt nach dem Clearing erhalten');
  near(r.overall['Anteil mit Clearing %'], 20, 1, 'Anteil mit Clearing');
  assert.equal(r.objects.a['Erzeugt'], done + inSystem(sim), 'erzeugt = fertig + im System');
});

test('Fehlerquote gilt nur für Bots; ohne Quote kein Clearing', () => {
  const human = new S.Simulation(errModel({ errorRate: 40, worker: 'mensch' }), { duration: 50000, seed: 1 }).run();
  assert.equal(human.objects.c['Bearbeitet'], 0, 'Mensch macht keine Bot-Fehler');
  const zero = new S.Simulation(errModel({ errorRate: 0 }), { duration: 50000, seed: 1 }).run();
  assert.equal(zero.objects.c['Bearbeitet'], 0);
  assert.equal(zero.objects.b['Klärfälle'], 0);
});

test('Fehlerquote verändert die Ankünfte nicht (faire Vergleiche)', () => {
  const a = new S.Simulation(errModel({ errorRate: 0 }), { duration: 20000, seed: 4 }).run();
  const b = new S.Simulation(errModel({ errorRate: 30 }), { duration: 20000, seed: 4 }).run();
  assert.equal(a.objects.a['Erzeugt'], b.objects.a['Erzeugt']);
  assert.equal(a.objects.b['Bearbeitet'], b.objects.b['Bearbeitet']);
});

test('Clearing wartet bei vollem Nachfolger und gibt später weiter (kein Verklemmen)', () => {
  // Nachfolger mit Kapazität 1 und langsamer Bearbeitung → Clearing muss blockieren und nachfassen
  // 30 Fälle auf einen Schlag, alles muss durch Q2 (Kapazität 1) und W2 (9 min)
  const m = errModel({ errorRate: 50, q2cap: 1, w2: 9, arrival: { type: 'fest', a: 1 } });
  m.objects[0].limit = 30;
  m.links.find(l => l.from === 'b' && l.to === 'z1').weight = 0;
  const sim = new S.Simulation(m, { duration: 2000, seed: 2 });
  const r = sim.run();
  assert.ok(r.objects.c['Blockiert %'] > 0, 'Clearing musste warten (blockiert)');
  assert.ok(r.objects.b['Klärfälle'] > 5, 'genug Klärfälle');
  assert.equal(inSystem(sim), 0, 'am Ende ist alles abgearbeitet – nichts klemmt');
  assert.equal(r.objects.z2['Fertig'], 30);
  assert.equal(r.objects.a['Erzeugt'], r.objects.z2['Fertig'] + r.objects.z1['Fertig'] + inSystem(sim), 'Mengenbilanz');
});

test('Modellprüfung: Fehlerquote ohne Ziel, Clearing ohne eigenen Ausgang', () => {
  const m = errModel({ errorRate: 10 });
  assert.deepEqual(S.validate(m), [], 'Clearing braucht keinen Ausgang');
  m.links = m.links.filter(l => !l.error);
  const errs = S.validate(m);
  assert.ok(errs.some(e => e.includes('kein Ziel für Klärfälle')), 'fehlendes Clearing-Ziel wird gemeldet');
  m.objects.find(o => o.id === 'b').worker = 'mensch';
  assert.ok(!S.validate(m).some(e => e.includes('Klärfälle')), 'bei Menschen keine Meldung');
});

test('Behörde: Fehlerquoten schmälern den Nutzen der Bots, das Clearing wird belastet', () => {
  const m = SC.behoerde.example(), o = optsOf(m);
  const base = S.trials(m, o, 10);
  const bots = (errors) => { const x = clone(m); for (const a of x.objects) if (a.type === 'activity' && a.worker === 'mensch' && !a.clearing) { a.worker = 'bot'; if (!errors) a.errorRate = 0; } return x; };
  const withErr = S.trials(bots(true), o, 10), noErr = S.trials(bots(false), o, 10);
  const dlz = r => r.overall['Ø Durchlaufzeit'];
  const dErr = S.pairedDiff(base.runs, withErr.runs, dlz), dNo = S.pairedDiff(base.runs, noErr.runs, dlz);
  assert.ok(dErr.significant && dErr.mean < 0, 'Bots lohnen sich trotz Fehlern');
  assert.ok(dErr.mean > dNo.mean, 'mit Fehlern weniger Verbesserung als ohne');
  assert.ok(withErr.objects.c2['Auslastung %'].mean > 20, 'Clearing ist spürbar ausgelastet');
  assert.ok(withErr.overall['Anteil mit Clearing %'].mean > 20, 'über 20 % der Anträge brauchen Clearing (3+8+15+5 %)');
});

// ---------- Kosten ----------
test('Kosten Mensch: Stundensatz × bezahlte Zeit × Plätze + Sachkosten je Fall', () => {
  const m = line({ arrival: { type: 'fest', a: 10 }, service: { type: 'fest', a: 4 }, servers: 2 });
  Object.assign(m.objects[2], { costHour: 60, costCase: 1 });
  const r = new S.Simulation(m, { duration: 600, seed: 1, unit: 'Minuten' }).run();
  const done = r.objects.w['Bearbeitet'];
  near(r.objects.w['Kosten'], 2 * 10 * 60 + done * 1, 1e-6, '2 Plätze × 10 h × 60 € + 1 € je Fall');
  near(r.overall['Kosten je Fall'], r.overall['Kosten gesamt'] / r.overall['Durchsatz gesamt'], 1e-9, 'Kosten je Fall');
});

test('Kosten Mensch mit Kalender: nur die Dienstzeit wird bezahlt', () => {
  const m = line({ arrival: { type: 'exp', a: 60 }, service: { type: 'fest', a: 5 } });
  m.objects[2].costHour = 50;
  const cal = { on: true, workStart: 480, workEnd: 960, workDays: [1, 1, 1, 1, 1, 0, 0] };
  const r = new S.Simulation(m, { duration: S.WEEK, seed: 1, calendar: cal }).run();
  near(r.objects.w['Kosten'], 5 * 8 * 50, 1e-6, '5 Tage × 8 h × 50 €');
});

test('Kosten Bot: Monatssatz rund um die Uhr + Kosten je Fall; Stunden als Zeiteinheit', () => {
  const m = line({ arrival: { type: 'fest', a: 0.5 }, service: { type: 'fest', a: 0.2 }, worker: 'bot', efficiency: 50 });
  Object.assign(m.objects[2], { botMonth: 730, botCase: 0.5, costHour: 999 });
  const r = new S.Simulation(m, { duration: 100, seed: 1, unit: 'Stunden' }).run();
  const done = r.objects.w['Bearbeitet'];
  near(r.objects.w['Kosten'], 100 * 1 + done * 0.5, 1e-6, '730 €/Monat = 1 €/h, Personalsatz zählt beim Bot nicht');
  assert.equal(S.hoursPerUnit('Sekunden'), 1 / 3600);
  assert.equal(S.hoursPerUnit('Tage'), 24);
});

test('Kosten zählen erst nach der Aufwärmphase', () => {
  const m = line({ arrival: { type: 'fest', a: 10 }, service: { type: 'fest', a: 4 } });
  m.objects[2].costHour = 60;
  const r = new S.Simulation(m, { duration: 600, warmup: 300, seed: 1 }).run();
  near(r.objects.w['Kosten'], 5 * 60, 1e-6, 'nur 5 h nach der Aufwärmphase');
});

test('Behörde: Beispiel hat Kostensätze; Bot in der Fachprüfung senkt Kosten je Bescheid', () => {
  const m = SC.behoerde.example(), o = optsOf(m);
  assert.ok(m.objects.filter(x => x.type === 'activity' && x.worker !== 'extern').every(x => x.costHour > 0 && x.botMonth > 0), 'Sätze gesetzt');
  const base = S.trials(m, o, 8);
  const b = clone(m); b.objects.find(x => x.id === 'b8').worker = 'bot';
  const bot = S.trials(b, o, 8);
  const c = r => r.overall['Kosten je Fall'];
  assert.ok(c(base).mean > 50 && c(base).mean < 200, 'plausible Kosten je Bescheid: ' + c(base).mean);
  const d = S.pairedDiff(base.runs, bot.runs, r => r.overall['Kosten je Fall']);
  assert.ok(d.significant && d.mean < 0, 'Bot spart Kosten');
});

test('withCosts ergänzt fehlende Sätze, ohne vorhandene zu überschreiben', () => {
  const m = { objects: [{ type: 'activity', costHour: 10 }, { type: 'queue' }] };
  SC.withCosts(m, { costHour: 50, botMonth: 900, botCase: 0.1 });
  assert.equal(m.objects[0].costHour, 10);
  assert.equal(m.objects[0].botMonth, 900);
  assert.equal(m.objects[1].costHour, undefined);
});
