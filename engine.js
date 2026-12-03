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

  // Bots verkürzen die Bearbeitungszeit um den Effizienzfaktor (in %)
  function timeFactor(o) {
    if (o.worker !== 'bot') return 1;
    const eff = Math.min(100, Math.max(0, +(o.efficiency ?? 80)));
    return 1 - eff / 100;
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
      this.t = 0; this.seq = 0; this.events = new Heap();
      this.itemSeq = 0; this.collecting = this.warmup <= 0;
      this.wip = 0; this.wipArea = 0; this.wipLast = 0; this.statStart = 0;

      this.nodes = {}; this.out = {}; this.inn = {};
      for (const o of model.objects) {
        this.nodes[o.id] = this.makeNode(o);
        this.out[o.id] = []; this.inn[o.id] = [];
      }
      for (const l of model.links) {
        if (!this.nodes[l.from] || !this.nodes[l.to]) continue;
        this.out[l.from].push({ to: l.to, w: Math.max(0, +l.weight || 0) });
        this.inn[l.to].push(l.from);
      }
      for (const n of Object.values(this.nodes)) n.reset(0);
      for (const n of Object.values(this.nodes)) if (n.type === 'source') n.scheduleNext();
      if (this.warmup > 0) this.at(this.warmup, () => this.resetStats());
      // Zeitreihe: Arbeitsvorrat je Warteschlange + Bestand im System
      this.series = null;
      if (opts.record) {
        const qs = Object.values(this.nodes).filter(n => n.type === 'queue');
        this.series = { t: [], wip: [], q: Object.fromEntries(qs.map(n => [n.id, []])) };
        const step = Math.max(this.duration / 300, 1e-6);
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
      const outs = this.out[node.id];
      if (!outs.length) return false;
      const tryTo = to => {
        const target = this.nodes[to];
        if (!target.canAccept()) return false;
        if (this.onMove) this.onMove(node.id, to, item);
        target.accept(item); return true;
      };
      if (node.routing === 'prozent') {
        if (item.pick == null) {
          const total = outs.reduce((s, o) => s + o.w, 0);
          let r = node.rndRoute() * (total || outs.length), idx = 0;
          for (; idx < outs.length - 1; idx++) { r -= total ? outs[idx].w : 1; if (r < 0) break; }
          item.pick = outs[idx].to;
        }
        if (tryTo(item.pick)) { item.pick = null; return true; }
        return false;
      }
      if (node.routing === 'reihum') {
        for (let k = 0; k < outs.length; k++) {
          const i = (node.rr + k) % outs.length;
          if (tryTo(outs[i].to)) { node.rr = (i + 1) % outs.length; return true; }
        }
        return false;
      }
      for (const o of outs) if (tryTo(o.to)) return true; // 'erste': erster freier Nachfolger
      return false;
    }

    notifyUpstream(node) { for (const p of this.inn[node.id]) this.nodes[p].retry(); }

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
          const dt = sample(o.dist, this.rnd);
          sim.at(sim.t + dt, () => this.arrive());
        },
        arrive() {
          const n = Math.max(1, Math.round(+o.batch || 1));
          for (let k = 0; k < n; k++) {
            const item = { id: ++sim.itemSeq, born: sim.t, pick: null };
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
        worker: o.worker === 'bot' ? 'bot' : 'mensch',
        factor: timeFactor(o),
        tick() {
          const dt = sim.t - this.last;
          this.busyArea += this.working * dt; this.blockArea += this.blocked.length * dt; this.last = sim.t;
        },
        reset(t) { this.busyArea = 0; this.blockArea = 0; this.last = t; this.done = 0; this.started = 0; this.procSum = 0; },
        canAccept() { return this.working + this.blocked.length < this.servers; },
        accept(item) {
          this.tick(); this.working++; this.started++;
          const d = sample(o.dist, this.rnd) * this.factor; item.actStart = sim.t;
          sim.at(sim.t + d, () => this.finish(item));
        },
        finish(item) {
          this.tick(); this.working--; this.done++; this.procSum += sim.t - item.actStart;
          if (sim.route(this, item)) sim.notifyUpstream(this);
          else { this.blocked.push(item); }
        },
        retry() {
          let moved = false;
          while (this.blocked.length && sim.route(this, this.blocked[0])) { this.tick(); this.blocked.shift(); moved = true; }
          if (moved) sim.notifyUpstream(this);
        },
      });

      if (o.type === 'sink') return Object.assign(base, {
        reset() { this.count = 0; this.sum = 0; this.min = Infinity; this.max = 0; },
        canAccept() { return true; },
        accept(item) {
          sim.tickWip(); sim.wip--;
          if (!sim.collecting || item.born < sim.statStart) { if (sim.collecting) this.count++; return; }
          const st = sim.t - item.born;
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
      const res = { time: this.t, period: T, objects: {}, overall: {} };
      let out = 0, sum = 0, cnt = 0;
      for (const n of Object.values(this.nodes)) {
        const r = { name: n.name, type: n.type };
        if (n.type === 'source') { r['Erzeugt'] = n.created; r['Abgewiesen'] = n.lost; }
        if (n.type === 'queue') {
          r['Ø Länge'] = n.area / T; r['Max. Länge'] = n.maxLen; r['Aktuell'] = n.items.length;
          r['Ø Wartezeit'] = n.left ? n.waitSum / n.left : 0; r['Max. Wartezeit'] = n.waitMax;
        }
        if (n.type === 'activity') {
          r['Auslastung %'] = 100 * n.busyArea / (T * n.servers);
          r['Blockiert %'] = 100 * n.blockArea / (T * n.servers);
          r['Leerlauf %'] = Math.max(0, 100 - r['Auslastung %'] - r['Blockiert %']);
          r['Bearbeitet'] = n.done; r['Ø Bearbeitungszeit'] = n.done ? n.procSum / n.done : 0;
        }
        if (n.type === 'sink') {
          r['Fertig'] = n.count; r['Ø Durchlaufzeit'] = n.sum && n.count ? n.sum / n.count : 0;
          r['Min. Durchlaufzeit'] = isFinite(n.min) ? n.min : 0; r['Max. Durchlaufzeit'] = n.max;
          out += n.count; sum += n.sum; cnt += isFinite(n.min) ? n.count : 0;
        }
        res.objects[n.id] = r;
      }
      res.overall['Durchsatz gesamt'] = out;
      res.overall['Durchsatz je Zeiteinheit'] = out / T;
      res.overall['Ø Durchlaufzeit'] = cnt ? sum / cnt : 0;
      res.overall['Ø Bestand im System'] = this.wipArea / T;
      res.overall['Bestand am Ende'] = this.wip;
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
    for (const l of model.links) { if (l.from in outs) outs[l.from]++; if (l.to in ins) ins[l.to]++; }
    if (!model.objects.some(o => o.type === 'source')) errs.push('Es gibt keinen Eingang.');
    if (!model.objects.some(o => o.type === 'sink')) errs.push('Es gibt keinen Ausgang.');
    for (const o of model.objects) {
      if (o.type !== 'sink' && !outs[o.id]) errs.push(`„${o.name}“ hat keine ausgehende Verbindung.`);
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

  global.SimEngine = { Simulation, sample, mulberry32, DISTS, describeDist, validate, trials, pairedDiff, timeFactor };
  if (typeof module !== 'undefined') module.exports = global.SimEngine;
})(typeof window !== 'undefined' ? window : globalThis);
