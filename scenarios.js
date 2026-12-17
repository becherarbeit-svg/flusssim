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


  // --- Betrugs-Roundtrip: Bus Rumänien → München → Berlin → Düsseldorf → Rumänien (auf der Karte, Zoomstufe 7) ---
  const GEO = { z: 7, lat: 50, lon: 13 };
  const gx = lon => (lon + 180) / 360 * 256 * Math.pow(2, GEO.z);
  const gy = lat => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 256 * Math.pow(2, GEO.z); };
  // Position eines Objekts (Symbol-Stil: Mitte des Kreises liegt auf dem Ort, verschoben um dx/dy Punkte)
  const at = (lat, lon, dx = 0, dy = 0) => ({ x: Math.round(gx(lon) - gx(GEO.lon) - 80 + dx), y: Math.round(gy(lat) - gy(GEO.lat) - 28 + dy) });
  const CITIES = { m: ['München', 48.137, 11.575], b: ['Berlin', 52.52, 13.405], d: ['Düsseldorf', 51.227, 6.773] };
  // Lage der Anlaufstellen um die Stadt (Spalte, Zeile; dy rückt die ganze Gruppe nach unten, weg von der Rückfahrt-Strecke): Ankunft zur ankommenden, Abfahrt zur abfahrenden Busstrecke,
  // Ermittlung zur Mitte (Verfahren), Einlösen & Verkaufen zur nächsten Geld-Etappe
  const GRID = {
    m: { dy: 0.6, an: [1, 0], ab: [0, -1], vk: [1, -1], er: [-1, -1], fk: [0, 0], ar: [-1, 0], aa: [-1, 1], bs: [0, 1], ge: [1, 1] },
    b: { an: [0, 1], ab: [-1, 0], vk: [-1, -1], er: [-1, 1], fk: [0, 0], ar: [1, 1], aa: [1, -1], bs: [1, 0], ge: [0, -1] },
    d: { an: [1, -1], ab: [1, 1], vk: [0, 1], er: [1, 0], fk: [0, 0], ar: [-1, 0], aa: [-1, -1], bs: [0, -1], ge: [-1, 1] },
  };
  const RO = [45.79, 24.15];   // Abfahrtsort in Rumänien (Beispiel)
  const bus = km => ({ mode: 'bus', meters: km * 1000, load: 60, vary: 10 });
  const T = (a, b, c) => ({ type: 'dreieck', a, b, c });
  const H = 60, D = 1440;
  // Anteil der Personen, die an einer Anlaufstelle auffallen (in %)
  const DETECT = { aa: 8, fk: 10, bs: 5, ar: 4, ge: 10 };

  function roundtripCity(k, detect) {
    const [city, lat, lon] = CITIES[k], G = GRID[k], P = r => at(lat, lon, G[r][0] * 170, (G[r][1] + (G.dy || 0)) * 115);
    const id = s => k + '_' + s;
    const objects = [
      { id: id('an'), type: 'queue', name: 'Ankunft ' + city, ...P('an'), capacity: 0, routing: 'prozent', icon: '🚏' },
      { id: id('bs'), type: 'activity', name: 'Baustelle', ...P('bs'), servers: 200, dist: T(5 * D, 9 * D, 14 * D), routing: 'prozent', worker: 'extern', icon: '🏗️',
        note: 'Schwarzarbeit, kurz angemeldet', desc: 'Arbeit ohne Anmeldung; ein Teil wird kurz angestellt und danach entlassen (On-off-Anstellung). Prüfung: Zoll (Finanzkontrolle Schwarzarbeit).' },
      { id: id('aa'), type: 'activity', name: 'Arbeitsagentur', ...P('aa'), servers: 1, dist: T(0.5 * H, H, 2 * H), routing: 'prozent', worker: 'mensch', icon: '🏢',
        note: 'Arbeitslosmeldung', desc: 'Arbeitslosmeldung nach der kurzen Anstellung. Ein Datenabgleich (Sozialversicherungs-Meldungen, Häufung gleicher Arbeitgeber) kann Muster erkennen.' },
      { id: id('fk'), type: 'activity', name: 'Familienkasse', ...P('fk'), servers: 2, dist: T(0.75 * H, 1.5 * H, 3 * H), routing: 'prozent', worker: 'mensch', icon: '👪',
        note: 'Kindergeld-Antrag', desc: 'Kindergeld-Antrag mit gefälschter Geburtsurkunde. Ein Datenabgleich (Melderegister, Doppelanträge, gleiche Konten) kann Auffälligkeiten finden.' },
      { id: id('ar'), type: 'activity', name: 'Arztpraxis', ...P('ar'), servers: 100, dist: T(H, 2 * H, 4 * H), routing: 'prozent', worker: 'extern', icon: '🩺',
        note: 'Rezepte erschleichen', desc: 'Verschreibungen für Medikamente und Reha-Hilfsmittel werden erschlichen. Prüfung: Krankenkasse (Abrechnungsmuster).' },
      { id: id('ge'), type: 'activity', name: 'Geschäfte', ...P('ge'), servers: 200, dist: T(D, 3 * D, 5 * D), routing: 'prozent', worker: 'extern', icon: '🛒',
        note: 'Diebstahl', desc: 'Ladendiebstahl; die Ware wird später weiterverkauft. Prüfung: Polizei.' },
      { id: id('vk'), type: 'activity', name: 'Einlösen & Verkaufen', ...P('vk'), servers: 999, dist: { type: 'fest', a: 2 * H }, routing: 'erste', worker: 'extern', icon: '💰',
        product: 'geld', note: 'Rezepte, Ware → Geld', desc: 'Rezepte werden in Apotheke und Sanitätshaus eingelöst, die Ware wird weiterverkauft. Das Geld fährt im Bus mit bis nach Rumänien.' },
      { id: id('er'), type: 'activity', name: 'Ermittlung ' + city, ...P('er'), servers: 2, dist: T(2 * H, 4 * H, 8 * H), routing: 'erste', worker: 'mensch', icon: '🚓',
        product: 'verfahren', desc: 'Polizei, Zoll oder Leistungsträger nehmen aufgefallene Personen in ein Verfahren.' },
      { id: id('ab'), type: 'queue', name: 'Abfahrt ' + city, ...P('ab'), capacity: 0, routing: 'erste', icon: '🚌' },
    ];
    const L2 = (f, t, w) => L(id(f), id(t), w);
    const out = (f, w = 0) => [L2(f, 'ab', 100 - (detect[f] || 0) - w), L2(f, 'er', detect[f] || 0)];
    const money = (f, n, product = 'geld') => ({ from: id(f), to: id('vk'), copy: true, product, qty: n });
    const links = [
      L2('an', 'bs', 35), L2('an', 'fk', 20), L2('an', 'ar', 25), L2('an', 'ge', 20),
      L2('bs', 'aa', 50), ...out('bs', 50), ...out('aa'), ...out('fk'), ...out('ar'), ...out('ge'),
      money('bs', 3), money('aa', 3), money('fk', 6), money('ar', 2, 'rezept'), money('ge', 2, 'ware'),
      L(id('er'), 'verf'),
    ];
    return { objects, links };
  }

  function roundtrip(variant) {
    const detect = variant ? { ...DETECT, aa: 30, fk: 35, ar: 15 } : DETECT;
    const cities = ['m', 'b', 'd'].map(k => roundtripCity(k, detect));
    const objects = [
      // Abfahrt jeden Montag um 11 Uhr (Profil: nur Montag 10–11 Uhr): Ankunft in München am Dienstagmorgen, kurz vor Öffnung der Ämter
      { id: 'ro', type: 'source', name: 'Abfahrt Rumänien', ...at(...RO), dist: { type: 'fest', a: H }, batch: 40, routing: 'erste', product: 'person', icon: '🚌',
        profile: { hours: Array.from({ length: 24 }, (_, h) => (h === 10 ? 100 : 0)), days: [100, 0, 0, 0, 0, 0, 0] }, note: 'montags ein Bus mit 40 Personen' },
      { id: 'heim', type: 'sink', name: 'Rückkehr Rumänien', ...at(...RO, 0, 110), routing: 'erste', icon: '🏠' },
      { id: 'kasse', type: 'sink', name: 'Kasse der Bande', ...at(...RO, 150, 55), routing: 'erste', icon: '💶', note: 'Gewinn (💶 je 500 €)' },
      { id: 'verf', type: 'sink', name: 'Verfahren eingeleitet', ...at(50.35, 10.6), routing: 'erste', icon: '⚖️' },
      ...cities.flatMap(c => c.objects),
    ];
    const links = [
      { ...L('ro', 'm_an'), transport: bus(1300) }, { ...L('m_ab', 'b_an'), transport: bus(585) },
      { ...L('b_ab', 'd_an'), transport: bus(560) }, { ...L('d_ab', 'heim'), transport: bus(1950) },
      // Das Geld reist im Bus mit und wird am Ende in Rumänien abgeliefert
      { ...L('m_vk', 'b_vk'), transport: bus(585) }, { ...L('b_vk', 'd_vk'), transport: bus(560) }, { ...L('d_vk', 'kasse'), transport: bus(1950) },
      ...cities.flatMap(c => c.links),
    ];
    // Annahmen für den Bot-Fall: Familienkasse und Arbeitsagentur gleichen Daten automatisch ab
    if (variant) for (const o of objects) if (o.id.endsWith('_aa') || o.id.endsWith('_fk')) { o.worker = 'bot'; o.efficiency = 80; }
    const m = {
      settings: { duration: 13 * 7 * D, warmup: 0, unit: 'Minuten', seed: 1, trials: 10, dayLength: 0, calendar: { ...OFFICE },
        nodeStyle: 'symbol',
        bg: { type: 'osm', lat: GEO.lat, lon: GEO.lon, zoom: GEO.z, ox: 0, oy: 0, opacity: 0.6 },
        products: [
          { id: 'person', name: 'Person', kind: 'person', icon: '🧍' },
          { id: 'rezept', name: 'Rezept', kind: 'dokument', icon: '📝' },
          { id: 'ware', name: 'Ware', kind: 'physisch', icon: '📦' },
          { id: 'geld', name: 'Geld', kind: 'geld', icon: '💶' },
          { id: 'verfahren', name: 'Verfahren', kind: 'bescheid', icon: '📜' },
        ] },
      version: 1, objects, links,
    };
    if (!variant) {
      const snap = withCosts(roundtrip(true), SCENARIOS.roundtrip.costs);
      m.variants = [{ id: 'v-bot', name: 'Bot-Datenabgleich', saved: '2026-12-17T00:00:00.000Z', snap }];
    }
    return m;
  }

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

    roundtrip: {
      label: 'Betrugs-Roundtrip (Analyse)',
      desc: 'Analyse aus Sicht der Behörden: Eine organisierte Gruppe fährt mit dem Bus von Rumänien nach München, Berlin und Düsseldorf und zurück. ' +
        'Die Fälle sind die mitreisenden Personen. In jeder Stadt gehen sie zu Anlaufstellen (Baustelle, Arbeitsagentur, Familienkasse, Arztpraxis, Geschäfte). ' +
        'Jede Anlaufstelle bringt der Gruppe Geld (💶 = ein Bündel von etwa 500 €), Rezepte oder Ware. Ein Teil der Personen fällt bei Prüfungen auf und landet in der Ermittlung.\n' +
        'Leitfrage: Wie viel Schaden entsteht, und wie viel mehr wird aufgedeckt, wenn Familienkasse und Arbeitsagentur Daten automatisch abgleichen (Bot)? ' +
        'Dafür liegt die Variante „Bot-Datenabgleich“ bereit. Alle Zahlen sind Annahmen zum Ausprobieren, keine amtlichen Werte.',
      names: { source: 'Abfahrt', queue: 'Haltestelle', activity: 'Anlaufstelle', sink: 'Ziel' },
      worker: { mensch: 'Prüfung durch Menschen', bot: 'Bot (Datenabgleich)', extern: 'Aufenthalt / Wartezeit' },
      item: 'Person', items: 'Personen',
      costs: { costHour: 65, botMonth: 800, botCase: 0.3 },
      style: 'symbol',
      icons: { source: '🚌', queue: '🚏', mensch: '👤', bot: '🤖', extern: '⏳', clearing: '🔎', sink: '🏁', item: '🧍' },
      example: () => roundtrip(),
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
