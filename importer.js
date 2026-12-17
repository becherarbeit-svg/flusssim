// Flowtomation – Import von BPMN 2.0, UML-Aktivitätsdiagrammen (XMI) und PlantUML-Aktivitätsdiagrammen.
// Ergebnis: ein allgemeiner Prozessgraph und daraus ein änderbarer Modell-Entwurf für Flowtomation.
(function (global) {
  'use strict';

  // ---------- Mini-XML-Parser (ohne Abhängigkeiten, läuft im Browser und in Node) ----------
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const decode = t => t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
    e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m);
  const local = q => (q.includes(':') ? q.slice(q.lastIndexOf(':') + 1) : q);

  function parseXml(s) {
    const root = { qname: '#root', name: '#root', attrs: {}, children: [], text: '' };
    const stack = [root];
    let i = 0;
    const top = () => stack[stack.length - 1];
    while (i < s.length) {
      const lt = s.indexOf('<', i);
      if (lt < 0) { top().text += decode(s.slice(i)); break; }
      if (lt > i) top().text += decode(s.slice(i, lt));
      if (s.startsWith('<!--', lt)) { const e = s.indexOf('-->', lt + 4); i = e < 0 ? s.length : e + 3; continue; }
      if (s.startsWith('<![CDATA[', lt)) { const e = s.indexOf(']]>', lt); top().text += s.slice(lt + 9, e < 0 ? s.length : e); i = e < 0 ? s.length : e + 3; continue; }
      if (s[lt + 1] === '?' || s[lt + 1] === '!') { const e = s.indexOf('>', lt); i = e < 0 ? s.length : e + 1; continue; }
      if (s[lt + 1] === '/') {
        const e = s.indexOf('>', lt), nm = s.slice(lt + 2, e < 0 ? s.length : e).trim();
        for (let k = stack.length - 1; k > 0; k--) if (stack[k].qname === nm) { stack.length = k; break; }
        i = e < 0 ? s.length : e + 1; continue;
      }
      let j = lt + 1, q = null;
      for (; j < s.length; j++) {
        const c = s[j];
        if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === '>') break;
      }
      let body = s.slice(lt + 1, j);
      const selfClose = /\/\s*$/.test(body);
      if (selfClose) body = body.replace(/\/\s*$/, '');
      const m = body.match(/^\s*([^\s/>]+)/);
      if (!m) { i = j + 1; continue; }
      const el = { qname: m[1], name: local(m[1]), attrs: {}, children: [], text: '' };
      const re = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      const rest = body.slice(m[0].length);
      let a;
      while ((a = re.exec(rest))) {
        const v = decode(a[2] ?? a[3]);
        el.attrs[a[1]] = v;
        const ln = local(a[1]);
        if (!(ln in el.attrs)) el.attrs[ln] = v;
      }
      top().children.push(el);
      if (!selfClose) stack.push(el);
      i = j + 1;
    }
    return root;
  }
  function all(el, pred, out = []) {
    for (const c of el.children) { if (pred(c)) out.push(c); all(c, pred, out); }
    return out;
  }
  const byName = (el, name) => all(el, c => c.name === name);
  const child = (el, name) => el.children.find(c => c.name === name);
  const textOf = el => (el ? (el.text + el.children.map(textOf).join(' ')).replace(/\s+/g, ' ').trim() : '');

  // ISO-8601-Dauer (PT2H30M, P3D) → Minuten
  function isoMinutes(s) {
    const m = /^P(?:(\d+(?:[.,]\d+)?)W)?(?:(\d+(?:[.,]\d+)?)D)?(?:T(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)S)?)?$/i.exec(String(s || '').trim());
    if (!m) return null;
    const n = x => (x ? parseFloat(x.replace(',', '.')) : 0);
    const v = n(m[1]) * 10080 + n(m[2]) * 1440 + n(m[3]) * 60 + n(m[4]) + n(m[5]) / 60;
    return v > 0 ? v : null;
  }
  // "80 %" oder "(30%)" in Beschriftungen → Anteil
  function pctOf(label) {
    const m = /(\d+(?:[.,]\d+)?)\s*%/.exec(label || '');
    return m ? parseFloat(m[1].replace(',', '.')) : 0;
  }

  // ---------- Allgemeiner Prozessgraph ----------
  // Knoten: { id, kind: start|end|task|wait|xor|or|and|pass, name, type (Originaltyp), lane, worker?, waitMin?, x?, y?, doc? }
  // Kanten: { from, to, label, w? }
  class Graph {
    constructor(format) { this.format = format; this.nodes = new Map(); this.edges = []; this.warnings = []; this.name = ''; this.lanes = []; }
    add(n) { this.nodes.set(n.id, n); return n; }
    link(from, to, label = '', w = 0) { if (this.nodes.has(from) && this.nodes.has(to)) this.edges.push({ from, to, label: String(label || '').trim(), w: +w || pctOf(label) }); }
    outs(id) { return this.edges.filter(e => e.from === id); }
    ins(id) { return this.edges.filter(e => e.to === id); }
    warn(s) { if (!this.warnings.includes(s)) this.warnings.push(s); }
  }

  // ---------- BPMN 2.0 ----------
  const BPMN_KIND = {
    startEvent: 'start', endEvent: 'end',
    task: 'task', userTask: 'task', manualTask: 'task', callActivity: 'task', subProcess: 'task', transaction: 'task', adHocSubProcess: 'task',
    serviceTask: 'task', scriptTask: 'task', businessRuleTask: 'task', sendTask: 'task',
    receiveTask: 'wait', intermediateCatchEvent: 'wait', intermediateThrowEvent: 'pass', boundaryEvent: 'boundary',
    exclusiveGateway: 'xor', eventBasedGateway: 'xor', complexGateway: 'xor', inclusiveGateway: 'or', parallelGateway: 'and',
  };
  const AUTO_TYPES = new Set(['serviceTask', 'scriptTask', 'businessRuleTask', 'sendTask']);

  function parseBpmn(xml) {
    const root = typeof xml === 'string' ? parseXml(xml) : xml;
    const defs = byName(root, 'definitions')[0];
    if (!defs) throw new Error('Keine BPMN-Datei: Element „definitions“ fehlt.');
    const g = new Graph('BPMN 2.0');
    const procs = byName(defs, 'process');
    if (!procs.length) throw new Error('Die BPMN-Datei enthält keinen Prozess.');
    const count = p => p.children.filter(c => BPMN_KIND[c.name]).length;
    const proc = procs.reduce((a, b) => (count(b) > count(a) ? b : a));
    const others = procs.filter(p => p !== proc && count(p) > 0);
    if (others.length) g.warn(`Nur der größte Pool „${proc.attrs.name || proc.attrs.id}“ wurde übernommen; ${others.length} weitere${others.length > 1 ? '' : 'r'} Pool(s) mit Abläufen ignoriert.`);
    const participant = byName(defs, 'participant').find(p => p.attrs.processRef === proc.attrs.id);
    g.name = proc.attrs.name || (participant && participant.attrs.name) || defs.attrs.name || '';

    // Lanes (innerste Lane gewinnt)
    const laneOf = {};
    const walkLanes = (el, depth) => {
      for (const lane of el.children.filter(c => c.name === 'lane')) {
        const nm = (lane.attrs.name || '').trim();
        if (nm && !g.lanes.includes(nm)) g.lanes.push(nm);
        for (const ref of lane.children.filter(c => c.name === 'flowNodeRef')) laneOf[ref.text.trim()] = nm;
        for (const ls of lane.children.filter(c => c.name === 'childLaneSet')) walkLanes(ls, depth + 1);
      }
    };
    for (const ls of proc.children.filter(c => c.name === 'laneSet')) walkLanes(ls, 0);

    // Layout-Informationen (BPMN DI)
    const di = {};
    for (const sh of byName(defs, 'BPMNShape')) {
      const b = child(sh, 'Bounds');
      if (b) di[sh.attrs.bpmnElement] = { x: +b.attrs.x || 0, y: +b.attrs.y || 0 };
    }

    // Knoten
    const flowEls = proc.children.filter(c => BPMN_KIND[c.name]);
    for (const el of flowEls) {
      const id = el.attrs.id;
      if (!id) continue;
      let kind = BPMN_KIND[el.name];
      const n = { id, kind, type: el.name, name: (el.attrs.name || '').replace(/\s+/g, ' ').trim(), lane: laneOf[id] || '', ...(di[id] || {}) };
      const doc = child(el, 'documentation');
      if (doc && textOf(doc)) n.doc = textOf(doc);
      if (kind === 'task') {
        n.worker = AUTO_TYPES.has(el.name) ? 'bot' : 'mensch';
        if (el.name === 'subProcess' && el.children.some(c => BPMN_KIND[c.name])) g.warn(`Teilprozess „${n.name || id}“ wurde als ein Arbeitsschritt übernommen (Inhalt nicht aufgelöst).`);
      }
      if (kind === 'wait' || kind === 'boundary') {
        const timer = child(el, 'timerEventDefinition');
        const dur = timer && (child(timer, 'timeDuration') || child(timer, 'timeDate') || child(timer, 'timeCycle'));
        const min = dur ? isoMinutes(textOf(dur)) : null;
        if (el.name === 'intermediateCatchEvent' && child(el, 'linkEventDefinition')) kind = n.kind = 'pass';
        else if (kind === 'wait') {
          n.waitMin = min || (timer ? 1440 : 1440);
          n.waitFixed = !!min;
          if (timer && !min) g.warn(`Zeitereignis „${n.name || id}“ ohne lesbare Dauer – 1 Tag angenommen.`);
        }
        if (kind === 'boundary') { n.host = el.attrs.attachedToRef; n.timer = !!timer; }
      }
      g.add(n);
    }
    // Sequenzflüsse
    const defaults = new Set(flowEls.map(el => el.attrs.default).filter(Boolean));
    for (const f of proc.children.filter(c => c.name === 'sequenceFlow')) {
      let label = (f.attrs.name || '').trim();
      if (!label) {
        const ce = child(f, 'conditionExpression');
        const t = ce ? textOf(ce).replace(/^\$\{|\}$/g, '') : '';
        if (t) label = t.length > 30 ? t.slice(0, 29) + '…' : t;
        else if (defaults.has(f.attrs.id)) label = 'sonst';
      }
      g.link(f.attrs.sourceRef, f.attrs.targetRef, label);
    }
    // Textanmerkungen → Notiz am verbundenen Element
    const notes = {};
    for (const t of proc.children.filter(c => c.name === 'textAnnotation')) notes[t.attrs.id] = textOf(child(t, 'text'));
    for (const a of byName(defs, 'association')) {
      const [s, t] = [a.attrs.sourceRef, a.attrs.targetRef];
      const note = notes[t] || notes[s], target = notes[t] ? s : t;
      if (note && g.nodes.has(target)) { const n = g.nodes.get(target); n.doc = n.doc ? n.doc + '\n' + note : note; }
    }
    return g;
  }

  // ---------- UML-Aktivitätsdiagramm als XMI ----------
  function xmiKind(t) {
    t = local(t || '');
    if (t === 'InitialNode') return 'start';
    if (t === 'ActivityFinalNode' || t === 'FlowFinalNode') return 'end';
    if (t === 'DecisionNode' || t === 'MergeNode') return 'xor';
    if (t === 'ForkNode' || t === 'JoinNode') return 'and';
    if (t === 'AcceptEventAction' || t === 'AcceptCallAction') return 'wait';
    if (/Action$/.test(t)) return 'task';
    if (/(ObjectNode|CentralBufferNode|DataStoreNode|ActivityParameterNode|Pin)$/.test(t)) return 'pass';
    return null;
  }
  function parseXmi(xml) {
    const root = typeof xml === 'string' ? parseXml(xml) : xml;
    const typed = all(root, c => !!(c.attrs.type));
    const acts = typed.filter(c => local(c.attrs.type) === 'Activity');
    const g = new Graph('UML-Aktivitätsdiagramm (XMI)');
    const nodesIn = el => all(el, c => !!xmiKind(c.attrs.type) && !!(c.attrs.id));
    const act = acts.length ? acts.reduce((a, b) => (nodesIn(b).length > nodesIn(a).length ? b : a)) : root;
    const els = nodesIn(act);
    if (!els.length) throw new Error('Kein UML-Aktivitätsdiagramm gefunden (keine Aktionen oder Knoten).');
    g.name = (act.attrs && act.attrs.name) || '';
    if (acts.length > 1) g.warn(`Die Datei enthält ${acts.length} Aktivitäten; übernommen wurde „${g.name || 'die größte'}“.`);
    // Partitionen (Swimlanes)
    const laneOf = {};
    for (const p of all(act, c => local(c.attrs.type || '') === 'ActivityPartition' || c.name === 'group' && /Partition/.test(c.attrs.type || ''))) {
      const nm = (p.attrs.name || '').trim();
      if (nm && !g.lanes.includes(nm)) g.lanes.push(nm);
      const refs = (p.attrs.node || '').split(/\s+/).filter(Boolean)
        .concat(p.children.filter(c => c.name === 'node' || c.name === 'containedNode').map(c => c.attrs.idref || c.attrs['xmi:idref']).filter(Boolean));
      for (const r of refs) laneOf[r] = nm;
    }
    const laneById = {};
    for (const p of all(act, c => local(c.attrs.type || '') === 'ActivityPartition')) laneById[p.attrs.id] = (p.attrs.name || '').trim();
    for (const el of els) {
      const kind = xmiKind(el.attrs.type), id = el.attrs.id;
      const part = (el.attrs.inPartition || '').split(/\s+/)[0];
      const n = { id, kind, type: local(el.attrs.type), name: (el.attrs.name || '').replace(/\s+/g, ' ').trim(), lane: laneOf[id] || laneById[part] || '' };
      if (kind === 'task') n.worker = 'mensch';
      if (kind === 'wait') { n.waitMin = 1440; }
      const body = el.children.find(c => c.name === 'body');
      if (!n.name && body) n.name = textOf(body);
      g.add(n);
    }
    for (const e of all(act, c => /^(ControlFlow|ObjectFlow)$/.test(local(c.attrs.type || '')))) {
      const guard = e.children.find(c => c.name === 'guard');
      let label = (e.attrs.name || '').trim();
      if (!label && guard) label = (guard.attrs.value || guard.attrs.body || textOf(guard) || '').trim();
      if (label === 'true' || label === 'else') label = label === 'else' ? 'sonst' : '';
      g.link(e.attrs.source, e.attrs.target, label);
    }
    return g;
  }

  // ---------- PlantUML-Aktivitätsdiagramm (neue Syntax) ----------
  function parsePlantUml(text) {
    const g = new Graph('PlantUML-Aktivitätsdiagramm');
    let seq = 0;
    const id = () => 'p' + (++seq);
    let lane = '';
    // Zeilen vorbereiten: Kommentare, mehrzeilige Aktionen und Notizen
    const raw = text.replace(/\r/g, '').split('\n');
    const lines = [];
    let inNote = false, inComment = false;
    for (let i = 0; i < raw.length; i++) {
      let l = raw[i].trim();
      if (inComment) { if (l.includes("'/")) inComment = false; continue; }
      if (l.startsWith("/'")) { if (!l.includes("'/")) inComment = true; continue; }
      if (!l || l.startsWith("'")) continue;
      if (inNote) { if (/^end ?note/i.test(l)) inNote = false; continue; }
      if (/^(floating\s+)?note\b/i.test(l)) { if (!l.includes(':')) inNote = true; continue; }
      if (l.startsWith(':')) {          // Aktion, ggf. mehrzeilig bis ; | < > / ] }
        let s = l;
        while (!/[;|<>\/\]}]\s*(<<[^>]*>>)?\s*$/.test(s) && i + 1 < raw.length) s += ' ' + raw[++i].trim();
        lines.push(s); continue;
      }
      lines.push(l);
    }
    if (!lines.some(l => /^@startuml|^start$|^:/i.test(l))) throw new Error('Kein PlantUML-Aktivitätsdiagramm erkannt.');
    if (lines.some(l => /^\(\*\)/.test(l))) throw new Error('Die alte PlantUML-Syntax „(*) -->“ wird nicht unterstützt. Bitte die neue Aktivitäts-Syntax (start, :Aktion;, if … endif) verwenden.');

    let tails = [];      // offene Enden: { id, label }
    let pendingLabel = '';
    const node = n => {
      n.id = id(); n.lane = lane; g.add(n);
      for (const t of tails) g.link(t.id, n.id, t.label || pendingLabel);
      pendingLabel = '';
      tails = [{ id: n.id, label: '' }];
      return n;
    };
    const stack = [];   // Blöcke: if, switch, fork, repeat, while
    const lbl = s => (s || '').replace(/^\(|\)$/g, '').trim();
    for (const l of lines) {
      let m;
      if (/^@(start|end)uml/i.test(l) || /^(title|skinparam|header|footer|legend|caption|scale|left to right|top to bottom)\b/i.test(l) || /^end ?legend/i.test(l)) {
        if ((m = /^title\s+(.*)$/i.exec(l)) && !g.name) g.name = m[1].trim();
        continue;
      }
      if ((m = /^\|(?:#[^|]*\|)?([^|]+)\|/.exec(l))) { lane = m[1].trim(); if (!g.lanes.includes(lane)) g.lanes.push(lane); continue; }
      if (/^start$/i.test(l)) { tails = []; node({ kind: 'start', name: 'Start', type: 'start' }); continue; }
      if (/^(stop|end|kill|detach)$/i.test(l)) { if (tails.length) node({ kind: 'end', name: /^stop|end$/i.test(l) ? 'Ende' : 'Abbruch', type: l }); tails = []; continue; }
      if ((m = /^->\s*(.*?);?$/.exec(l))) { pendingLabel = m[1].trim(); for (const t of tails) if (!t.label) t.label = pendingLabel; pendingLabel = ''; continue; }
      if (l.startsWith(':')) {
        const body = l.replace(/^:/, '').replace(/\s*<<[^>]*>>\s*$/, '').replace(/[;|<>\/\]}]\s*$/, '').replace(/\\n/g, ' ').replace(/\s+/g, ' ').trim();
        const stereo = (/<<\s*([^>]*)>>/.exec(l) || [])[1] || '';
        const n = { kind: 'task', name: body, type: 'action', worker: /system|auto|bot|service/i.test(stereo) ? 'bot' : 'mensch' };
        // „:Text<“ = Empfangen (Warten auf etwas von außen), Stereotyp <<warten>>/<<timer>> ebenso
        if (/^(wait|warten|timer|extern)/i.test(stereo) || l.replace(/\s*<<[^>]*>>\s*$/, '').trim().endsWith('<')) { n.kind = 'wait'; n.waitMin = 1440; }
        node(n); continue;
      }
      if ((m = /^if\s*\((.*?)\)\s*(?:is\s*(\(.*?\))\s*)?then\s*(\(.*\))?\s*$/i.exec(l)) || (m = /^if\s*\((.*)\)\s*$/i.exec(l))) {
        if (m[3]) m[2] = m[3];
        const x = node({ kind: 'xor', name: m[1].trim(), type: 'if' });
        stack.push({ t: 'if', x: x.id, ends: [], hadElse: false });
        tails = [{ id: x.id, label: lbl(m[2]) }]; continue;
      }
      if ((m = /^else\s*if\s*\((.*?)\)\s*(?:then\s*(\(.*\))?)?\s*$/i.exec(l))) {
        const b = stack[stack.length - 1]; if (!b || b.t !== 'if') continue;
        b.ends.push(...tails);
        tails = [{ id: b.x, label: lbl(m[2]) || m[1].trim() }]; continue;
      }
      if ((m = /^else\b\s*(\(.*\))?/i.exec(l))) {
        const b = stack[stack.length - 1]; if (!b || b.t !== 'if') continue;
        b.ends.push(...tails); b.hadElse = true;
        tails = [{ id: b.x, label: lbl(m[1]) || 'sonst' }]; continue;
      }
      if (/^end ?if$/i.test(l)) {
        const b = stack.pop(); if (!b || b.t !== 'if') continue;
        b.ends.push(...tails);
        if (!b.hadElse) b.ends.push({ id: b.x, label: 'sonst' });
        tails = b.ends; continue;
      }
      if ((m = /^switch\s*\((.*)\)/i.exec(l))) {
        const x = node({ kind: 'xor', name: m[1].trim(), type: 'switch' });
        stack.push({ t: 'switch', x: x.id, ends: [], started: false }); tails = []; continue;
      }
      if ((m = /^case\s*\((.*)\)/i.exec(l))) {
        const b = stack[stack.length - 1]; if (!b || b.t !== 'switch') continue;
        if (b.started) b.ends.push(...tails);
        b.started = true; tails = [{ id: b.x, label: m[1].trim() }]; continue;
      }
      if (/^end ?switch$/i.test(l)) { const b = stack.pop(); if (!b) continue; b.ends.push(...tails); tails = b.ends; continue; }
      if (/^(fork|split)$/i.test(l)) {
        const x = node({ kind: 'and', name: '', type: l.toLowerCase() });
        stack.push({ t: 'fork', x: x.id, ends: [] }); tails = [{ id: x.id, label: '' }]; continue;
      }
      if (/^(fork|split) again$/i.test(l)) { const b = stack[stack.length - 1]; if (!b || b.t !== 'fork') continue; b.ends.push(...tails); tails = [{ id: b.x, label: '' }]; continue; }
      if (/^end ?(fork|split|merge)\b/i.test(l)) {
        const b = stack.pop(); if (!b || b.t !== 'fork') continue;
        b.ends.push(...tails); tails = b.ends;
        node({ kind: 'and', name: '', type: 'join' }); continue;
      }
      if (/^repeat\b/i.test(l) && !/^repeat\s+while/i.test(l)) {
        const x = node({ kind: 'xor', name: '', type: 'repeat' });
        stack.push({ t: 'repeat', x: x.id });
        const am = /^repeat\s*:(.*?);?$/.exec(l); if (am) node({ kind: 'task', name: am[1].trim(), type: 'action', worker: 'mensch' });
        continue;
      }
      if ((m = /^repeat\s*while\s*\((.*?)\)\s*(?:is\s*\((.*?)\))?\s*(?:not\s*\((.*?)\))?/i.exec(l))) {
        const b = stack.pop(); if (!b || b.t !== 'repeat') continue;
        const x = node({ kind: 'xor', name: m[1].trim(), type: 'repeat while' });
        g.link(x.id, b.x, m[2] || 'wiederholen');
        tails = [{ id: x.id, label: m[3] || 'fertig' }]; continue;
      }
      if ((m = /^while\s*\((.*?)\)\s*(?:is\s*\((.*?)\))?/i.exec(l))) {
        const x = node({ kind: 'xor', name: m[1].trim(), type: 'while' });
        stack.push({ t: 'while', x: x.id });
        tails = [{ id: x.id, label: m[2] || 'ja' }]; continue;
      }
      if ((m = /^end ?while\s*(?:\((.*?)\))?/i.exec(l))) {
        const b = stack.pop(); if (!b || b.t !== 'while') continue;
        for (const t of tails) g.link(t.id, b.x, t.label);
        tails = [{ id: b.x, label: m[1] || 'nein' }]; continue;
      }
      if (/^(break|backward)/i.test(l)) { g.warn(`PlantUML-Anweisung „${l}“ wurde übersprungen.`); continue; }
    }
    if (stack.length) g.warn('Nicht alle Blöcke (if/fork/repeat/while) waren geschlossen.');
    return g;
  }

  // Format erkennen und einlesen
  function parseAny(text, fileName = '') {
    const t = String(text || '').replace(/^﻿/, '');
    if (/^\s*</.test(t)) {
      const root = parseXml(t);
      if (byName(root, 'definitions').length && all(root, c => c.name === 'process').length) return parseBpmn(root);
      if (all(root, c => !!c.attrs.type && /Activity|Action|InitialNode|ControlFlow/.test(c.attrs.type)).length) return parseXmi(root);
      if (byName(root, 'definitions').length) return parseBpmn(root);
      throw new Error('Unbekanntes XML-Format. Unterstützt: BPMN 2.0 und UML-Aktivitätsdiagramme (XMI).');
    }
    if (/@startuml|^\s*start\s*$|^\s*:[^;]+;/im.test(t)) return parsePlantUml(t);
    throw new Error(`Das Format von „${fileName || 'Text'}“ wurde nicht erkannt. Unterstützt: BPMN 2.0 (.bpmn, .xml), UML-Aktivitätsdiagramme (XMI) und PlantUML.`);
  }

  // ---------- Umbau des Graphen ----------
  const REAL = new Set(['start', 'end', 'task', 'wait']);
  const GATE = new Set(['xor', 'or', 'and', 'pass']);

  function cloneGraph(g) {
    const c = new Graph(g.format);
    c.name = g.name; c.lanes = [...g.lanes]; c.warnings = [...g.warnings];
    for (const n of g.nodes.values()) c.add({ ...n });
    c.edges = g.edges.map(e => ({ ...e }));
    return c;
  }

  // Randereignisse: alternative Route vom Hostschritt (Anteil 10 %, Zeitgrenze 20 %)
  function resolveBoundaries(g) {
    for (const n of [...g.nodes.values()].filter(n => n.kind === 'boundary')) {
      n.kind = 'pass';
      if (g.nodes.has(n.host) && g.outs(n.id).length) {
        g.edges.push({ from: n.host, to: n.id, label: n.name || (n.timer ? 'Frist überschritten' : 'Ausnahme'), w: n.timer ? 20 : 10, boundary: true });
        g.warn(`Randereignis „${n.name || n.id}“ als Ausweichroute mit ${n.timer ? 20 : 10} % übernommen – Anteil bitte prüfen.`);
      }
    }
  }

  // Mehrere ausgehende Flüsse ohne Bedingung = implizite Parallelität (BPMN/UML)
  function implicitForks(g) {
    for (const n of [...g.nodes.values()]) {
      if (!REAL.has(n.kind)) continue;
      const os = g.outs(n.id).filter(e => !e.boundary);
      if (os.length > 1 && os.every(e => !e.label)) {
        const f = g.add({ id: n.id + '__fork', kind: 'and', name: '', type: 'implicit' });
        for (const e of os) e.from = f.id;
        g.edges.push({ from: n.id, to: f.id, label: '', w: 0 });
      }
    }
  }

  // Parallele Zweige: Flowtomation kennt keine Parallelität je Fall → Zweige nacheinander
  function sequentializeParallel(g) {
    let changed = true, guard = 0;
    while (changed && guard++ < 50) {
      changed = false;
      for (const s of [...g.nodes.values()]) {
        if (s.kind !== 'and' || s.done) continue;
        const os = g.outs(s.id);
        if (os.length < 2) { s.kind = 'pass'; continue; }
        // jeden Zweig bis zur Zusammenführung verfolgen
        const branches = [];
        let join = null, ok = true;
        for (const e of os) {
          const path = [];
          let cur = e.to, steps = 0;
          while (steps++ < 200) {
            const n = g.nodes.get(cur);
            if (!n) { ok = false; break; }
            if (n.kind === 'and' && g.ins(cur).length > 1) { if (join && join !== cur) ok = false; join = cur; break; }
            if (!REAL.has(n.kind) && n.kind !== 'pass' || n.kind === 'end' || n.kind === 'start') { ok = false; break; }
            const o = g.outs(cur);
            if (o.length !== 1) { ok = false; break; }
            path.push(cur); cur = o[0].to;
          }
          if (!ok) break;
          branches.push(path);
        }
        s.done = true;
        if (!ok || !join) {
          s.kind = 'xor';
          g.warn(`Parallele Verzweigung${s.name ? ` „${s.name}“` : ''} ließ sich nicht auflösen – als Verzweigung mit gleichen Anteilen übernommen.`);
          changed = true; continue;
        }
        // Kanten neu ordnen: Split → Zweig 1 → Zweig 2 → … → Join
        const full = branches.filter(p => p.length);
        g.edges = g.edges.filter(e => !(e.from === s.id) && !(e.to === join && (full.some(p => p[p.length - 1] === e.from) || e.from === s.id)));
        let prev = s.id;
        for (const p of full) { g.edges.push({ from: prev, to: p[0], label: '', w: 0 }); prev = p[p.length - 1]; }
        g.edges.push({ from: prev, to: join, label: '', w: 0 });
        s.kind = 'pass'; g.nodes.get(join).kind = 'pass';
        if (full.length > 1) g.warn(`Parallele Zweige (${full.map(p => `„${g.nodes.get(p[0]).name || '…'}“`).join(', ')}) werden nacheinander bearbeitet – Flowtomation bildet keine Gleichzeitigkeit je Fall ab.`);
        changed = true;
      }
    }
  }

  // Anfang und Ende sicherstellen
  function ensureEnds(g) {
    const realNodes = [...g.nodes.values()].filter(n => REAL.has(n.kind));
    if (!realNodes.some(n => n.kind === 'start')) {
      const firsts = realNodes.filter(n => !g.ins(n.id).length);
      const s = g.add({ id: '__start', kind: 'start', name: 'Eingang', type: 'ergänzt' });
      for (const f of (firsts.length ? firsts : realNodes.slice(0, 1))) g.link(s.id, f.id);
      g.warn('Kein Startereignis gefunden – ein Eingang wurde ergänzt.');
    }
    const dead = [...g.nodes.values()].filter(n => n.kind !== 'end' && !g.outs(n.id).length && (REAL.has(n.kind) || GATE.has(n.kind)));
    if (dead.length) {
      let end = [...g.nodes.values()].find(n => n.kind === 'end');
      if (!end) { end = g.add({ id: '__end', kind: 'end', name: 'Ende', type: 'ergänzt' }); g.warn('Kein Endereignis gefunden – ein Ausgang wurde ergänzt.'); }
      for (const d of dead) if (d.id !== end.id) { g.link(d.id, end.id); if (d.kind !== 'start') g.warn(`„${d.name || d.id}“ hatte keinen Nachfolger und wurde mit „${end.name || 'Ende'}“ verbunden.`); }
    }
  }

  // Anteile auf mehrere Ziele verteilen (explizite % zuerst, Rest gleich)
  function shares(os) {
    const exp = os.filter(e => e.w > 0), rest = os.filter(e => !(e.w > 0));
    const sumExp = exp.reduce((a, e) => a + e.w, 0);
    if (!rest.length) return os.map(e => ({ e, s: sumExp ? e.w / sumExp : 1 / os.length }));
    const left = Math.max(0, 100 - sumExp) / 100;
    return os.map(e => ({ e, s: e.w > 0 ? e.w / Math.max(100, sumExp) : left / rest.length }));
  }
  // Ziele eines echten Knotens über Gateways hinweg
  function targetsOf(g, from) {
    const res = new Map();
    let explicit = g.outs(from).some(e => e.w > 0);
    const visit = (nid, share, label, seen) => {
      const n = g.nodes.get(nid);
      if (!n || share <= 0) return;
      if (REAL.has(n.kind)) {
        const e = res.get(nid) || { w: 0, label: '' };
        e.w += share; if (label && !e.label) e.label = label;
        res.set(nid, e); return;
      }
      if (seen.has(nid)) return;
      const s2 = new Set(seen); s2.add(nid);
      if (g.outs(nid).some(e => e.w > 0)) explicit = true;
      for (const { e, s } of shares(g.outs(nid))) visit(e.to, share * s, e.label || label, s2);
    };
    for (const { e, s } of shares(g.outs(from))) visit(e.to, s, e.label, new Set([from]));
    res.explicit = explicit;
    return res;
  }
  // ganzzahlige Prozente mit Summe 100
  function roundPct(ws) {
    const tot = ws.reduce((a, b) => a + b, 0) || 1;
    const raw = ws.map(w => (w / tot) * 100), fl = raw.map(Math.floor);
    let left = 100 - fl.reduce((a, b) => a + b, 0);
    raw.map((r, i) => ({ i, f: r - fl[i] })).sort((a, b) => b.f - a.f).forEach(({ i }) => { if (left > 0) { fl[i]++; left--; } });
    return fl;
  }

  const LANE_COLORS = ['#2563eb', '#0d9488', '#9333ea', '#ea580c', '#0891b2', '#db2777', '#65a30d', '#ca8a04', '#64748b', '#dc2626'];
  const BOT_HINT = /\b(system|bot|ki|ai|automat\w*|rpa|it[- ]?system|schnittstelle|software|server|maschine|dms|sap|e-?akte|portal)\b/i;

  // Graph → Flowtomation-Modell
  // opts: { base: 'behoerde'|'allgemein'|'fertigung', queues: true, mapping: { id: 'mensch'|'bot'|'extern' }, settings, names, costs }
  function toModel(src, opts = {}) {
    const g = cloneGraph(src);
    resolveBoundaries(g);
    implicitForks(g);
    sequentializeParallel(g);
    for (const n of g.nodes.values()) if (n.kind === 'or') { n.kind = 'xor'; g.warn(`Inklusive Verzweigung${n.name ? ` „${n.name}“` : ''} als exklusive Verzweigung übernommen (jeder Fall nimmt genau einen Weg).`); }
    ensureEnds(g);
    const base = opts.base || 'behoerde', mapping = opts.mapping || {}, queues = opts.queues !== false;
    const names = opts.names || { queue: base === 'behoerde' ? 'Korb' : base === 'fertigung' ? 'Puffer' : 'Warteschlange' };
    const laneColor = {};
    g.lanes.forEach((l, i) => { laneColor[l] = LANE_COLORS[i % LANE_COLORS.length]; });

    const objects = [], links = [], objOf = {}, entryOf = {}, mapped = [];
    let k = 0;
    const oid = () => 'i' + (++k);
    const label = n => n.name || ({ start: 'Eingang', end: 'Ende', task: 'Arbeitsschritt', wait: 'Warten' })[n.kind];
    for (const n of g.nodes.values()) {
      if (!REAL.has(n.kind)) continue;
      const o = { id: oid(), name: label(n), x: 0, y: 0, routing: 'erste', src: n.id };
      if (n.doc) o.desc = n.doc;
      if (n.kind === 'start') Object.assign(o, { type: 'source', dist: { type: 'exp', a: opts.interarrival || 30 } });
      if (n.kind === 'end') Object.assign(o, { type: 'sink' });
      if (n.kind === 'task' || n.kind === 'wait') {
        let worker = n.kind === 'wait' ? 'extern' : n.worker || 'mensch', why = n.kind === 'wait' ? 'Wartezeit' : n.worker === 'bot' ? 'automatisierter Typ' : '';
        if (worker === 'mensch' && (BOT_HINT.test(n.name) || BOT_HINT.test(n.lane))) { worker = 'bot'; why = 'Name/Lane deutet auf ein System'; }
        if (mapping[n.id]) { worker = mapping[n.id]; why = 'von Hand'; }
        Object.assign(o, { type: 'activity', worker, servers: worker === 'extern' ? 100 : 1, efficiency: 80 });
        o.dist = worker === 'extern'
          ? (n.waitFixed ? { type: 'fest', a: +n.waitMin.toFixed(2) } : { type: 'exp', a: n.waitMin || 1440 })
          : { type: 'dreieck', a: 4, b: 7, c: 12 };
        if (n.lane) { o.color = laneColor[n.lane]; o.desc = [`Rolle: ${n.lane}`, o.desc].filter(Boolean).join('\n'); }
        mapped.push({ id: n.id, name: o.name, type: n.type, lane: n.lane || '', worker, why, kind: n.kind });
      }
      objects.push(o); objOf[n.id] = o; entryOf[n.id] = o;
      if (queues && n.kind === 'task' && o.worker !== 'extern') {
        const q = { id: oid(), type: 'queue', name: `${names.queue}: ${o.name}`, x: 0, y: 0, capacity: 0, routing: 'erste', src: n.id + ':q' };
        objects.push(q); links.push({ from: q.id, to: o.id, weight: 100 });
        entryOf[n.id] = q;
      }
    }
    // Verbindungen über Gateways hinweg auflösen
    const autoSplit = [];
    for (const n of g.nodes.values()) {
      if (!REAL.has(n.kind) || n.kind === 'end') continue;
      const tm = targetsOf(g, n.id), t = [...tm.entries()];
      if (!t.length) continue;
      const pct = roundPct(t.map(([, v]) => v.w));
      const o = objOf[n.id];
      if (t.length > 1) { o.routing = 'prozent'; if (!tm.explicit) autoSplit.push(o); }
      t.forEach(([to, v], i) => {
        const l = { from: o.id, to: entryOf[to].id, weight: t.length > 1 ? pct[i] : 100 };
        if (v.label) l.label = v.label.length > 40 ? v.label.slice(0, 39) + '…' : v.label;
        links.push(l);
      });
    }
    // Rücksprünge (Schleifen) ohne Angabe: 20 % statt gleicher Verteilung
    const back = backEdges(objects, links);
    for (const o of autoSplit) {
      const ls = links.filter(l => l.from === o.id), bk = ls.filter(l => back.has(l.from + '>' + l.to)), fw = ls.filter(l => !bk.includes(l));
      if (bk.length && fw.length) {
        const pct = roundPct([...bk.map(() => 20 / bk.length), ...fw.map(() => 80 / fw.length)]);
        [...bk, ...fw].forEach((l, i) => { l.weight = pct[i]; });
        g.warn(`„${o.name}“: Rücksprung mit 20 % angenommen – Anteil bitte prüfen.`);
      } else g.warn(`„${o.name}“: Anteile gleich verteilt (${ls.map(l => l.weight + ' %').join(' / ')}) – bitte prüfen.`);
    }
    layout(objects, links, g, back);
    const gateways = [...src.nodes.values()].filter(n => GATE.has(n.kind) || n.kind === 'boundary').length;
    const info = {
      format: src.format, name: src.name, warnings: g.warnings, lanes: g.lanes, mapped,
      counts: { tasks: mapped.filter(m => m.kind === 'task').length, waits: mapped.filter(m => m.kind === 'wait').length,
        gateways, starts: objects.filter(o => o.type === 'source').length, ends: objects.filter(o => o.type === 'sink').length },
    };
    for (const o of objects) delete o.src;
    return { objects, links, info };
  }

  // Schichten-Layout: Spalten nach längstem Weg (Rückwärtskanten ignoriert), Reihenfolge nach Originalposition
  // Rückwärtskanten per Tiefensuche ab den Eingängen
  function backEdges(objects, links) {
    const out = {}, state = {}, back = new Set();
    for (const o of objects) out[o.id] = [];
    for (const l of links) if (out[l.from]) out[l.from].push(l.to);
    const dfs = u => {
      state[u] = 1;
      for (const v of out[u]) { if (state[v] === 1) back.add(u + '>' + v); else if (!state[v]) dfs(v); }
      state[u] = 2;
    };
    for (const r of objects.filter(o => o.type === 'source').map(o => o.id).concat(objects.map(o => o.id))) if (!state[r]) dfs(r);
    return back;
  }
  function layout(objects, links, g, back) {
    const ids = objects.map(o => o.id), indeg = {};
    for (const id of ids) indeg[id] = 0;
    const fwd = links.filter(l => !back.has(l.from + '>' + l.to));
    for (const l of fwd) indeg[l.to]++;
    const rank = {}, queue = ids.filter(id => !indeg[id]);
    for (const id of ids) rank[id] = 0;
    const deg = { ...indeg };
    while (queue.length) {
      const u = queue.shift();
      for (const l of fwd.filter(l => l.from === u)) { rank[l.to] = Math.max(rank[l.to], rank[u] + 1); if (--deg[l.to] === 0) queue.push(l.to); }
    }
    // Senken ans Ende
    const maxR = Math.max(0, ...Object.values(rank));
    for (const o of objects) if (o.type === 'sink') rank[o.id] = Math.max(rank[o.id], maxR);
    const cols = {};
    objects.forEach((o, i) => { (cols[rank[o.id]] = cols[rank[o.id]] || []).push({ o, i }); });
    const pos = o => { const n = g.nodes.get(o.src && o.src.replace(/:q$/, '')); return n && n.y != null ? n.y : null; };
    // lange Abläufe in Zeilen umbrechen (je 6 Spalten), damit sie auch auf dem Handy lesbar bleiben
    const PER = 6, nCols = maxR + 1, bands = Math.ceil(nCols / PER);
    let y0 = 120; const row = {};
    for (let b = 0; b < bands; b++) {
      let rows = 1;
      for (let r = b * PER; r < Math.min(nCols, (b + 1) * PER); r++) {
        const c = cols[r] || [];
        // Reihenfolge nach der Lage der Vorgänger (hält den Hauptweg auf einer Linie), sonst nach der Lage im Diagramm
        for (const e of c) {
          const pr = fwd.filter(l => l.to === e.o.id && row[l.from] != null).map(l => row[l.from]);
          e.bary = pr.length ? pr.reduce((x, v) => x + v, 0) / pr.length : null;
        }
        c.sort((a, b2) => (a.bary != null && b2.bary != null && a.bary !== b2.bary) ? a.bary - b2.bary
          : (pos(a.o) != null && pos(b2.o) != null && pos(a.o) !== pos(b2.o)) ? pos(a.o) - pos(b2.o) : a.i - b2.i);
        c.forEach(({ o }, j) => { o.x = 20 + (r - b * PER) * 190; o.y = y0 + j * 160; row[o.id] = j; });
        rows = Math.max(rows, c.length);
      }
      y0 += rows * 160 + 60;
    }
  }

  // Graph speichern/wiederherstellen (für das spätere Ändern der Abbildung)
  function graphToJSON(g) {
    return { format: g.format, name: g.name, lanes: g.lanes, warnings: g.warnings, nodes: [...g.nodes.values()], edges: g.edges };
  }
  function graphFromJSON(j) {
    const g = new Graph(j.format);
    g.name = j.name || ''; g.lanes = j.lanes || []; g.warnings = j.warnings || [];
    for (const n of j.nodes || []) g.add({ ...n });
    g.edges = (j.edges || []).map(e => ({ ...e }));
    return g;
  }

  // Layout für Modelle ohne Diagramm-Koordinaten (z. B. aus einer Beschreibung)
  function autoLayout(objects, links) { layout(objects, links, { nodes: new Map() }, backEdges(objects, links)); }

  const API = { parseXml, parseAny, parseBpmn, parseXmi, parsePlantUml, toModel, isoMinutes, graphToJSON, graphFromJSON, autoLayout };
  global.FlowImport = API;
  if (typeof module !== 'undefined') module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
