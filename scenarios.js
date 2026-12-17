// Szenarien: Begriffe, Farben und Beispielmodelle (Grafiken zeichnet index.html)
(function (global) {
  'use strict';

  const L = (from, to, weight = 100) => ({ from, to, weight });

  // Aufkommensprofile (Werte in % des Grundaufkommens) – auch als Vorlagen im Editor
  const PROFILES = {
    behoerde: { label: 'Behörde typisch (Vormittag stark, online abends)',
      hours: [5, 5, 5, 5, 5, 5, 20, 40, 160, 180, 180, 170, 120, 150, 150, 130, 80, 60, 50, 50, 40, 30, 15, 10],
      days: [130, 110, 100, 110, 90, 25, 15] },
    gleich: { label: 'Gleichmäßig rund um die Uhr', hours: Array(24).fill(100), days: Array(7).fill(100) },
    buero: { label: 'Nur zu Bürozeiten (Mo–Fr 8–16 Uhr)',
      hours: Array.from({ length: 24 }, (_, h) => (h >= 8 && h < 16 ? 100 : 0)), days: [100, 100, 100, 100, 100, 0, 0] },
    online: { label: 'Online-Portal (abends und am Wochenende stark)',
      hours: [20, 10, 5, 5, 5, 10, 30, 60, 80, 90, 90, 90, 100, 90, 90, 90, 100, 130, 160, 180, 170, 140, 90, 50],
      days: [100, 90, 90, 90, 100, 130, 140] },
  };
  const OFFICE = { on: true, workStart: 480, workEnd: 960, workDays: [1, 1, 1, 1, 1, 0, 0] };

  const SCENARIOS = {
    allgemein: {
      label: 'Allgemein',
      names: { source: 'Eingang', queue: 'Warteschlange', activity: 'Arbeitsplatz', sink: 'Ausgang' },
      worker: { mensch: 'Mensch', bot: 'Automat', extern: 'Wartezeit' },
      item: 'Objekt', items: 'Objekte',
      costs: { costHour: 50, botMonth: 1000, botCase: 0.2 },
      example: () => ({
        settings: { duration: 480, warmup: 0, unit: 'Minuten', seed: 1, trials: 10, dayLength: 0 },
        objects: [
          { id: 'n1', type: 'source', name: 'Patienten', x: 40, y: 180, dist: { type: 'exp', a: 5 }, routing: 'erste' },
          { id: 'n2', type: 'queue', name: 'Empfang', x: 220, y: 180, capacity: 0, routing: 'erste' },
          { id: 'n3', type: 'activity', name: 'Anmeldung', x: 400, y: 180, servers: 1, dist: { type: 'dreieck', a: 2, b: 3, c: 5 }, routing: 'erste', worker: 'mensch' },
          { id: 'n4', type: 'queue', name: 'Wartezimmer', x: 580, y: 180, capacity: 15, routing: 'erste' },
          { id: 'n5', type: 'activity', name: 'Behandlung', x: 760, y: 180, servers: 2, dist: { type: 'normal', a: 8, b: 2 }, routing: 'prozent', worker: 'mensch' },
          { id: 'n6', type: 'queue', name: 'Labor-Warten', x: 760, y: 360, capacity: 0, routing: 'erste' },
          { id: 'n7', type: 'activity', name: 'Labor', x: 940, y: 360, servers: 1, dist: { type: 'gleich', a: 4, b: 8 }, routing: 'erste', worker: 'mensch' },
          { id: 'n8', type: 'sink', name: 'Fertig', x: 940, y: 180, routing: 'erste' },
        ],
        links: [L('n1', 'n2'), L('n2', 'n3'), L('n3', 'n4'), L('n4', 'n5'), L('n5', 'n8', 80), L('n5', 'n6', 20), L('n6', 'n7'), L('n7', 'n8')],
      }),
    },

    behoerde: {
      label: 'Behörde',
      names: { source: 'Antragseingang', queue: 'Posteingang', activity: 'Sachbearbeitung', sink: 'Bescheid' },
      worker: { mensch: 'Sachbearbeitung (Mensch)', bot: 'Bot / KI', extern: 'Externe Wartezeit' },
      item: 'Antrag', items: 'Anträge',
      // Vollkosten Sachbearbeitung je Stunde, Bot-Lizenz/Betrieb je Monat, Kosten je Bot-Fall (z. B. KI-Aufruf)
      costs: { costHour: 65, botMonth: 800, botCase: 0.3 },
      example: () => ({
        settings: { duration: 40320, warmup: 10080, unit: 'Minuten', seed: 1, trials: 20, dayLength: 0, calendar: { ...OFFICE } },
        version: 3,
        objects: [
          { id: 'b1', type: 'source', name: 'Anträge', x: 20, y: 160, dist: { type: 'exp', a: 30 }, routing: 'erste',
            profile: { hours: [...PROFILES.behoerde.hours], days: [...PROFILES.behoerde.days] } },
          { id: 'b2', type: 'queue', name: 'Posteingang', x: 210, y: 160, capacity: 0, routing: 'erste' },
          { id: 'b3', type: 'activity', name: 'Scannen & Erfassen', x: 400, y: 160, servers: 1, dist: { type: 'dreieck', a: 4, b: 7, c: 10 }, routing: 'erste', worker: 'mensch', efficiency: 80, errorRate: 3 },
          { id: 'b4', type: 'queue', name: 'Korb: Prüfung', x: 590, y: 160, capacity: 0, routing: 'erste' },
          { id: 'b5', type: 'activity', name: 'Vollständigkeit', x: 780, y: 160, servers: 1, dist: { type: 'dreieck', a: 5, b: 8, c: 13 }, routing: 'prozent', worker: 'mensch', efficiency: 80, errorRate: 8 },
          { id: 'b6', type: 'activity', name: 'Nachforderung', x: 980, y: 320, servers: 100, dist: { type: 'exp', a: 2880 }, routing: 'erste', worker: 'extern', costCase: 1.5 },
          { id: 'b7', type: 'queue', name: 'Korb: Fachprüfung', x: 780, y: 480, capacity: 0, routing: 'erste' },
          { id: 'b8', type: 'activity', name: 'Fachprüfung', x: 590, y: 480, servers: 3, dist: { type: 'normal', a: 32, b: 8 }, routing: 'erste', worker: 'mensch', efficiency: 60, errorRate: 15 },
          { id: 'b9', type: 'queue', name: 'Korb: Bescheid', x: 400, y: 480, capacity: 0, routing: 'erste' },
          { id: 'b10', type: 'activity', name: 'Bescheid erstellen', x: 210, y: 480, servers: 1, dist: { type: 'dreieck', a: 4, b: 6, c: 9 }, routing: 'erste', worker: 'mensch', efficiency: 85, errorRate: 5 },
          { id: 'b11', type: 'sink', name: 'Bescheid versandt', x: 20, y: 480, routing: 'erste' },
          { id: 'c1', type: 'queue', name: 'Korb: Clearing', x: 400, y: 320, capacity: 0, routing: 'erste' },
          { id: 'c2', type: 'activity', name: 'Clearing', x: 590, y: 320, servers: 1, dist: { type: 'dreieck', a: 8, b: 12, c: 25 }, routing: 'erste', worker: 'mensch', clearing: true, efficiency: 0 },
        ],
        links: [L('b1', 'b2'), L('b2', 'b3'), L('b3', 'b4'), L('b4', 'b5'), L('b5', 'b7', 85), L('b5', 'b6', 15),
                L('b6', 'b4'), L('b7', 'b8'), L('b8', 'b9'), L('b9', 'b10'), L('b10', 'b11'), L('c1', 'c2'),
                // Fehlerausgänge: greifen nur, wenn der Schritt mit einem Bot besetzt ist
                ...['b3', 'b5', 'b8', 'b10'].map(id => ({ from: id, to: 'c1', error: true }))],
      }),
    },

    fertigung: {
      label: 'Fertigung',
      names: { source: 'Rohmaterial', queue: 'Puffer', activity: 'Station', sink: 'Versand' },
      worker: { mensch: 'Werker:in', bot: 'Roboter', extern: 'Wartezeit' },
      item: 'Teil', items: 'Teile',
      costs: { costHour: 45, botMonth: 2500, botCase: 0.05 },
      example: () => ({
        settings: { duration: 2400, warmup: 240, unit: 'Minuten', seed: 1, trials: 10, dayLength: 0 },
        objects: [
          { id: 'f1', type: 'source', name: 'Rohteile', x: 40, y: 200, dist: { type: 'fest', a: 6 }, routing: 'erste' },
          { id: 'f2', type: 'queue', name: 'Puffer 1', x: 220, y: 200, capacity: 0, routing: 'erste' },
          { id: 'f3', type: 'activity', name: 'Drehen', x: 400, y: 200, servers: 1, dist: { type: 'normal', a: 5, b: 1 }, routing: 'erste', worker: 'mensch', efficiency: 40 },
          { id: 'f4', type: 'queue', name: 'Puffer 2', x: 580, y: 200, capacity: 3, routing: 'erste' },
          { id: 'f5', type: 'activity', name: 'Fräsen', x: 760, y: 110, servers: 1, dist: { type: 'dreieck', a: 7, b: 10, c: 14 }, routing: 'erste', worker: 'mensch', efficiency: 40 },
          { id: 'f6', type: 'activity', name: 'Fräsen 2', x: 760, y: 300, servers: 1, dist: { type: 'dreieck', a: 7, b: 10, c: 14 }, routing: 'erste', worker: 'mensch', efficiency: 40 },
          { id: 'f7', type: 'sink', name: 'Lager', x: 940, y: 200, routing: 'erste' },
        ],
        links: [L('f1', 'f2'), L('f2', 'f3'), L('f3', 'f4'), L('f4', 'f5'), L('f4', 'f6'), L('f5', 'f7'), L('f6', 'f7')],
      }),
    },
  };

  // Kostensätze des Szenarios bei Arbeitsplätzen ergänzen, wo noch keine stehen
  function withCosts(m, costs) {
    for (const o of m.objects) if (o.type === 'activity') {
      if (o.costHour == null) o.costHour = costs.costHour;
      if (o.botMonth == null) o.botMonth = costs.botMonth;
      if (o.botCase == null) o.botCase = costs.botCase;
      if (o.costCase == null) o.costCase = 0;
    }
    return m;
  }
  for (const sc of Object.values(SCENARIOS)) { const ex = sc.example; sc.example = () => withCosts(ex(), sc.costs); }
  Object.defineProperty(SCENARIOS, 'withCosts', { value: withCosts, enumerable: false });

  global.SimScenarios = SCENARIOS;
  global.SimProfiles = PROFILES;
  Object.defineProperty(SCENARIOS, 'PROFILES', { value: PROFILES, enumerable: false });
  if (typeof module !== 'undefined') module.exports = SCENARIOS;
})(typeof window !== 'undefined' ? window : globalThis);
