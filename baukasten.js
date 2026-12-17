// Flowtomation – Szenario-Baukasten: eigene Szenarien (Begriffe, Symbole, Farben, Kosten, Beispielmodell)
// und das Anlegen eines Szenarios aus einer Beschreibung (Prompt-Vorlage für eine KI, Antwort als JSON).
// Läuft im Browser und in Node (für die Tests).
(function (global) {
  'use strict';

  const BASES = ['behoerde', 'allgemein', 'fertigung'];
  // Bausteine mit eigenem Symbol und eigener Farbe
  const PARTS = ['source', 'queue', 'mensch', 'bot', 'extern', 'clearing', 'sink', 'item'];   // item = Bild der Fälle
  const QUEUE_PREFIX = { behoerde: 'Korb', fertigung: 'Puffer', allgemein: 'Warteschlange' };
  const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const WEEK = 7 * 1440;

  const str = (v, max = 60) => (typeof v === 'string' || typeof v === 'number') && String(v).trim() ? String(v).trim().slice(0, max) : undefined;
  const numOr = (v, d, min = -Infinity, max = Infinity) => {
    const n = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : v;
    return typeof n === 'number' && isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
  };
  const isColor = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
  const clean = o => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; };

  // ---------- Szenario-Definition prüfen und bereinigen ----------
  // Gespeichert wird nur, was vom Basis-Szenario abweicht; fehlende Werte kommen aus dem Basis-Szenario.
  function sanitizeDef(d) {
    d = d && typeof d === 'object' ? d : {};
    const out = { label: str(d.label, 60) || 'Eigenes Szenario', base: BASES.includes(d.base) ? d.base : 'behoerde' };
    const desc = str(d.desc, 600); if (desc) out.desc = desc;
    const names = {}; for (const k of ['source', 'queue', 'activity', 'sink']) { const v = str(d.names && d.names[k], 40); if (v) names[k] = v; }
    if (Object.keys(names).length) out.names = names;
    const worker = {}; for (const k of ['mensch', 'bot', 'extern']) { const v = str(d.worker && d.worker[k], 40); if (v) worker[k] = v; }
    if (Object.keys(worker).length) out.worker = worker;
    const item = str(d.item, 40), items = str(d.items, 40);
    if (item) out.item = item;
    if (items) out.items = items;
    const costs = {};
    for (const k of ['costHour', 'botMonth', 'botCase']) { const v = numOr(d.costs && d.costs[k], undefined, 0, 1e7); if (v !== undefined) costs[k] = v; }
    if (Object.keys(costs).length) out.costs = costs;
    const icons = {}, colors = {};
    for (const k of PARTS) {
      const raw = d.icons && d.icons[k];
      const ic = typeof raw === 'string' && /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(raw) && raw.length < 200000 ? raw : str(raw, 24);
      if (ic) icons[k] = ic;
      if (d.colors && isColor(d.colors[k])) colors[k] = d.colors[k].toLowerCase();
    }
    if (Object.keys(icons).length) out.icons = icons;
    if (Object.keys(colors).length) out.colors = colors;
    if (d.style === 'symbol' || d.style === 'kasten') out.style = d.style;
    return out;
  }

  // ---------- Prompt-Vorlage ----------
  const EXAMPLE = {
    format: 'flowtomation-szenario',
    name: 'Kfz-Zulassung',
    beschreibung: 'Zulassungsstelle: Anträge kommen online und am Schalter an, werden geprüft und beschieden.',
    grafik: 'behoerde',
    begriffe: { fall: 'Antrag', faelle: 'Anträge', eingang: 'Antragseingang', warteschlange: 'Korb', arbeitsplatz: 'Sachbearbeitung',
      ausgang: 'Erledigt', mensch: 'Sachbearbeitung', bot: 'Bot / KI', wartezeit: 'Wartezeit' },
    darstellung: 'kaestchen',
    symbole: { eingang: '📨', warteschlange: '🗂️', mensch: '👤', bot: '🤖', wartezeit: '⏳', klaerung: '🔎', ausgang: '✅', fall: '📄' },
    produkte: [
      { id: 'antrag', name: 'Antrag', art: 'dokument', symbol: '📄' },
      { id: 'bescheid', name: 'Zulassungsbescheid', art: 'bescheid', symbol: '📜' },
      { id: 'datensatz', name: 'Fahrzeugdatensatz', art: 'daten', symbol: '💾' },
    ],
    zeiteinheit: 'Minuten',
    dienstzeiten: { von: '07:30', bis: '15:30', tage: ['Mo', 'Di', 'Mi', 'Do', 'Fr'] },
    kosten: { mensch_je_stunde: 60, bot_je_monat: 900, bot_je_fall: 0.25 },
    schritte: [
      { id: 'e1', typ: 'eingang', name: 'Anträge', abstand: 6, produkt: 'antrag' },
      { id: 's1', typ: 'arbeitsplatz', name: 'Unterlagen prüfen', besetzung: 'mensch', anzahl: 2, dauer: { min: 4, typisch: 8, max: 15 }, bot_schneller_prozent: 80, bot_fehlerquote: 5 },
      { id: 'w1', typ: 'arbeitsplatz', name: 'Rückfrage beim Halter', besetzung: 'wartezeit', dauer: { typisch: 2880 } },
      { id: 's2', typ: 'arbeitsplatz', name: 'Bescheid erstellen', besetzung: 'mensch', anzahl: 1, dauer: { min: 3, typisch: 5, max: 9 }, ergebnis: 'bescheid' },
      { id: 'a1', typ: 'ausgang', name: 'Zugelassen' },
      { id: 'a2', typ: 'ausgang', name: 'Fahrzeugregister' },
    ],
    verbindungen: [
      { von: 'e1', nach: 's1' },
      { von: 's1', nach: 's2', anteil: 85, beschriftung: 'vollständig' },
      { von: 's1', nach: 'w1', anteil: 15, beschriftung: 'unvollständig' },
      { von: 'w1', nach: 's1' },
      { von: 's2', nach: 'a1', strecke: { mittel: 'post', meter: 2000 } },
      { von: 's2', nach: 'a2', zusatz: true, produkt: 'datensatz', menge: 1 },
    ],
  };

  function buildPrompt(description) {
    const desc = String(description || '').trim() || '(hier den Ablauf beschreiben)';
    return `Du hilfst mir, einen Arbeitsablauf für den Ablauf- und Warteschlangen-Simulator „Flowtomation“ zu modellieren.
Im Mittelpunkt steht die Frage, bei welchen Arbeitsschritten sich ein Bot oder eine KI statt eines Menschen lohnt.

Meine Beschreibung des Ablaufs:
"""
${desc}
"""

Antworte NUR mit einem JSON-Objekt (ohne Erklärtext davor oder danach) in genau diesem Aufbau:

${JSON.stringify(EXAMPLE, null, 2)}

Regeln:
- "typ" ist eines von: "eingang", "warteschlange", "arbeitsplatz", "ausgang".
- "besetzung" (nur bei arbeitsplatz) ist "mensch", "bot" oder "wartezeit". "wartezeit" ist reine Liegezeit ohne eigene Arbeit (z. B. Rückfrage, Post, Frist). Wähle "bot" nur, wenn der Schritt heute schon automatisiert ist.
- Alle Zeiten in Minuten. "abstand" beim Eingang = durchschnittliche Minuten zwischen zwei neuen Fällen (während der Dienstzeiten). "dauer" = Bearbeitungszeit je Fall als min / typisch / max.
- "anzahl" = Zahl der Personen oder Plätze, die parallel an dem Schritt arbeiten.
- "bot_schneller_prozent" = wie viel Prozent schneller ein Bot den Schritt erledigen würde (0 = gar nicht, 95 = fast sofort). "bot_fehlerquote" = Prozent der Fälle, die ein Bot nicht schafft und die zur manuellen Klärung gehen.
- Warteschlangen (Körbe) vor den Arbeitsplätzen musst du nicht angeben, Flowtomation ergänzt sie selbst.
- Bei Verzweigungen gibst du bei jeder ausgehenden Verbindung den "anteil" in Prozent an. Die Anteile eines Schritts ergeben zusammen 100.
- "grafik" ist "behoerde" (Akten und Körbe), "fertigung" oder "allgemein".
- Setze "dienstzeiten" auf null, wenn rund um die Uhr gearbeitet wird.
- Wähle für "begriffe" und "symbole" (je ein Emoji) Wörter und Bilder, die zur Beschreibung passen. "fall" ist das Bild für die Fälle, die durch den Ablauf wandern.
- "darstellung": "symbole" zeigt große Bilder statt Kästchen, "kaestchen" die normale Ansicht.
- "produkte" sind Zwischen- und Endprodukte (Art: "physisch", "daten", "dokument", "bescheid", "person", "geld" oder "sonst"). Ein Eingang startet mit "produkt", ein Arbeitsplatz macht mit "ergebnis" ein anderes Produkt daraus. Lass "produkte" leer, wenn sie keine Rolle spielen.
- Eine Verbindung mit "zusatz": true erzeugt bei jedem Abschluss des Schritts zusätzlich ein neues Objekt ("produkt", "menge"), z. B. einen Datensatz oder eine Kopie. Der Fall selbst geht über die normalen Verbindungen weiter. Zusatz-Verbindungen zählen nicht zu den Anteilen.
- "strecke" bei einer Verbindung bedeutet, dass ein Weg zurückgelegt wird: "mittel" ist "fuss", "rad", "auto", "lkw", "stapler", "foerderband", "post", "daten" oder "sonst", "meter" die Entfernung, optional "kmh", "fahrzeuge" (Anzahl, 0 = unbegrenzt) und "rueckfahrt": true. Ohne Weg lässt du "strecke" weg.
- Wenn Angaben fehlen, schätze realistische Werte. Halte den Ablauf übersichtlich (höchstens etwa 15 Schritte).`;
  }

  // ---------- Antwort der KI lesen ----------
  function extractJSON(text) {
    const t = String(text || '').replace(/^﻿/, '');
    const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
    let s = fence ? fence[1] : t;
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('In der Antwort steht kein JSON. Bitte die komplette Antwort der KI einfügen.');
    s = s.slice(a, b + 1).replace(/[“”„]/g, '"');
    try { return JSON.parse(s); }
    catch (e) {
      // häufige Fehler: Kommentare und Kommas vor schließenden Klammern
      try { return JSON.parse(s.replace(/\/\/[^\n"]*$/gm, '').replace(/,\s*([}\]])/g, '$1')); }
      catch { throw new Error('Das JSON in der Antwort ist fehlerhaft (' + e.message + ').'); }
    }
  }
  const isScenarioJSON = o => !!o && typeof o === 'object' && (o.format === 'flowtomation-szenario' || Array.isArray(o.schritte));

  const TYPES = { eingang: 'source', start: 'source', quelle: 'source', warteschlange: 'queue', korb: 'queue', puffer: 'queue',
    arbeitsplatz: 'activity', schritt: 'activity', aufgabe: 'activity', taetigkeit: 'activity', tätigkeit: 'activity', ausgang: 'sink', ende: 'sink', ziel: 'sink' };
  const WORKERS = { mensch: 'mensch', person: 'mensch', manuell: 'mensch', bot: 'bot', ki: 'bot', system: 'bot', automat: 'bot', roboter: 'bot',
    wartezeit: 'extern', warten: 'extern', extern: 'extern' };
  const SYMBOL_KEYS = { eingang: 'source', warteschlange: 'queue', mensch: 'mensch', bot: 'bot', wartezeit: 'extern', klaerung: 'clearing', klärung: 'clearing', ausgang: 'sink', fall: 'item' };
  const KIND_ICON = { physisch: '📦', daten: '💾', dokument: '📄', bescheid: '📜', person: '🧑', geld: '💶', sonst: '🔹' };
  const MODE_KEYS = { fuss: 'fuss', fuß: 'fuss', zu_fuss: 'fuss', rad: 'rad', fahrrad: 'rad', auto: 'auto', pkw: 'auto', lkw: 'lkw', stapler: 'stapler',
    gabelstapler: 'stapler', foerderband: 'band', förderband: 'band', band: 'band', post: 'post', kurier: 'post', daten: 'daten', sonst: 'sonst' };
  const hhmmToMin = (v, d) => {
    const m = String(v == null ? '' : v).match(/^(\d{1,2})(?::(\d{2}))?/);
    return m ? Math.min(1440, +m[1] * 60 + (+m[2] || 0)) : d;
  };
  const key = v => String(v == null ? '' : v).trim().toLowerCase();

  function durationOf(d, worker, warn, name) {
    if (typeof d === 'number' || typeof d === 'string') d = { typisch: d };
    d = d && typeof d === 'object' ? d : {};
    const typ = numOr(d.typisch ?? d.mittel ?? d.durchschnitt, null, 0.01);
    let lo = numOr(d.min, null, 0), hi = numOr(d.max, null, 0);
    if (worker === 'extern') return { type: 'exp', a: typ ?? (lo != null && hi != null ? (lo + hi) / 2 : 1440) };
    if (typ == null && lo == null && hi == null) { warn(`„${name}“: keine Dauer angegeben, 4 bis 12 Minuten angenommen.`); return { type: 'dreieck', a: 4, b: 7, c: 12 }; }
    const b = typ ?? ((lo ?? 0) + (hi ?? lo ?? 1)) / 2;
    if (lo == null || lo > b) lo = +(b * 0.6).toFixed(2);
    if (hi == null || hi < b) hi = +(b * 1.6).toFixed(2);
    return { type: 'dreieck', a: lo, b, c: hi };
  }

  // Beschreibung (JSON) → Szenario-Definition und Modell
  function fromDescription(j) {
    if (!isScenarioJSON(j)) throw new Error('Das ist keine Flowtomation-Szenariobeschreibung (es fehlt die Liste „schritte“).');
    const warnings = [], warn = w => warnings.push(w);
    const base = BASES.includes(key(j.grafik).replace('ö', 'oe')) ? key(j.grafik).replace('ö', 'oe') : 'behoerde';
    const t = j.begriffe || {};
    const def = sanitizeDef({
      label: j.name, base, desc: j.beschreibung,
      names: { source: t.eingang, queue: t.warteschlange, activity: t.arbeitsplatz, sink: t.ausgang },
      worker: { mensch: t.mensch, bot: t.bot, extern: t.wartezeit },
      item: t.fall, items: t.faelle || t.fälle,
      costs: j.kosten ? { costHour: j.kosten.mensch_je_stunde, botMonth: j.kosten.bot_je_monat, botCase: j.kosten.bot_je_fall } : undefined,
      icons: Object.fromEntries(Object.entries(j.symbole || {}).map(([k, v]) => [SYMBOL_KEYS[key(k)], v]).filter(([k]) => k)),
      style: /symbol/.test(key(j.darstellung)) ? 'symbol' : undefined,
    });
    // Produkte
    const products = [], prodIds = new Set();
    for (const p of Array.isArray(j.produkte) ? j.produkte : []) {
      const id = str(p && (p.id || p.name), 40); if (!id || prodIds.has(id)) continue;
      const kind = KIND_ICON[key(p.art)] ? key(p.art) : 'sonst';
      prodIds.add(id); products.push({ id, name: str(p.name, 60) || id, kind, icon: str(p.symbol, 8) || KIND_ICON[kind] });
    }
    const prodOf = (v, name) => { const id = str(v, 40); if (!id) return undefined; if (prodIds.has(id)) return id; warn(`„${name}“: Produkt „${id}“ ist nicht unter „produkte“ angelegt – ignoriert.`); return undefined; };

    // Einstellungen: Dienstzeiten → Kalender
    const dz = j.dienstzeiten;
    let calendar = { on: false, workStart: 480, workEnd: 960, workDays: [1, 1, 1, 1, 1, 0, 0] };
    if (dz && typeof dz === 'object') {
      const tage = Array.isArray(dz.tage) ? dz.tage.map(x => DAYS.indexOf(String(x).slice(0, 2).replace(/^./, c => c.toUpperCase()))) : [0, 1, 2, 3, 4];
      const workDays = DAYS.map((_, i) => (tage.includes(i) ? 1 : 0));
      const ws = hhmmToMin(dz.von, 480), we = hhmmToMin(dz.bis, 960);
      calendar = { on: true, workStart: ws, workEnd: we > ws ? we : Math.min(1440, ws + 480), workDays: workDays.some(Boolean) ? workDays : [1, 1, 1, 1, 1, 0, 0] };
    }
    const unit = calendar.on ? 'Minuten' : (['Minuten', 'Stunden', 'Sekunden', 'Tage'].includes(j.zeiteinheit) ? j.zeiteinheit : 'Minuten');
    const settingsBase = calendar.on
      ? { duration: 4 * WEEK, warmup: WEEK, unit, seed: 1, trials: 20, dayLength: 0, calendar }
      : { duration: numOr(j.laufzeit, base === 'fertigung' ? 2400 : 2400, 1), warmup: 0, unit, seed: 1, trials: 10, dayLength: 0, calendar };
    const settings = products.length ? { ...settingsBase, products } : settingsBase;
    const profile = calendar.on ? {
      hours: Array.from({ length: 24 }, (_, h) => (h * 60 + 30 > calendar.workStart && h * 60 + 30 < calendar.workEnd ? 100 : 0)),
      days: calendar.workDays.map(x => (x ? 100 : 0)),
    } : null;

    // Schritte
    const objects = [], idOf = {};
    let n = 0;
    const oid = () => 'p' + (++n);
    let needsVolume = false;
    for (const s of j.schritte) {
      if (!s || typeof s !== 'object') continue;
      const type = TYPES[key(s.typ)];
      const name = str(s.name, 60) || str(s.id, 60) || 'Schritt';
      if (!type) { warn(`„${name}“: unbekannter Typ „${s.typ}“ – übersprungen.`); continue; }
      const o = { id: oid(), type, name, x: 0, y: 0, routing: 'erste' };
      const desc = str(s.beschreibung, 400); if (desc) o.desc = desc;
      const ic = str(s.symbol, 24); if (ic) o.icon = ic;
      if (type === 'source') {
        const a = numOr(s.abstand, null, 0.01);
        if (a == null) needsVolume = true;
        o.dist = { type: 'exp', a: a ?? 30 };
        if (profile) o.profile = { hours: [...profile.hours], days: [...profile.days] };
        const pr = prodOf(s.produkt, name); if (pr) o.product = pr;
      }
      if (type === 'queue') o.capacity = Math.round(numOr(s.kapazitaet ?? s.kapazität, 0, 0));
      if (type === 'activity') {
        const w = WORKERS[key(s.besetzung)] || 'mensch';
        if (s.besetzung && !WORKERS[key(s.besetzung)]) warn(`„${name}“: Besetzung „${s.besetzung}“ unbekannt, Mensch angenommen.`);
        o.worker = w;
        o.servers = Math.round(numOr(s.anzahl, w === 'extern' ? 100 : 1, 1, 1000));
        o.dist = durationOf(s.dauer, w, warn, name);
        o.efficiency = Math.round(numOr(s.bot_schneller_prozent, 80, 0, 95));
        const er = numOr(s.bot_fehlerquote, 0, 0, 100); if (er) o.errorRate = er;
        const ch = numOr(s.kosten_je_stunde, null, 0); if (ch != null) o.costHour = ch;
        const pr = prodOf(s.ergebnis, name); if (pr) o.product = pr;
      }
      objects.push(o);
      const id = str(s.id, 60);
      if (id) { if (idOf[id]) warn(`Die Kennung „${id}“ kommt doppelt vor.`); else idOf[id] = o; }
      if (!idOf[name]) idOf[name] = o;   // Verbindungen dürfen auch Namen verwenden
    }
    if (!objects.some(o => o.type === 'source')) throw new Error('Die Beschreibung enthält keinen Eingang (typ „eingang“).');

    // Verbindungen
    let links = [];
    for (const v of Array.isArray(j.verbindungen) ? j.verbindungen : []) {
      const a = idOf[str(v && v.von, 60)], b = idOf[str(v && v.nach, 60)];
      if (!a || !b) { warn(`Verbindung ${v && v.von} → ${v && v.nach}: Schritt nicht gefunden – übersprungen.`); continue; }
      if (a.type === 'sink') { warn(`„${a.name}“ ist ein Ausgang und kann nicht weiterleiten – Verbindung übersprungen.`); continue; }
      const l = { from: a.id, to: b.id, weight: numOr(v.anteil, null, 0, 100) };
      const lb = str(v.beschriftung, 40); if (lb) l.label = lb;
      if (v.zusatz === true) {
        if (a.type !== 'activity') { warn(`Zusatz-Ausgabe von „${a.name}“: nur an Arbeitsplätzen möglich – übersprungen.`); continue; }
        Object.assign(l, { copy: true, weight: 100, qty: Math.round(numOr(v.menge, 1, 1, 100)) });
        const pr = prodOf(v.produkt, a.name); if (pr) l.product = pr;
      }
      const st = v.strecke;
      if (st && typeof st === 'object') {
        const mode = MODE_KEYS[key(st.mittel).replace(/\s+/g, '_')] || 'sonst';
        const tr = { mode, meters: Math.round(numOr(st.meter ?? (st.km != null ? numOr(st.km, 0) * 1000 : null), 0, 0)) };
        const kmh = numOr(st.kmh, null, 0.01); if (kmh != null) tr.kmh = kmh;
        const veh = Math.round(numOr(st.fahrzeuge, 0, 0, 1000)); if (veh) tr.vehicles = veh;
        if (st.rueckfahrt === true || st.rückfahrt === true) tr.back = true;
        if (tr.meters > 0) l.transport = tr; else warn(`Strecke ${a.name} → ${b.name}: keine Entfernung angegeben – ohne Strecke übernommen.`);
      }
      links.push(l);
    }
    // Schritte ohne Weiterleitung enden im (ggf. neuen) Ausgang
    let sink = objects.find(o => o.type === 'sink');
    for (const o of objects) {
      if (o.type === 'sink' || links.some(l => l.from === o.id && !l.copy)) continue;
      if (!sink) { sink = { id: oid(), type: 'sink', name: def.names?.sink || 'Ende', x: 0, y: 0, routing: 'erste' }; objects.push(sink); warn('Es gab keinen Ausgang – „Ende“ ergänzt.'); }
      links.push({ from: o.id, to: sink.id, weight: null });
      warn(`„${o.name}“ hatte keine Weiterleitung und führt jetzt zum Ausgang „${sink.name}“.`);
    }
    // Anteile: bei mehreren Wegen prozentual, fehlende gleichmäßig verteilen und auf 100 bringen
    for (const o of objects) {
      const ls = links.filter(l => l.from === o.id && !l.copy);
      if (ls.length <= 1) { ls.forEach(l => { l.weight = 100; }); continue; }
      o.routing = 'prozent';
      const given = ls.filter(l => l.weight != null), sum = given.reduce((x, l) => x + l.weight, 0), miss = ls.length - given.length;
      if (miss) { const rest = Math.max(0, 100 - sum) / miss; ls.filter(l => l.weight == null).forEach(l => { l.weight = rest; }); }
      const tot = ls.reduce((x, l) => x + l.weight, 0);
      if (!tot) ls.forEach(l => { l.weight = 100 / ls.length; });
      else if (Math.abs(tot - 100) > 0.5) { warn(`„${o.name}“: Anteile ergaben ${+tot.toFixed(1)} % und wurden auf 100 % umgerechnet.`); ls.forEach(l => { l.weight = l.weight * 100 / tot; }); }
      // runden, Rest auf den größten Anteil
      ls.forEach(l => { l.weight = Math.round(l.weight); });
      const diff = 100 - ls.reduce((x, l) => x + l.weight, 0);
      if (diff) ls.reduce((m, l) => (l.weight > m.weight ? l : m)).weight += diff;
    }

    // Körbe vor Menschen und Bots ergänzen, wo keine Warteschlange davor steht
    if (j.koerbe !== false) {
      const qName = def.names?.queue || QUEUE_PREFIX[base];
      for (const o of [...objects]) {
        if (o.type !== 'activity' || o.worker === 'extern') continue;
        const inc = links.filter(l => l.to === o.id);
        if (inc.length && inc.every(l => objects.find(x => x.id === l.from).type === 'queue')) continue;
        const q = { id: oid(), type: 'queue', name: `${qName}: ${o.name}`.slice(0, 60), x: 0, y: 0, capacity: 0, routing: 'erste' };
        objects.splice(objects.indexOf(o), 0, q);
        for (const l of inc) l.to = q.id;
        links.push({ from: q.id, to: o.id, weight: 100 });
      }
    }

    // Fehlerquoten von Bots: Klärfälle gehen in ein Clearing und danach zurück
    const withErr = objects.filter(o => o.type === 'activity' && o.errorRate > 0);
    if (withErr.length) {
      const cq = { id: oid(), type: 'queue', name: `${def.names?.queue || QUEUE_PREFIX[base]}: Clearing`, x: 0, y: 0, capacity: 0, routing: 'erste' };
      const ca = { id: oid(), type: 'activity', name: 'Clearing', x: 0, y: 0, servers: 1, dist: { type: 'dreieck', a: 8, b: 12, c: 25 },
        routing: 'erste', worker: 'mensch', clearing: true, efficiency: 0 };
      objects.push(cq, ca);
      links.push({ from: cq.id, to: ca.id, weight: 100 });
      for (const o of withErr) links.push({ from: o.id, to: cq.id, error: true });
    }

    if (global.FlowImport && global.FlowImport.autoLayout) global.FlowImport.autoLayout(objects, links);
    else objects.forEach((o, i) => { o.x = 20 + (i % 6) * 190; o.y = 120 + Math.floor(i / 6) * 160; });
    for (const l of links) if (l.weight == null) delete l.weight;
    return { def, model: { settings, objects: objects.map(clean), links }, warnings, needsVolume };
  }

  const API = { BASES, PARTS, sanitizeDef, buildPrompt, extractJSON, isScenarioJSON, fromDescription, EXAMPLE };
  global.FlowBaukasten = API;
  if (typeof module !== 'undefined') module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
