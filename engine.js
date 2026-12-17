// Ereignisdiskrete Simulations-Engine (ohne Abhängigkeiten, läuft im Browser und in Node)
(function (global) {
  'use strict';

  // --- Zufallszahlen (reproduzierbar über Seed) ---
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const DISTS = {
    fest:    { label: 'Fest',           params: ['Wert'] },
    exp:     { label: 'Exponentiell',   params: ['Mittelwert'] },
    gleich:  { label: 'Gleichverteilt', params: ['Min', 'Max'] },
    normal:  { label: 'Normal',         params: ['Mittelwert', 'Std.-Abw.'] },
    dreieck: { label: 'Dreieck',        params: ['Min', 'Modus', 'Max'] },
  };

  function sample(d, rnd) {
    const a = +d.a || 0, b = +d.b || 0, c = +d.c || 0;
    switch (d.type) {
      case 'fest': return Math.max(0, a);
      case 'exp': return -Math.log(1 - rnd()) * a;
      case 'gleich': return a + (b - a) * rnd();
      case 'normal': {
        const u = 1 - rnd(), v = rnd();
        return Math.max(0, a + b * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v));
      }
      case 'dreieck': {
        if (c <= a) return a;
        const u = rnd(), f = (b - a) / (c - a);
        return u < f ? a + Math.sqrt(u * (c - a) * (b - a)) : c - Math.sqrt((1 - u) * (c - a) * (c - b));
      }
      default: return a;
    }
  }

  function describeDist(d) {
    const p = DISTS[d.type]; if (!p) return '?';
    const vals = [d.a, d.b, d.c].slice(0, p.params.length);
    return `${p.label}(${vals.join('; ')})`;
  }

  function hashSeed(seed, str) {
    let h = (2166136261 ^ seed) >>> 0;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
    return (h ^ (h >>> 15)) >>> 0 || 1;
  }

  // --- Kalender: t = 0 ist Montag 00:00, Zeiteinheit Minuten ---
  const DAY = 1440, WEEK = 7 * DAY;
  const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  class Calendar {
    constructor(c) {
      this.ws = Math.max(0, Math.min(DAY, +c.workStart || 0));
      this.we = Math.max(this.ws, Math.min(DAY, c.workEnd == null ? DAY : +c.workEnd));
      this.days = (c.workDays || [1, 1, 1, 1, 1, 0, 0]).map(Boolean);
      this.none = this.we <= this.ws || !this.days.some(Boolean);
    }
    dow(t) { return Math.floor(t / DAY) % 7; }
    onDuty(t) { const tod = t - Math.floor(t / DAY) * DAY; return !this.none && this.days[this.dow(t)] && tod >= this.ws && tod < this.we; }
    // nächster Dienstbeginn ab t (t selbst, wenn im Dienst)
    nextStart(t) {
      if (this.none) return Infinity;
      if (this.onDuty(t)) return t;
      const d0 = Math.floor(t / DAY);
      for (let k = 0; k <= 8; k++) {
        const d = d0 + k, s = d * DAY + this.ws;
        if (this.days[d % 7] && s >= t) return s;
      }
      return Infinity;
    }
    // Dienstzeit zwischen a und b
    between(a, b) {
      if (b <= a || this.none) return 0;
      let sum = 0;
      for (let d = Math.floor(a / DAY); d * DAY < b; d++) {
        if (!this.days[d % 7]) continue;
        const s = Math.max(a, d * DAY + this.ws), e = Math.min(b, d * DAY + this.we);
        if (e > s) sum += e - s;
      }
      return sum;
    }
    // Zeitpunkt, an dem d Minuten Dienstzeit ab t erledigt sind (Arbeit ruht außerhalb der Dienstzeit)
    addWork(t, d) {
      if (this.none) return Infinity;
      for (let guard = 0; guard < 100000; guard++) {
        t = this.nextStart(t);
        const end = Math.floor(t / DAY) * DAY + this.we, avail = end - t;
        if (d <= avail) return t + d;
        d -= avail; t = end;
      }
      return Infinity;
    }
  }
  // Aufkommens-Faktor einer Quelle nach Uhrzeit und Wochentag (Profilwerte in %)
  function profileFactor(p, t) {
    const h = Math.floor((t % DAY) / 60), d = Math.floor(t / DAY) % 7;
    return (p.hours[h] ?? 100) / 100 * (p.days[d] ?? 100) / 100;
  }
  function profileMax(p) { return Math.max(...p.hours) / 100 * Math.max(...p.days) / 100; }
  // erwartete Ankünfte pro Woche
  function weeklyVolume(o) {
    const mean = +o.dist.a || 1;
    if (!o.profile) return WEEK / mean * Math.max(1, +o.batch || 1);
    const hs = o.profile.hours.reduce((a, v) => a + v / 100, 0), ds = o.profile.days.reduce((a, v) => a + v / 100, 0);
    return hs * ds * 60 / mean * Math.max(1, +o.batch || 1);
  }

  // Bots verkürzen die Bearbeitungszeit um den Effizienzfaktor (in %)
  function timeFactor(o) {
    if (o.worker !== 'bot') return 1;
    const eff = Math.min(100, Math.max(0, +(o.efficiency ?? 80)));
    return 1 - eff / 100;
  }

  // Kosten: Stundensätze in Simulationszeit umrechnen
  const HOURS_PER_UNIT = { Minuten: 1 / 60, Minute: 1 / 60, min: 1 / 60, Sekunden: 1 / 3600, s: 1 / 3600, Stunden: 1, h: 1, Tage: 24, d: 24 };
  function hoursPerUnit(unit) { return HOURS_PER_UNIT[String(unit || 'Minuten').trim()] ?? 1 / 60; }
  const MONTH_HOURS = 730;   // Ø Stunden pro Monat (365 × 24 / 12)
  // Kosten eines Arbeitsplatzes: bezahlte Zeit × Satz + Kosten je Fall
  function activityCost(o, paidUnits, done, unit) {
    const h = paidUnits * hoursPerUnit(unit);
    if (o.worker === 'bot') return h * (+o.botMonth || 0) / MONTH_HOURS + done * (+o.botCase || 0);
    if (o.worker === 'extern') return done * (+o.costCase || 0);
    return h * (+o.costHour || 0) + done * (+o.costCase || 0);
  }

  // --- Strecken (Transport zwischen zwei Schritten) ---
  // transport: { mode, meters, kmh, vehicles (0 = unbegrenzt), back (Rückfahrt leer), vary (%), load (min Laden), costKm }
  const MODES = {
    fuss: { label: 'Fußweg', icon: '🚶', kmh: 4.5 }, rad: { label: 'Fahrrad', icon: '🚲', kmh: 15 },
    auto: { label: 'Auto', icon: '🚗', kmh: 35 }, lkw: { label: 'LKW', icon: '🚚', kmh: 50 },
    stapler: { label: 'Gabelstapler', icon: '🚜', kmh: 8 }, band: { label: 'Förderband', icon: '⛓️', kmh: 1.8 },
    bus: { label: 'Bus', icon: '🚌', kmh: 65 }, post: { label: 'Post / Kurier', icon: '📮', kmh: 1 }, daten: { label: 'Datenleitung', icon: '🔌', kmh: 1e6 },
    sonst: { label: 'Sonstiges', icon: '➜', kmh: 10 },
  };
  // Fahrzeit einer Strecke in Minuten (ohne Schwankung)
  function tripMinutes(tr) {
    if (!tr) return 0;
    const m = MODES[tr.mode] || MODES.sonst, kmh = +tr.kmh > 0 ? +tr.kmh : m.kmh;
    return Math.max(0, (+tr.meters || 0) / 1000 / kmh * 60 + (+tr.load || 0));
  }
  // Strecken werden zu eigenen (unsichtbaren) Transport-Objekten zwischen den beiden Schritten
  function expandTransports(model) {
    const ids = new Set(model.objects.map(o => o.id));
    const objects = [...model.objects], links = [];
    for (const l of model.links) {
      if (l.error || !l.transport || !(tripMinutes(l.transport) > 0) || !ids.has(l.from) || !ids.has(l.to)) { links.push(l); continue; }
      const id = `${l.from}~${l.to}`;
      if (ids.has(id)) { links.push(l); continue; }
      ids.add(id);
      objects.push({ id, type: 'transport', name: l.transport.name || (MODES[l.transport.mode] || MODES.sonst).label, transport: l.transport, routing: 'erste', link: l });
      links.push({ ...l, to: id, transport: undefined }, { from: id, to: l.to, weight: 100 });
    }
    return { objects, links };
  }

  // --- Ereignisliste (binärer Heap) ---
  class Heap {
    constructor() { this.a = []; }
    get size() { return this.a.length; }
    peek() { return this.a[0]; }
    less(i, j) { const x = this.a[i], y = this.a[j]; return x.t < y.t || (x.t === y.t && x.s < y.s); }
    swap(i, j) { const t = this.a[i]; this.a[i] = this.a[j]; this.a[j] = t; }
    push(e) {
      const a = this.a; a.push(e); let i = a.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (!this.less(i, p)) break; this.swap(i, p); i = p; }
    }
    pop() {
      const a = this.a, top = a[0], last = a.pop();
      if (a.length) {
        a[0] = last; let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1; let m = i;
          if (l < a.length && this.less(l, m)) m = l;
          if (r < a.length && this.less(r, m)) m = r;
          if (m === i) break; this.swap(i, m); i = m;
        }
      }
      return top;
    }
  }

  // --- Simulation ---
  class Simulation {
    constructor(model, opts = {}) {
      this.duration = +opts.duration || 480;
      this.warmup = +opts.warmup || 0;
      this.seed = (opts.seed >>> 0) || 1;
      this.onMove = opts.onMove || null;
      this.unit = opts.unit || 'Minuten';
      this.cal = opts.calendar && opts.calendar.on ? new Calendar(opts.calendar) : null;
      this.t = 0; this.seq = 0; this.events = new Heap();
      this.itemSeq = 0; this.collecting = this.warmup <= 0;
      this.wip = 0; this.wipArea = 0; this.wipLast = 0; this.statStart = 0;

      model = expandTransports(model);
      this.minPerUnit = 60 * hoursPerUnit(this.unit);
      this.nodes = {}; this.out = {}; this.inn = {}; this.copies = {};
      for (const o of model.objects) {
        this.nodes[o.id] = this.makeNode(o);
        this.out[o.id] = []; this.inn[o.id] = [];
      }
      this.errOut = {};
      for (const l of model.links) {
        if (!this.nodes[l.from] || !this.nodes[l.to]) continue;
        if (l.error) this.errOut[l.from] = l.to;   // Fehlerausgang eines Bots → Clearing
        else if (l.copy) (this.copies[l.from] = this.copies[l.from] || []).push({ to: l.to, product: l.product || null, qty: Math.max(1, Math.round(+l.qty || 1)) });
        else this.out[l.from].push({ to: l.to, w: Math.max(0, +l.weight || 0) });
        this.inn[l.to].push(l.from);
      }
      // Zusatz-Ausgaben (Nebenprodukte) zählen nicht als Vorgänger für das Nachfassen
      for (const [from, cs] of Object.entries(this.copies)) for (const c of cs) this.inn[c.to] = this.inn[c.to].filter(x => x !== from);
      this.clearingNodes = Object.values(this.nodes).filter(n => n.type === 'activity' && n.clearing);
      for (const n of Object.values(this.nodes)) n.reset(0);
      for (const n of Object.values(this.nodes)) if (n.type === 'source') n.scheduleNext();
      // Dienstbeginn: Arbeitsplätze holen sich wieder Arbeit
      if (this.cal) for (const n of Object.values(this.nodes)) if (n.type === 'activity') {
        const shift = () => {
          this.notifyUpstream(n);
          const nxt = this.cal.nextStart(Math.floor(this.t / DAY) * DAY + DAY);
          if (nxt <= this.duration) this.at(nxt, shift);
        };
        const first = this.cal.nextStart(0);
        if (first <= this.duration) this.at(first, shift);
      }
      if (this.warmup > 0) this.at(this.warmup, () => this.resetStats());
      // Zeitreihe: Arbeitsvorrat je Warteschlange + Bestand im System
      this.series = null;
      if (opts.record) {
        const qs = Object.values(this.nodes).filter(n => n.type === 'queue');
        this.series = { t: [], wip: [], q: Object.fromEntries(qs.map(n => [n.id, []])) };
        const step = Math.max(this.duration / (this.cal ? 600 : 300), 1e-6);
        const sampleFn = () => {
          this.series.t.push(this.t); this.series.wip.push(this.wip);
          for (const n of qs) this.series.q[n.id].push(n.items.length);
          if (this.t + step <= this.duration + 1e-9) this.at(this.t + step, sampleFn);
        };
        this.at(0, sampleFn);
      }
    }

    at(t, fn) { this.events.push({ t, s: this.seq++, fn }); }

    tickWip() { this.wipArea += this.wip * (this.t - this.wipLast); this.wipLast = this.t; }

    resetStats() {
      this.collecting = true; this.statStart = this.t;
      this.tickWip(); this.wipArea = 0;
      for (const n of Object.values(this.nodes)) { n.tick(); n.reset(this.t); }
    }

    // Läuft bis zur Zeit `until` (oder Ende). Gibt true zurück, wenn fertig.
    runUntil(until) {
      const end = Math.min(until, this.duration);
      while (this.events.size && this.events.peek().t <= end) {
        const e = this.events.pop(); this.t = e.t; e.fn();
      }
      this.t = end;
      return this.done = end >= this.duration;
    }
    run() { this.runUntil(Infinity); return this.results(); }

    // Leitet ein Objekt von `node` an einen Nachfolger weiter. true = erfolgreich.
    route(node, item) {
      // Nach dem Clearing geht der Fall dorthin weiter, wohin der Bot ihn geschickt hätte
      const resumed = !item.forceTo && !!(node.clearing && item.resume && this.nodes[item.resume]);
      const from = resumed ? this.nodes[item.resume] : node;
      const tryTo = to => {
        const target = this.nodes[to];
        if (!target.canAccept()) return false;
        if (this.onMove) this.onMove(node.id, to, item);
        if (resumed) item.resume = null;
        target.accept(item); return true;
      };
      // Klärfall: geht zwingend an den Fehlerausgang
      if (item.forceTo) {
        const to = item.forceTo; item.forceTo = null;
        if (tryTo(to)) return true;
        item.forceTo = to; return false;
      }
      const outs = this.out[from.id];
      if (!outs.length) return false;
      if (from.routing === 'prozent') {
        if (item.pick == null) {
          const total = outs.reduce((s, o) => s + o.w, 0);
          let r = from.rndRoute() * (total || outs.length), idx = 0;
          for (; idx < outs.length - 1; idx++) { r -= total ? outs[idx].w : 1; if (r < 0) break; }
          item.pick = outs[idx].to;
        }
        const pick = item.pick;
        item.pick = null;
        if (tryTo(pick)) return true;
        item.pick = pick; return false;
      }
      if (from.routing === 'reihum') {
        for (let k = 0; k < outs.length; k++) {
          const i = (from.rr + k) % outs.length;
          if (tryTo(outs[i].to)) { from.rr = (i + 1) % outs.length; return true; }
        }
        return false;
      }
      for (const o of outs) if (tryTo(o.to)) return true; // 'erste': erster freier Nachfolger
      return false;
    }

    // Zusatz-Ausgaben: bei jedem Abschluss entstehen neue Objekte (z. B. Datensatz, Kopie, Zwischenprodukt)
    emitCopies(node, item) {
      for (const c of this.copies[node.id] || []) for (let k = 0; k < c.qty; k++) {
        const copy = { id: ++this.itemSeq, born: this.t, pick: null, copy: true, product: c.product || item.product || null };
        node.emitted = (node.emitted || 0) + 1;
        const target = this.nodes[c.to];
        if (target.canAccept()) { if (this.onMove) this.onMove(node.id, c.to, copy); target.accept(copy); }
        else node.copyLost = (node.copyLost || 0) + 1;
      }
    }

    notifyUpstream(node) {
      for (const p of this.inn[node.id]) this.nodes[p].retry();
      // Clearing gibt Fälle an Nachfolger anderer Schritte zurück – auch dort nachfassen
      for (const c of this.clearingNodes) if (c.blocked.length && c !== node) c.retry();
    }

    makeNode(o) {
      const sim = this;
      const base = {
        id: o.id, type: o.type, name: o.name, routing: o.routing || 'erste', rr: 0, last: 0,
        // eigener Zufallsstrom je Objekt (Common Random Numbers für faire Vergleiche)
        rnd: mulberry32(hashSeed(sim.seed, o.id)), rndRoute: mulberry32(hashSeed(sim.seed + 1013, o.id)),
        tick() { this.last = sim.t; }, reset() {}, retry() {}, canAccept() { return false; }, accept() {},
      };

      if (o.type === 'source') return Object.assign(base, {
        reset() { this.created = 0; this.lost = 0; },
        scheduleNext() {
          const p = sim.cal && o.profile ? o.profile : null;
          if (!p) { sim.at(sim.t + sample(o.dist, this.rnd), () => this.arrive()); return; }
          const max = profileMax(p);
          if (!(max > 0)) return;
          let t = sim.t;
          if (o.dist.type === 'exp') {
            // inhomogener Poisson-Prozess per Ausdünnung: exakt für zeitabhängige Raten
            for (let i = 0; i < 1e6; i++) {
              t += sample({ type: 'exp', a: (+o.dist.a || 1) / max }, this.rnd);
              if (t > sim.duration) return;
              if (this.rnd() * max < profileFactor(p, t)) break;
            }
          } else {
            const dt = sample(o.dist, this.rnd);
            for (let i = 0; i < 2000; i++) {
              const f = profileFactor(p, t);
              if (f > 0) { t += dt / f; break; }
              t = (Math.floor(t / 60) + 1) * 60;   // zur nächsten Stunde mit Aufkommen springen
            }
          }
          sim.at(t, () => this.arrive());
        },
        arrive() {
          const n = Math.max(1, Math.round(+o.batch || 1));
          for (let k = 0; k < n; k++) {
            const item = { id: ++sim.itemSeq, born: sim.t, pick: null, product: o.product || null };
            this.created++;
            sim.tickWip(); sim.wip++;
            if (!sim.route(this, item)) { this.lost++; sim.tickWip(); sim.wip--; }
          }
          if (!(o.limit > 0) || sim.itemSeq < o.limit) this.scheduleNext();
        },
      });

      if (o.type === 'queue') return Object.assign(base, {
        items: [], cap: o.capacity > 0 ? +o.capacity : Infinity, fwd: false, again: false,
        tick() { this.area += this.items.length * (sim.t - this.last); this.last = sim.t; },
        reset(t) {
          this.area = 0; this.last = t; this.entered = 0; this.left = 0; this.waitSum = 0;
          this.waitMax = 0; this.maxLen = this.items.length;
        },
        canAccept() { return this.items.length < this.cap; },
        accept(item) {
          this.tick(); item.qIn = sim.t; this.items.push(item); this.entered++;
          this.maxLen = Math.max(this.maxLen, this.items.length);
          this.retry();
        },
        retry() {
          if (this.fwd) { this.again = true; return; }
          this.fwd = true; let moved = false;
          do {
            this.again = false;
            while (this.items.length && sim.route(this, this.items[0])) {
              this.tick(); const it = this.items.shift(); moved = true;
              const w = sim.t - it.qIn; this.left++; this.waitSum += w; this.waitMax = Math.max(this.waitMax, w);
            }
          } while (this.again);
          this.fwd = false;
          if (moved) sim.notifyUpstream(this);
        },
      });

      if (o.type === 'activity') return Object.assign(base, {
        servers: Math.max(1, Math.round(+o.servers || 1)), working: 0, blocked: [],
        worker: ['bot', 'extern'].includes(o.worker) ? o.worker : 'mensch',
        clearing: !!o.clearing, o,
        rndErr: mulberry32(hashSeed(sim.seed + 2027, o.id)),
        factor: timeFactor(o),
        // Menschen arbeiten nur in der Dienstzeit, Bots und externe Wartezeiten rund um die Uhr
        shifted() { return !!sim.cal && this.worker === 'mensch'; },
        onDuty(t = sim.t) { return !this.shifted() || sim.cal.onDuty(t); },
        tick() {
          const dt = this.shifted() ? sim.cal.between(this.last, sim.t) : sim.t - this.last;
          this.busyArea += this.working * dt; this.blockArea += this.blocked.length * dt;
          this.availArea += this.servers * dt; this.last = sim.t;
        },
        reset(t) { this.busyArea = 0; this.blockArea = 0; this.availArea = 0; this.last = t; this.done = 0; this.started = 0; this.procSum = 0; this.errors = 0; this.emitted = 0; this.copyLost = 0; },
        canAccept() { return this.working + this.blocked.length < this.servers && this.onDuty(); },
        accept(item) {
          this.tick(); this.working++; this.started++;
          const d = sample(o.dist, this.rnd) * this.factor; item.actStart = sim.t; item.procD = d;
          const end = this.shifted() ? sim.cal.addWork(sim.t, d) : sim.t + d;
          if (isFinite(end)) sim.at(end, () => this.finish(item));
        },
        finish(item) {
          this.tick(); this.working--; this.done++; this.procSum += item.procD;
          if (o.product) item.product = o.product;   // Ergebnis dieses Schritts
          if (sim.copies[this.id]) sim.emitCopies(this, item);
          // Fehlerquote des Bots: Fall muss manuell geklärt werden
          if (this.worker === 'bot' && sim.errOut[this.id]) {
            const u = this.rndErr();
            if (u * 100 < (+o.errorRate || 0)) { item.forceTo = sim.errOut[this.id]; item.resume = this.id; item.hadError = true; this.errors++; }
          }
          if (sim.route(this, item)) sim.notifyUpstream(this);
          else { this.blocked.push(item); }
        },
        retry() {
          let moved = false;
          while (this.blocked.length && sim.route(this, this.blocked[0])) { this.tick(); this.blocked.shift(); moved = true; }
          if (moved) sim.notifyUpstream(this);
        },
      });

      if (o.type === 'transport') {
        const tr = o.transport, minutes = tripMinutes(tr), vary = Math.min(90, Math.max(0, +tr.vary || 0)) / 100;
        const unitT = minutes / sim.minPerUnit;
        const veh = Math.round(+tr.vehicles || 0);
        return Object.assign(base, {
          transport: tr, link: o.link, servers: veh > 0 ? veh : Infinity, moving: [], blocked: [], busy: 0,
          tripTime() { return vary ? sample({ type: 'dreieck', a: unitT * (1 - vary), b: unitT, c: unitT * (1 + vary) }, this.rnd) : unitT; },
          tick() { this.busyArea += this.busy * (sim.t - this.last); this.last = sim.t; },
          reset(t) { this.busyArea = 0; this.last = t; this.trips = 0; this.tripSum = 0; },
          canAccept() { return this.busy < this.servers; },
          accept(item) {
            this.tick(); this.busy++;
            const d = this.tripTime(); item.trStart = sim.t; item.trD = d; this.moving.push(item);
            sim.at(sim.t + d, () => this.arrive(item));
          },
          arrive(item) {
            this.moving.splice(this.moving.indexOf(item), 1);
            this.trips++; this.tripSum += item.trD;
            if (sim.route(this, item)) this.release(item); else this.blocked.push(item);
          },
          // Fahrzeug wird frei (mit Rückfahrt erst nach der Leerfahrt)
          release(item) {
            const free = () => { this.tick(); this.busy--; sim.notifyUpstream(this); };
            if (tr.back && this.servers < Infinity) sim.at(sim.t + item.trD, free); else free();
          },
          retry() {
            while (this.blocked.length && sim.route(this, this.blocked[0])) this.release(this.blocked.shift());
          },
        });
      }

      if (o.type === 'sink') return Object.assign(base, {
        reset() { this.count = 0; this.sum = 0; this.min = Infinity; this.max = 0; this.cleared = 0; this.copies = 0; this.byProduct = {}; },
        canAccept() { return true; },
        accept(item) {
          const pk = item.product || '';
          if (item.copy) {   // Nebenprodukt: zählt beim Produkt, nicht beim Durchsatz der Fälle
            if (sim.collecting && item.born >= sim.statStart) { this.copies++; const b = this.byProduct[pk] = this.byProduct[pk] || { count: 0, sum: 0 }; b.count++; }
            return;
          }
          sim.tickWip(); sim.wip--;
          if (!sim.collecting || item.born < sim.statStart) { if (sim.collecting) this.count++; return; }
          const bp = this.byProduct[pk] = this.byProduct[pk] || { count: 0, sum: 0 };
          bp.count++; bp.sum += sim.t - item.born;
          const st = sim.t - item.born;
          if (item.hadError) this.cleared++;
          this.count++; this.sum += st; this.min = Math.min(this.min, st); this.max = Math.max(this.max, st);
        },
      });

      return base;
    }

    // Kennzahlen pro Objekt
    results() {
      for (const n of Object.values(this.nodes)) n.tick();
      this.tickWip();
      const T = Math.max(1e-9, this.t - this.statStart);
      const res = { time: this.t, period: T, objects: {}, overall: {}, products: {} };
      let out = 0, sum = 0, cnt = 0, clr = 0, cost = 0;
      for (const n of Object.values(this.nodes)) {
        const r = { name: n.name, type: n.type };
        if (n.type === 'source') { r['Erzeugt'] = n.created; r['Abgewiesen'] = n.lost; }
        if (n.type === 'queue') {
          r['Ø Länge'] = n.area / T; r['Max. Länge'] = n.maxLen; r['Aktuell'] = n.items.length;
          r['Ø Wartezeit'] = n.left ? n.waitSum / n.left : 0; r['Max. Wartezeit'] = n.waitMax;
        }
        if (n.type === 'activity') {
          const avail = n.availArea || 1e-9;
          r['Auslastung %'] = n.availArea ? 100 * n.busyArea / avail : 0;
          r['Blockiert %'] = n.availArea ? 100 * n.blockArea / avail : 0;
          r['Leerlauf %'] = Math.max(0, 100 - r['Auslastung %'] - r['Blockiert %']);
          r['Bearbeitet'] = n.done; r['Ø Bearbeitungszeit'] = n.done ? n.procSum / n.done : 0;
          if (n.errors || n.worker === 'bot') r['Klärfälle'] = n.errors;
          r['Kosten'] = activityCost({ ...n.o, worker: n.worker }, n.availArea, n.done, this.unit);
          cost += r['Kosten'];
        }
        if (n.type === 'transport') {
          const km = (+n.transport.meters || 0) / 1000;
          r['Fahrten'] = n.trips; r['Ø Fahrzeit'] = n.trips ? n.tripSum / n.trips : 0;
          if (n.servers < Infinity) r['Auslastung Fahrzeuge %'] = 100 * n.busyArea / (n.servers * T);
          r['Kilometer'] = n.trips * km * (n.transport.back ? 2 : 1);
          r['Kosten'] = r['Kilometer'] * (+n.transport.costKm || 0);
          r.from = n.link.from; r.to = n.link.to;
          cost += r['Kosten'];
        }
        if (n.type === 'activity' && n.emitted) r['Zusatz-Ausgaben'] = n.emitted;
        if (n.type === 'sink') {
          if (n.copies) r['Nebenprodukte'] = n.copies;
          for (const [pk, b] of Object.entries(n.byProduct)) {
            const P = res.products[pk] = res.products[pk] || { count: 0, sum: 0, timed: 0 };
            P.count += b.count; P.sum += b.sum; if (b.sum) P.timed += b.count;
          }
          r['Fertig'] = n.count; r['Ø Durchlaufzeit'] = n.sum && n.count ? n.sum / n.count : 0;
          r['Min. Durchlaufzeit'] = isFinite(n.min) ? n.min : 0; r['Max. Durchlaufzeit'] = n.max;
          out += n.count; sum += n.sum; cnt += isFinite(n.min) ? n.count : 0; clr += n.cleared;
        }
        res.objects[n.id] = r;
      }
      res.overall['Durchsatz gesamt'] = out;
      res.overall['Durchsatz je Zeiteinheit'] = out / T;
      res.overall['Ø Durchlaufzeit'] = cnt ? sum / cnt : 0;
      res.overall['Ø Bestand im System'] = this.wipArea / T;
      res.overall['Bestand am Ende'] = this.wip;
      res.overall['Anteil mit Clearing %'] = cnt ? 100 * clr / cnt : 0;
      res.overall['Kosten gesamt'] = cost;
      res.overall['Kosten je Fall'] = out ? cost / out : 0;
      for (const P of Object.values(res.products)) { P['Ø Durchlaufzeit'] = P.timed ? P.sum / P.timed : null; delete P.sum; delete P.timed; }
      let best = null;
      for (const id in res.objects) {
        const r = res.objects[id];
        if (r.type !== 'activity') continue;
        const load = r['Auslastung %'] + r['Blockiert %'];
        if (!best || load > best.load) best = { id, name: r.name, load };
      }
      res.bottleneck = best;
      if (this.series) res.series = this.series;
      return res;
    }
  }

  // Prüft ein Modell auf typische Fehler
  function validate(model) {
    const errs = [], outs = {}, ins = {};
    for (const o of model.objects) { outs[o.id] = 0; ins[o.id] = 0; }
    const errOut = {};
    for (const l of model.links) {
      if (l.error) errOut[l.from] = l.to; else if (!l.copy && l.from in outs) outs[l.from]++;
      if (l.to in ins) ins[l.to]++;
    }
    if (!model.objects.some(o => o.type === 'source')) errs.push('Es gibt keinen Eingang.');
    if (!model.objects.some(o => o.type === 'sink')) errs.push('Es gibt keinen Ausgang.');
    for (const o of model.objects) {
      // Clearing gibt Fälle an den Prozess zurück und braucht keinen eigenen Ausgang
      if (o.type !== 'sink' && !outs[o.id] && !o.clearing) errs.push(`„${o.name}“ hat keine ausgehende Verbindung.`);
      if (o.type === 'activity' && o.worker === 'bot' && +o.errorRate > 0 && !(errOut[o.id] in ins))
        errs.push(`„${o.name}“ hat eine Fehlerquote, aber kein Ziel für Klärfälle (Clearing).`);
      if (o.type !== 'source' && !ins[o.id]) errs.push(`„${o.name}“ hat keine eingehende Verbindung.`);
    }
    return errs;
  }

  const T_TAB = [0, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160,
    2.145, 2.131, 2.120, 2.110, 2.101, 2.093, 2.086, 2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042];

  // Mehrere Versuche mit unterschiedlichen Seeds + 95-%-Konfidenzintervall
  function trials(model, opts, n) {
    const runs = [];
    for (let i = 0; i < n; i++) runs.push(new Simulation(model, { ...opts, seed: (opts.seed || 1) + i * 7919 }).run());
    const tTab = T_TAB;
    const tv = n - 1 < tTab.length ? tTab[n - 1] : 1.96;
    const agg = vals => {
      const m = vals.reduce((s, v) => s + v, 0) / vals.length;
      const sd = vals.length > 1 ? Math.sqrt(vals.reduce((s, v) => s + (v - m) ** 2, 0) / (vals.length - 1)) : 0;
      return { mean: m, lo: m - tv * sd / Math.sqrt(vals.length), hi: m + tv * sd / Math.sqrt(vals.length) };
    };
    const out = { n, runs, objects: {}, overall: {} };
    for (const k of Object.keys(runs[0].overall)) out.overall[k] = agg(runs.map(r => r.overall[k]));
    for (const id of Object.keys(runs[0].objects)) {
      const o = runs[0].objects[id]; out.objects[id] = { name: o.name, type: o.type };
      for (const k of Object.keys(o)) if (typeof o[k] === 'number') out.objects[id][k] = agg(runs.map(r => r.objects[id][k]));
    }
    out.products = {};
    for (const k of new Set(runs.flatMap(r => Object.keys(r.products || {})))) {
      const ts = runs.map(r => (r.products[k] || {})['Ø Durchlaufzeit']).filter(v => v != null);
      out.products[k] = { count: agg(runs.map(r => (r.products[k] || {}).count || 0)), 'Ø Durchlaufzeit': ts.length ? agg(ts) : null };
    }
    return out;
  }

    // Gepaarter Vergleich zweier Varianten (gleiche Zufallszahlen je Versuch)
  function pairedDiff(runsA, runsB, pick) {
    const d = runsA.map((r, i) => pick(runsB[i]) - pick(r)), n = d.length;
    const m = d.reduce((s, v) => s + v, 0) / n;
    const sd = n > 1 ? Math.sqrt(d.reduce((s, v) => s + (v - m) ** 2, 0) / (n - 1)) : 0;
    const tv = n - 1 < T_TAB.length ? T_TAB[n - 1] : 1.96, h = tv * sd / Math.sqrt(n);
    return { mean: m, lo: m - h, hi: m + h, significant: n > 1 && (m - h > 0 || m + h < 0) };
  }

  global.SimEngine = { Simulation, sample, mulberry32, DISTS, describeDist, validate, trials, pairedDiff, timeFactor,
    activityCost, hoursPerUnit, MONTH_HOURS, MODES, tripMinutes, expandTransports,
    Calendar, profileFactor, weeklyVolume, DAY, WEEK, WEEKDAYS };
  if (typeof module !== 'undefined') module.exports = global.SimEngine;
})(typeof window !== 'undefined' ? window : globalThis);
