// Tests für den Import von BPMN, UML-Aktivitätsdiagrammen (XMI) und PlantUML. Ausführen: node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const I = require('../importer.js');
const S = require('../engine.js');

const read = f => fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');
const imp = (f, opts = {}) => { const g = I.parseAny(read(f), f); return { g, ...I.toModel(g, opts) }; };
const byName = (m, n) => m.objects.find(o => o.name === n);
const outs = (m, o) => m.links.filter(l => l.from === o.id);
const target = (m, l) => m.objects.find(o => o.id === l.to);
const run = m => new S.Simulation({ objects: m.objects, links: m.links }, { duration: 20000, warmup: 0, seed: 1 }).run();

test('XML-Parser: Namensräume, Attribute, Entities, CDATA, Kommentare', () => {
  const x = I.parseXml('<?xml version="1.0"?><!-- k --><a:r xmlns:a="u"><a:b n="x &amp; y">t<![CDATA[<z>]]></a:b><c/></a:r>');
  const r = x.children[0];
  assert.equal(r.name, 'r');
  assert.equal(r.qname, 'a:r');
  assert.equal(r.children[0].attrs.n, 'x & y');
  assert.equal(r.children[0].text, 't<z>');
  assert.equal(r.children[1].name, 'c');
});

test('ISO-8601-Dauern werden in Minuten umgerechnet', () => {
  assert.equal(I.isoMinutes('P14D'), 14 * 1440);
  assert.equal(I.isoMinutes('PT8H'), 480);
  assert.equal(I.isoMinutes('PT1H30M'), 90);
  assert.equal(I.isoMinutes('P1W'), 7 * 1440);
  assert.equal(I.isoMinutes('irgendwas'), null);
});

test('Formaterkennung und verständliche Fehlermeldungen', () => {
  assert.equal(I.parseAny(read('antrag.bpmn')).format, 'BPMN 2.0');
  assert.equal(I.parseAny(read('signavio.bpmn')).format, 'BPMN 2.0');
  assert.match(I.parseAny(read('aktivitaet.xmi')).format, /XMI/);
  assert.match(I.parseAny(read('reisekosten.puml')).format, /PlantUML/);
  assert.throws(() => I.parseAny('Hallo Welt'), /Format/);
  assert.throws(() => I.parseAny(''), /leer|Format/);
  assert.throws(() => I.parseAny('<html><body/></html>'), /BPMN|Format/);
  assert.throws(() => I.parseAny('<a><b></a>'), /XML/);
  assert.throws(() => I.parseAny('@startuml\n(*) --> "A"\n@enduml'), /alte|Syntax/);
});

test('BPMN (bpmn:-Präfix): Aufgaben, Bots, Lanes, Gateways, Timer, Randereignis, Parallelität', () => {
  const { objects, links, info, ...rest } = imp('antrag.bpmn'); const m = { objects, links };
  assert.equal(info.name, 'Wohngeldantrag');
  assert.deepEqual(info.lanes, ['Poststelle', 'Sachbearbeitung', 'IT-System']);
  assert.deepEqual(info.counts, { tasks: 8, waits: 1, gateways: 4, starts: 1, ends: 2 });
  assert.equal(objects.filter(o => o.type === 'source').length, 1);
  assert.equal(objects.filter(o => o.type === 'sink').length, 2);
  // Service-Aufgabe → Bot, Benutzer-Aufgabe → Mensch
  assert.equal(byName(m, 'Daten prüfen').worker, 'bot');
  assert.equal(byName(m, 'Antrag erfassen').worker, 'mensch');
  // Lanes → Farben, gleiche Lane gleiche Farbe
  assert.equal(byName(m, 'Fachlich prüfen').color, byName(m, 'Bescheid erstellen').color);
  assert.notEqual(byName(m, 'Antrag erfassen').color, byName(m, 'Fachlich prüfen').color);
  assert.match(byName(m, 'Fachlich prüfen').desc, /^Rolle: Sachbearbeitung/);
  // Gateway mit „ja (80 %)“
  const g = byName(m, 'Daten prüfen');
  assert.equal(g.routing, 'prozent');
  const w = Object.fromEntries(outs(m, g).map(l => [l.label, l.weight]));
  assert.deepEqual(w, { 'ja (80 %)': 80, nein: 20 });
  // Zeitereignis P14D → feste Wartezeit
  const wait = byName(m, '14 Tage warten');
  assert.equal(wait.worker, 'extern');
  assert.deepEqual(wait.dist, { type: 'fest', a: 20160 });
  // Randereignis → Ausweichroute 20 %
  const esc = outs(m, byName(m, 'Bescheid erstellen')).find(l => l.label === 'Frist überschritten');
  assert.equal(esc.weight, 20);
  assert.ok(info.warnings.some(x => /Randereignis/.test(x)));
  // parallele Zweige werden nacheinander durchlaufen
  assert.ok(info.warnings.some(x => /Parallele Zweige/.test(x)));
  assert.equal(target(m, outs(m, byName(m, 'Gebühr berechnen'))[0]).name, 'Korb: Stellungnahme einholen');
  // Körbe vor allen Personal- und Bot-Schritten, nicht vor Wartezeiten
  for (const o of objects.filter(o => o.type === 'activity' && o.worker !== 'extern'))
    assert.ok(links.some(l => l.to === o.id && byId(objects, l.from).type === 'queue'), o.name);
  assert.ok(!links.some(l => l.to === wait.id && byId(objects, l.from).type === 'queue'));
  // Lage aus BPMN-DI: alles sichtbar und ohne Überlappung
  const pos = new Set(objects.map(o => o.x + ',' + o.y));
  assert.equal(pos.size, objects.length);
  assert.ok(objects.every(o => o.x >= 0 && o.y >= 0));
  // Annotation landet in der Beschreibung
  assert.equal(byName(m, 'Fachlich prüfen').desc, 'Rolle: Sachbearbeitung\nPrüfung nach WoGG\ndauert oft lange');
  assert.deepEqual(S.validate({ objects, links }), []);
});
const byId = (objs, id) => objs.find(o => o.id === id);

test('BPMN ohne Präfix (Signavio-Stil): Bedingungen als Beschriftung, Standardfluss, gleiche Verteilung mit Hinweis', () => {
  const { objects, links, info } = imp('signavio.bpmn'); const m = { objects, links };
  assert.equal(info.name, 'Rechnungseingang');
  const ls = outs(m, byName(m, 'Rechnung scannen'));
  assert.deepEqual(ls.map(l => l.weight), [50, 50]);
  assert.ok(ls.some(l => /1000/.test(l.label)));
  assert.ok(info.warnings.some(x => /gleich verteilt/.test(x)));
  assert.deepEqual(S.validate({ objects, links }), []);
});

test('UML-Aktivitätsdiagramm (XMI): Partitionen, Guards, Fork/Join, Empfangsaktion', () => {
  const { objects, links, info } = imp('aktivitaet.xmi'); const m = { objects, links };
  assert.equal(info.name, 'Beschwerde bearbeiten');
  assert.deepEqual(info.lanes, ['Bürgerservice', 'Fachamt']);
  const w = Object.fromEntries(outs(m, byName(m, 'Beschwerde aufnehmen')).map(l => [l.label, l.weight]));
  assert.deepEqual(w, { 'nein (10%)': 10, ja: 90 });
  assert.equal(byName(m, 'Antwort Bürger abwarten').worker, 'extern');
  assert.ok(info.warnings.some(x => /Parallele Zweige/.test(x)));
  assert.deepEqual(S.validate({ objects, links }), []);
});

test('PlantUML: Lanes, mehrzeilige Aktionen, if/else, <<system>>, Empfang, fork, repeat while', () => {
  const { objects, links, info } = imp('reisekosten.puml'); const m = { objects, links };
  assert.equal(info.name, 'Reisekostenabrechnung');
  assert.deepEqual(info.lanes, ['Mitarbeitende', 'Reisekostenstelle']);
  assert.equal(byName(m, 'Erstattung berechnen').worker, 'bot');
  assert.equal(byName(m, 'Antwort abwarten').worker, 'extern');
  const w = Object.fromEntries(outs(m, byName(m, 'Belege prüfen')).map(l => [l.label, l.weight]));
  assert.deepEqual(w, { ja: 75, 'nein (25 %)': 25 });
  // repeat while → Rücksprung mit 20 %
  const back = outs(m, byName(m, 'Zahlung anweisen'));
  assert.deepEqual(back.map(l => l.weight).sort((a, b) => a - b), [20, 80]);
  assert.ok(info.warnings.some(x => /Rücksprung/.test(x)));
  assert.ok(!objects.some(o => /note|Hinweis/i.test(o.name)), 'Notizen werden übersprungen');
  assert.deepEqual(S.validate({ objects, links }), []);
});

test('PlantUML als Minimalbeispiel und mit switch/while', () => {
  const g = I.parseAny('@startuml\nstart\n:A;\nswitch (Art?)\ncase (X)\n:B;\ncase (Y)\n:C;\nendswitch\nwhile (offen?) is (ja)\n:D;\nendwhile (nein)\nstop\n@enduml');
  const r = I.toModel(g);
  assert.deepEqual(S.validate({ objects: r.objects, links: r.links }), []);
  assert.deepEqual(['A', 'B', 'C', 'D'].map(n => !!r.objects.find(o => o.name === n)), [true, true, true, true]);
  const g2 = I.parseAny(':Nur ein Schritt;');
  const r2 = I.toModel(g2);
  assert.equal(r2.objects.filter(o => o.type === 'source').length, 1, 'Start wird ergänzt');
  assert.equal(r2.objects.filter(o => o.type === 'sink').length, 1, 'Ende wird ergänzt');
});

test('Abbildung lässt sich ändern: Mensch/Bot/Wartezeit, ohne Körbe, andere Begriffe', () => {
  const g = I.parseAny(read('antrag.bpmn'));
  const id = I.toModel(g).info.mapped.find(x => x.name === 'Antrag erfassen').id;
  const r = I.toModel(g, { mapping: { [id]: 'bot' }, queues: false, base: 'fertigung' });
  const o = r.objects.find(x => x.name === 'Antrag erfassen');
  assert.equal(o.worker, 'bot');
  assert.equal(r.info.mapped.find(x => x.id === id).why, 'von Hand');
  assert.equal(r.objects.filter(x => x.type === 'queue').length, 0);
  const r2 = I.toModel(g, { base: 'fertigung' });
  assert.ok(r2.objects.some(x => /^Puffer: /.test(x.name)));
  const r3 = I.toModel(g, { mapping: { [id]: 'extern' } });
  assert.equal(r3.objects.find(x => x.name === 'Antrag erfassen').worker, 'extern');
  assert.deepEqual(S.validate({ objects: r3.objects, links: r3.links }), []);
});

test('Graph lässt sich speichern und wiederherstellen (für die Bearbeitung nach dem Neuladen)', () => {
  for (const f of ['antrag.bpmn', 'signavio.bpmn', 'aktivitaet.xmi', 'reisekosten.puml']) {
    const g = I.parseAny(read(f));
    const again = I.graphFromJSON(JSON.parse(JSON.stringify(I.graphToJSON(g))));
    assert.deepEqual(I.toModel(again), I.toModel(g), f);
  }
});

test('Alle importierten Modelle laufen in der Simulation und liefern Fälle am Ausgang', () => {
  for (const f of ['antrag.bpmn', 'signavio.bpmn', 'aktivitaet.xmi', 'reisekosten.puml']) {
    const { objects, links } = imp(f);
    const r = run({ objects, links });
    const done = objects.filter(o => o.type === 'sink').reduce((a, o) => a + r.objects[o.id].Fertig, 0);
    assert.ok(done > 50, `${f}: ${done} Fälle erledigt`);
  }
});
