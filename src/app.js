/*
 * app.js — Interfaz (Persona B: UI)
 *
 * Parte 1: Redes Bayesianas (cargar/guardar, grafo movible, consulta/evidencia, formularios de nodos, deshacer/rehacer).
 * Parte 2: Modelos Ocultos de Markov (Evaluar / Decodificar / Aprender, editor/validación, grafo de transiciones, reporte).
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  let currentMode = 'bn'; // 'bn' | 'hmm'

  // Estado Redes Bayesianas
  let net = null;
  let cy = null;
  let lastResult = null; // { res, check }

  // Estado HMM
  let hmmModel = null;
  let hmmCy = null;
  let hmmLastResult = null; // { problem, obs, output }

  const DEFAULT_HMM = {
    version: 1,
    type: 'hmm',
    name: 'HMM Clima y actividades',
    states: ['Lluvioso', 'Soleado'],
    symbols: ['caminar', 'comprar', 'limpiar'],
    pi: [0.6, 0.4],
    A: [
      [0.7, 0.3],
      [0.4, 0.6],
    ],
    B: [
      [0.1, 0.4, 0.5],
      [0.6, 0.3, 0.1],
    ],
    observations: ['caminar', 'comprar', 'limpiar'],
  };

  const ESTUDIO_HMM = {
    version: 1,
    type: 'hmm',
    name: 'HMM Estudiante haciendo tarea',
    states: ['Concentrado', 'Cansado', 'Distraído'],
    symbols: ['acierto', 'error', 'celular'],
    pi: [0.5, 0.2, 0.3],
    A: [
      [0.6, 0.3, 0.1],
      [0.2, 0.5, 0.3],
      [0.3, 0.2, 0.5],
    ],
    B: [
      [0.8, 0.15, 0.05],
      [0.4, 0.5, 0.1],
      [0.2, 0.3, 0.5],
    ],
    observations: ['acierto', 'error', 'celular'],
  };

  /* ---------- utilidades DOM (siempre textContent: nunca innerHTML con datos del usuario) ---------- */
  function el(tag, props) {
    const e = document.createElement(tag);
    if (props) {
      for (const k in props) {
        if (k === 'class') e.className = props[k];
        else if (k === 'text') e.textContent = props[k];
        else e.setAttribute(k, props[k]);
      }
    }
    for (let i = 2; i < arguments.length; i++) {
      [].concat(arguments[i]).forEach((c) => {
        if (c !== null && c !== undefined) e.append(c);
      });
    }
    return e;
  }
  const pr = (p) => (typeof p === 'number' && isFinite(p) ? p.toFixed(6) : String(p));
  const evText = (ev) => {
    const k = Object.keys(ev);
    return k.length ? k.map((x) => x + '=' + ev[x]).join(', ') : 'sin evidencia';
  };

  /* ---------- mensajes ---------- */
  function showMessages(list, kind) {
    const box = $('mensajes');
    box.textContent = '';
    box.className = kind === 'ok' ? 'ok no-print' : 'no-print';
    if (!list.length) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    if (list.length === 1) box.textContent = list[0];
    else box.append(el('ul', null, list.map((m) => el('li', { text: m }))));
  }

  /* ---------- cambio de modo (Redes Bayesianas <-> HMM) ---------- */
  function setMode(mode) {
    currentMode = mode === 'hmm' ? 'hmm' : 'bn';
    $('modo-app').value = currentMode;
    showMessages([]);

    const isHmm = currentMode === 'hmm';
    $('vista-bn').hidden = isHmm;
    $('vista-hmm').hidden = !isHmm;
    $('wrap-ejemplos-bn').hidden = isHmm;
    $('wrap-ejemplos-hmm').hidden = !isHmm;
    $('titulo-app').textContent = isHmm ? 'Modelos Ocultos de Markov (HMM)' : 'Redes bayesianas';

    if (isHmm) {
      if (!hmmModel) setHMMModel(JSON.parse(JSON.stringify(DEFAULT_HMM)));
      else if (hmmCy) hmmCy.resize();
    } else if (cy) {
      cy.resize();
    }
  }

  /* ==========================================================================
   * PARTE 1: REDES BAYESIANAS
   * ========================================================================== */

  function setNetwork(n) {
    net = n;
    lastResult = null;
    $('nombre-red').textContent = '· ' + (net.name || 'sin nombre');
    renderGraph();
    renderQueryPanel();
    renderEditor();
    renderResult();
    renderReport();
    $('detalle').textContent = '';
  }

  function loadBNText(text) {
    const r = BN.loadNetwork(text);
    if (r.errors.length) {
      showMessages(['No se pudo cargar la red:'].concat(r.errors));
      return false;
    }
    setMode('bn');
    setNetwork(r.net);
    showMessages(['Red "' + r.net.name + '" cargada (' + r.net.nodes.length + ' nodos).'], 'ok');
    return true;
  }

  function loadText(text) {
    if (typeof HMM !== 'undefined' && typeof HMM.detectFileType === 'function') {
      const kind = HMM.detectFileType(text);
      if (kind === 'hmm') return loadHMMText(text);
    }
    return loadBNText(text);
  }

  function netForSave() {
    const copy = JSON.parse(JSON.stringify(net));
    if (cy) {
      copy.positions = {};
      cy.nodes().forEach((n) => {
        const p = n.position();
        copy.positions[n.id()] = { x: Math.round(p.x), y: Math.round(p.y) };
      });
    }
    return copy;
  }

  function save() {
    if (currentMode === 'hmm') {
      saveHMM();
      return;
    }
    if (!net) return;
    const blob = new Blob([BN.serializeNetwork(netForSave())], { type: 'application/json' });
    const a = el('a', { href: URL.createObjectURL(blob), download: (net.name || 'red').replace(/[^\p{L}\p{N}_-]+/gu, '_') + '.json' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------- grafo BN ---------- */
  function renderGraph() {
    if (cy) {
      cy.destroy();
      cy = null;
    }
    const box = $('cy');
    box.textContent = '';
    if (typeof cytoscape === 'undefined') {
      box.textContent = 'No se pudo cargar la biblioteca de grafos (vendor/cytoscape.min.js o CDN).';
      return;
    }
    const hasPos = net.positions && net.nodes.every((n) => net.positions[n.id]);
    const els = [];
    net.nodes.forEach((n) => {
      const d = { data: { id: n.id, label: n.id } };
      if (hasPos) d.position = { x: net.positions[n.id].x, y: net.positions[n.id].y };
      els.push(d);
    });
    net.nodes.forEach((n) => n.parents.forEach((p) => els.push({ data: { id: p + '→' + n.id, source: p, target: n.id } })));
    cy = cytoscape({
      container: box,
      elements: els,
      layout: hasPos ? { name: 'preset' } : { name: 'breadthfirst', directed: true, spacingFactor: 1.3, padding: 20 },
      wheelSensitivity: 0.3,
      style: [
        { selector: 'node', style: { label: 'data(label)', 'text-valign': 'center', 'text-halign': 'center', shape: 'round-rectangle', 'background-color': '#e8eefc', 'border-width': 2, 'border-color': '#3b5bdb', color: '#1b1f3b', 'font-size': 14, padding: '10px', width: 'label', height: 'label' } },
        { selector: 'edge', style: { 'curve-style': 'bezier', 'target-arrow-shape': 'triangle', 'line-color': '#6b7280', 'target-arrow-color': '#6b7280', width: 2 } },
        { selector: 'node.consulta', style: { 'background-color': '#d3f9d8', 'border-color': '#2b8a3e' } },
        { selector: 'node.evidencia', style: { 'background-color': '#ffe8cc', 'border-color': '#d9480f' } },
        { selector: 'node:selected', style: { 'border-width': 4 } },
      ],
    });
    cy.on('tap', 'node', (ev) => showNodeDetail(ev.target.id()));
    refreshHighlights();
  }

  function cptTable(n) {
    const head = el('tr', null, n.parents.map((p) => el('th', { text: p })), n.states.map((s) => el('th', { text: 'P(' + n.id + '=' + s + ')' })));
    const rows = n.cpt.map((r) => el('tr', null, n.parents.map((p) => el('td', { text: r.given[p] })), n.states.map((s) => el('td', { class: 'num', text: String(r.probs[s]) }))));
    return el('div', { class: 'tabla-scroll' }, el('table', { class: 'tabla' }, el('thead', null, head), el('tbody', null, rows)));
  }

  function showNodeDetail(id) {
    const n = net.nodes.find((x) => x.id === id);
    const box = $('detalle');
    box.textContent = '';
    box.append(
      el('h3', { text: 'Nodo ' + n.id }),
      el('p', { text: 'Estados: ' + n.states.join(', ') }),
      el('p', { text: n.parents.length ? 'Padres: ' + n.parents.join(', ') : 'Sin padres (probabilidad a priori)' }),
      cptTable(n)
    );
  }

  /* ---------- panel de consulta BN ---------- */
  function readQuery() {
    const q = [];
    const e = {};
    $('variables').querySelectorAll('input[type=checkbox]').forEach((c) => c.checked && q.push(c.dataset.q));
    $('variables').querySelectorAll('select').forEach((s) => s.value && (e[s.dataset.e] = s.value));
    return { q, e };
  }

  function refreshHighlights() {
    if (!cy) return;
    const { q, e } = readQuery();
    cy.nodes().forEach((n) => {
      n.toggleClass('consulta', q.includes(n.id()));
      n.toggleClass('evidencia', has(e, n.id()));
    });
  }

  function renderQueryPanel() {
    const box = $('variables');
    box.textContent = '';
    net.nodes.forEach((n) => {
      const chk = el('input', { type: 'checkbox' });
      chk.dataset.q = n.id;
      const sel = el('select', null, el('option', { value: '', text: '(sin evidencia)' }), n.states.map((s) => el('option', { value: s, text: s })));
      sel.dataset.e = n.id;
      chk.addEventListener('change', () => {
        if (chk.checked) sel.value = '';
        refreshHighlights();
      });
      sel.addEventListener('change', () => {
        if (sel.value) chk.checked = false;
        refreshHighlights();
      });
      box.append(el('div', { class: 'fila-var' }, el('label', null, chk, ' consulta: ', el('strong', { text: n.id })), el('label', null, 'evidencia: ', sel)));
    });
  }

  /* ---------- ejecutar y mostrar resultados BN ---------- */
  function run() {
    if (!net) return;
    const { q, e } = readQuery();
    showMessages([]);
    try {
      const res = BN.infer(net, q, e);
      const check = $('comparar').checked ? BN.compareResults(res, BN.enumerate(net, q, e)) : null;
      lastResult = { res, check };
      renderResult();
      renderReport();
    } catch (err) {
      showMessages([err.message]);
    }
  }

  function marginalTable(variable, dist, withBars) {
    const rows = Object.keys(dist).map((s) =>
      el('tr', null, el('td', { text: s }), el('td', { class: 'num', text: pr(dist[s]) }), withBars ? el('td', null, el('div', { class: 'barra' }, el('span', { style: 'width:' + (dist[s] * 100).toFixed(1) + '%' }))) : null)
    );
    return el('table', { class: 'tabla' }, el('thead', null, el('tr', null, el('th', { text: variable }), el('th', { text: 'Probabilidad' }), withBars ? el('th') : null)), el('tbody', null, rows));
  }

  function jointTable(res) {
    const head = el('tr', null, res.query.map((q) => el('th', { text: q })), el('th', { text: 'Probabilidad' }));
    const rows = res.joint.map((r) => el('tr', null, res.query.map((q) => el('td', { text: r.assignment[q] })), el('td', { class: 'num', text: pr(r.p) })));
    return el('div', { class: 'tabla-scroll' }, el('table', { class: 'tabla' }, el('thead', null, head), el('tbody', null, rows)));
  }

  function resultBlocks(res, withBars) {
    const out = [
      el('h3', { text: 'P(' + res.query.join(', ') + (Object.keys(res.evidence).length ? ' | ' + evText(res.evidence) : '') + ')' }),
      el('ul', null,
        el('li', { text: 'Variables consultadas: ' + res.query.join(', ') }),
        el('li', { text: 'Evidencia utilizada: ' + evText(res.evidence) }),
        el('li', { text: 'P(evidencia) = ' + pr(res.pEvidence) })),
    ];
    res.query.forEach((q) => out.push(marginalTable(q, res.marginals[q], withBars)));
    if (res.query.length > 1) out.push(el('h4', { text: 'Distribución conjunta' }), jointTable(res));
    return out;
  }

  function renderResult() {
    const box = $('resultado');
    box.textContent = '';
    if (!lastResult) return;
    const { res, check } = lastResult;
    box.append(...resultBlocks(res, true));
    if (check !== null) {
      const ok = check < 1e-9;
      box.append(el('p', { class: 'verif' + (ok ? '' : ' mal'), text: (ok ? '✓ ' : '✗ ') + 'Verificación con enumeración completa: diferencia máxima ' + check.toExponential(2) }));
    }
    const steps = res.trace.map((t) =>
      el('li', { text: 'Eliminar ' + t.eliminated + ': multiplicar ' + t.multiplied.map((v) => 'f(' + v.join(',') + ')').join(' · ') + ' → f(' + t.productVars.join(',') + '), sumar sobre ' + t.eliminated + ' → f(' + t.resultVars.join(',') + ')' }));
    box.append(el('details', null, el('summary', { text: 'Orden y pasos de eliminación' }),
      el('p', { text: 'Orden: ' + (res.order.length ? res.order.join(' → ') : '(no había variables ocultas)') }),
      res.prunedNodes.length ? el('p', { text: 'Nodos irrelevantes omitidos: ' + res.prunedNodes.join(', ') }) : null,
      el('ol', null, steps)));
  }

  /* ---------- reporte imprimible BN ---------- */
  function renderReport() {
    const box = $('reporte');
    box.textContent = '';
    if (!net) return;
    box.append(
      el('h2', { text: 'Reporte: ' + (net.name || 'red') }),
      el('p', { class: 'nota', text: 'Generado el ' + new Date().toLocaleString('es-MX') + ' · ' + net.nodes.length + ' nodos' }),
      el('h3', { text: 'Estructura' }),
      el('ul', null, net.nodes.map((n) => el('li', { text: n.id + ' {' + n.states.join(', ') + '} ← ' + (n.parents.length ? n.parents.join(', ') : '(sin padres)') })))
    );
    box.append(el('h3', { text: 'Tablas de probabilidad condicional' }));
    net.nodes.forEach((n) => box.append(el('h4', { text: n.id }), cptTable(n)));
    if (lastResult) {
      box.append(el('h3', { text: 'Resultado de la consulta' }), ...resultBlocks(lastResult.res, false));
      box.append(el('p', { text: 'Orden de eliminación: ' + (lastResult.res.order.join(' → ') || '(ninguna variable oculta)') }));
    }
  }

  function renderEditor() {
    $('editor').value = BN.serializeNetwork(netForSave());
  }

  /* ==========================================================================
   * PARTE 2: MODELOS OCULTOS DE MARKOV (HMM)
   * ========================================================================== */

  function parseObservationsInput() {
    return $('hmm-observaciones')
      .value.split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function setHMMModel(m) {
    hmmModel = m;
    hmmLastResult = null;
    $('hmm-nombre').textContent = '· ' + (hmmModel.name || 'sin nombre');
    if (Array.isArray(hmmModel.observations)) {
      $('hmm-observaciones').value = hmmModel.observations.join(', ');
    }
    $('hmm-estados-aprender').value = hmmModel.states.join(', ');
    $('hmm-editor').value = typeof HMM !== 'undefined' && HMM.serializeHMM
      ? HMM.serializeHMM(hmmModel)
      : JSON.stringify(hmmModel, null, 2);
    $('hmm-detalle').textContent = '';
    $('hmm-resultado').textContent = '';
    renderHMMGraph();
    renderHMMTablesSummary();
    renderHMMReport();
  }

  function loadHMMText(text) {
    try {
      const r = HMM.loadHMM(text);
      if (r.errors && r.errors.length) {
        showMessages(['No se pudo cargar el modelo HMM:'].concat(r.errors));
        return false;
      }
      setMode('hmm');
      setHMMModel(r.model);
      showMessages(['Modelo HMM "' + (r.model.name || 'sin nombre') + '" cargado (' + r.model.states.length + ' estados, ' + r.model.symbols.length + ' símbolos).'], 'ok');
      return true;
    } catch (err) {
      showMessages([err.message]);
      return false;
    }
  }

  function saveHMM() {
    if (!hmmModel) return;
    const copy = JSON.parse(JSON.stringify(hmmModel));
    const obs = parseObservationsInput();
    if (obs.length) copy.observations = obs;
    const text = HMM.serializeHMM(copy);
    const blob = new Blob([text], { type: 'application/json' });
    const a = el('a', { href: URL.createObjectURL(blob), download: (copy.name || 'modelo_hmm').replace(/[^\p{L}\p{N}_-]+/gu, '_') + '.json' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function renderHMMGraph() {
    if (hmmCy) {
      hmmCy.destroy();
      hmmCy = null;
    }
    const box = $('hmm-cy');
    box.textContent = '';
    if (typeof cytoscape === 'undefined' || !hmmModel) return;

    const els = [];
    hmmModel.states.forEach((st, idx) => {
      els.push({
        data: {
          id: st,
          label: st + '\n(π=' + pr(hmmModel.pi[idx]) + ')',
        },
      });
    });

    hmmModel.states.forEach((fromSt, i) => {
      hmmModel.states.forEach((toSt, j) => {
        const prob = hmmModel.A[i][j];
        if (prob > 0) {
          els.push({
            data: {
              id: fromSt + '→' + toSt,
              source: fromSt,
              target: toSt,
              label: prob.toFixed(2),
            },
          });
        }
      });
    });

    hmmCy = cytoscape({
      container: box,
      elements: els,
      layout: { name: 'circle', padding: 30 },
      wheelSensitivity: 0.3,
      style: [
        {
          selector: 'node',
          style: {
            label: 'data(label)',
            'text-wrap': 'wrap',
            'text-valign': 'center',
            'text-halign': 'center',
            shape: 'round-rectangle',
            'background-color': '#e8eefc',
            'border-width': 2,
            'border-color': '#3b5bdb',
            color: '#1b1f3b',
            'font-size': 13,
            padding: '12px',
            width: 'label',
            height: 'label',
          },
        },
        {
          selector: 'edge',
          style: {
            label: 'data(label)',
            'font-size': 11,
            'text-background-color': '#ffffff',
            'text-background-opacity': 0.85,
            'text-background-padding': '2px',
            'curve-style': 'bezier',
            'control-point-step-size': 45,
            'loop-direction': '-45deg',
            'loop-sweep': '90deg',
            'target-arrow-shape': 'triangle',
            'line-color': '#6b7280',
            'target-arrow-color': '#6b7280',
            width: 2,
          },
        },
        { selector: 'node:selected', style: { 'border-width': 4, 'border-color': '#2b8a3e', 'background-color': '#d3f9d8' } },
      ],
    });

    hmmCy.on('tap', 'node', (ev) => showHMMStateDetail(ev.target.id()));
  }

  function showHMMStateDetail(stateName) {
    const idx = hmmModel.states.indexOf(stateName);
    if (idx === -1) return;
    const box = $('hmm-detalle');
    box.textContent = '';

    const rows = hmmModel.symbols.map((sym, k) =>
      el('tr', null, el('td', { text: sym }), el('td', { class: 'num', text: pr(hmmModel.B[idx][k]) }))
    );

    box.append(
      el('h3', { text: 'Estado oculto: ' + stateName }),
      el('p', { text: 'Probabilidad inicial π(' + stateName + ') = ' + pr(hmmModel.pi[idx]) }),
      el('table', { class: 'tabla' },
        el('thead', null, el('tr', null, el('th', { text: 'Símbolo observable' }), el('th', { text: 'Probabilidad de emisión B' }))),
        el('tbody', null, rows)
      )
    );
  }

  function buildHMMTablesNodes(m) {
    // Tabla pi
    const piHead = el('tr', null, m.states.map((s) => el('th', { text: s })));
    const piRow = el('tr', null, m.pi.map((v) => el('td', { class: 'num', text: pr(v) })));
    const tblPi = el('div', { class: 'tabla-scroll' },
      el('h4', { text: 'Distribución inicial (π)' }),
      el('table', { class: 'tabla' }, el('thead', null, piHead), el('tbody', null, piRow))
    );

    // Tabla A
    const aHead = el('tr', null, el('th', { text: 'Desde \\ Hacia' }), m.states.map((s) => el('th', { text: s })));
    const aRows = m.A.map((row, i) =>
      el('tr', null, el('th', { text: m.states[i] }), row.map((v) => el('td', { class: 'num', text: pr(v) })))
    );
    const tblA = el('div', { class: 'tabla-scroll' },
      el('h4', { text: 'Matriz de transición (A)' }),
      el('table', { class: 'tabla' }, el('thead', null, aHead), el('tbody', null, aRows))
    );

    // Tabla B
    const bHead = el('tr', null, el('th', { text: 'Estado \\ Símbolo' }), m.symbols.map((sym) => el('th', { text: sym })));
    const bRows = m.B.map((row, i) =>
      el('tr', null, el('th', { text: m.states[i] }), row.map((v) => el('td', { class: 'num', text: pr(v) })))
    );
    const tblB = el('div', { class: 'tabla-scroll' },
      el('h4', { text: 'Matriz de emisión (B)' }),
      el('table', { class: 'tabla' }, el('thead', null, bHead), el('tbody', null, bRows))
    );

    return [tblPi, tblA, tblB];
  }

  function renderHMMTablesSummary() {
    const box = $('hmm-tablas-resumen');
    box.textContent = '';
    if (!hmmModel) return;
    box.append(...buildHMMTablesNodes(hmmModel));
  }

  function applyHMMEditor() {
    showMessages([]);
    try {
      const parsed = JSON.parse($('hmm-editor').value);
      const check = HMM.validateHMM(parsed);
      if (!check.ok) {
        showMessages(['El modelo HMM tiene errores:'].concat(check.errors));
        return;
      }
      setHMMModel(parsed);
      showMessages(['Modelo HMM validado y aplicado correctamente.'], 'ok');
    } catch (err) {
      showMessages(['JSON inválido: ' + err.message]);
    }
  }

  function generateRandomHMM() {
    showMessages([]);
    try {
      const rawStates = $('hmm-estados-aprender').value.split(',').map((s) => s.trim()).filter(Boolean);
      const states = rawStates.length >= 2 ? rawStates : (hmmModel ? hmmModel.states : ['S1', 'S2']);
      const symbols = hmmModel && hmmModel.symbols.length >= 2 ? hmmModel.symbols : ['obs1', 'obs2'];
      const rnd = HMM.createRandomModel({ states, symbols });
      rnd.name = 'HMM Aleatorio (' + states.length + ' estados)';
      if (hmmModel && hmmModel.observations) rnd.observations = hmmModel.observations;
      setHMMModel(rnd);
      showMessages(['Se generó un modelo HMM inicial aleatorio válido.'], 'ok');
    } catch (err) {
      showMessages([err.message]);
    }
  }

  function runHMM() {
    if (!hmmModel) return;
    showMessages([]);
    const problem = $('hmm-problema').value;
    const obs = parseObservationsInput();

    try {
      if (problem === 'evaluar') {
        const res = HMM.infer(hmmModel, obs);
        hmmLastResult = { problem, obs, output: res };
      } else if (problem === 'decodificar') {
        const res = HMM.decode(hmmModel, obs);
        hmmLastResult = { problem, obs, output: res };
      } else if (problem === 'aprender') {
        const useRandom = $('hmm-usar-aleatorio').checked;
        const maxIterations = Math.max(1, parseInt($('hmm-max-iter').value, 10) || 200);
        const rawStates = $('hmm-estados-aprender').value.split(',').map((s) => s.trim()).filter(Boolean);
        const initModel = useRandom ? null : hmmModel;
        const opts = { maxIterations };
        if (useRandom) {
          opts.states = rawStates.length >= 2 ? rawStates : hmmModel.states;
        }
        const res = HMM.learn(initModel, obs, opts);
        hmmLastResult = { problem, obs, output: res };
      }
      renderHMMResult();
      renderHMMReport();
    } catch (err) {
      showMessages([err.message]);
    }
  }

  function renderHMMResult() {
    const box = $('hmm-resultado');
    box.textContent = '';
    if (!hmmLastResult) return;

    const { problem, obs, output } = hmmLastResult;

    if (problem === 'evaluar') {
      box.append(
        el('h3', { text: 'Resultado de Evaluación' }),
        el('ul', null,
          el('li', null, el('strong', { text: 'Algoritmo utilizado: ' }), 'Forward-Backward (escalado)'),
          el('li', { text: 'Observaciones (' + obs.length + '): ' + obs.join(' → ') }),
          el('li', null, el('strong', { text: 'Verosimilitud P(O | λ) = ' }), pr(output.likelihood) + ' (' + output.likelihood.toExponential(4) + ')'),
          el('li', { text: 'Log-verosimilitud ln P(O | λ) = ' + pr(output.logLikelihood) })
        )
      );

      // Tabla gamma_t(i)
      const head = el('tr', null, el('th', { text: 't (obs)' }), hmmModel.states.map((s) => el('th', { text: 'γ_t(' + s + ')' })));
      const rows = output.gamma.map((gRow, t) =>
        el('tr', null,
          el('td', { text: (t + 1) + ' (' + obs[t] + ')' }),
          gRow.map((val) => el('td', { class: 'num', text: pr(val) }))
        )
      );
      box.append(
        el('details', null,
          el('summary', { text: 'Probabilidades posteriores por instante γ_t(i) = P(q_t = i | O, λ)' }),
          el('div', { class: 'tabla-scroll' }, el('table', { class: 'tabla' }, el('thead', null, head), el('tbody', null, rows)))
        )
      );
    } else if (problem === 'decodificar') {
      box.append(
        el('h3', { text: 'Resultado de Decodificación' }),
        el('ul', null,
          el('li', null, el('strong', { text: 'Algoritmo utilizado: ' }), 'Viterbi (en espacio logarítmico)'),
          el('li', { text: 'Observaciones (' + obs.length + '): ' + obs.join(' → ') }),
          el('li', null, el('strong', { text: 'Secuencia más probable Q*: ' }), output.path.join(' → ')),
          el('li', { text: 'Probabilidad del camino P(Q*, O | λ) = ' + pr(output.probability) + ' (' + output.probability.toExponential(4) + ')' }),
          el('li', { text: 'Log-probabilidad ln P(Q*, O | λ) = ' + pr(output.logProbability) })
        )
      );

      // Tabla paso a paso (t, observación, estado elegido)
      const head = el('tr', null, el('th', { text: 'Instante t' }), el('th', { text: 'Observación o_t' }), el('th', { text: 'Estado más probable q*_t' }));
      const rows = output.path.map((st, t) =>
        el('tr', null, el('td', { text: String(t + 1) }), el('td', { text: obs[t] }), el('td', null, el('strong', { text: st })))
      );
      box.append(el('div', { class: 'tabla-scroll' }, el('table', { class: 'tabla' }, el('thead', null, head), el('tbody', null, rows))));
    } else if (problem === 'aprender') {
      const hist = output.logLikelihoodHistory || [];
      const llIni = hist.length ? hist[0] : NaN;
      const llFin = hist.length ? hist[hist.length - 1] : NaN;

      const btnAplicarAprendido = el('button', { type: 'button', class: 'primario', text: 'Reemplazar modelo actual con los parámetros aprendidos' });
      btnAplicarAprendido.addEventListener('click', () => {
        const learned = JSON.parse(JSON.stringify(output.model));
        learned.name = (hmmModel.name || 'HMM') + ' (entrenado)';
        learned.observations = obs;
        setHMMModel(learned);
        showMessages(['Parámetros aprendidos (π, A, B) aplicados al modelo actual.'], 'ok');
      });

      box.append(
        el('h3', { text: 'Resultado de Aprendizaje' }),
        el('ul', null,
          el('li', null, el('strong', { text: 'Algoritmo utilizado: ' }), 'Baum-Welch (Esperanza-Maximización / EM)'),
          el('li', { text: 'Observaciones de entrenamiento (' + obs.length + '): ' + obs.join(', ') }),
          el('li', { text: 'Iteraciones ejecutadas: ' + output.iterations + (output.converged ? ' (convergió)' : ' (límite alcanzado)') }),
          el('li', { text: 'Log-verosimilitud inicial → final: ' + pr(llIni) + ' → ' + pr(llFin) })
        ),
        ...buildHMMTablesNodes(output.model),
        el('div', { style: 'margin-top: 10px;' }, btnAplicarAprendido)
      );
    }
  }

  function renderHMMReport() {
    const box = $('hmm-reporte');
    box.textContent = '';
    if (!hmmModel) return;

    const obs = parseObservationsInput();
    box.append(
      el('h2', { text: 'Reporte HMM: ' + (hmmModel.name || 'sin nombre') }),
      el('p', { class: 'nota', text: 'Generado el ' + new Date().toLocaleString('es-MX') + ' · ' + hmmModel.states.length + ' estados, ' + hmmModel.symbols.length + ' símbolos' }),
      el('p', { text: 'Estados ocultos: ' + hmmModel.states.join(', ') }),
      el('p', { text: 'Símbolos observables: ' + hmmModel.symbols.join(', ') }),
      el('p', { text: 'Observaciones: ' + (obs.length ? obs.join(' → ') : '(ninguna)') }),
      ...buildHMMTablesNodes(hmmModel)
    );

    if (hmmLastResult) {
      const { problem, output } = hmmLastResult;
      box.append(el('h3', { text: 'Resultado del análisis' }));
      if (problem === 'evaluar') {
        box.append(
          el('p', { text: 'Problema: Evaluación · Algoritmo: Forward-Backward' }),
          el('p', { text: 'P(O | λ) = ' + pr(output.likelihood) + ' · ln P(O | λ) = ' + pr(output.logLikelihood) })
        );
      } else if (problem === 'decodificar') {
        box.append(
          el('p', { text: 'Problema: Decodificación · Algoritmo: Viterbi' }),
          el('p', { text: 'Camino más probable Q*: ' + output.path.join(' → ') }),
          el('p', { text: 'P(Q*, O | λ) = ' + pr(output.probability) })
        );
      } else if (problem === 'aprender') {
        const hist = output.logLikelihoodHistory || [];
        box.append(
          el('p', { text: 'Problema: Aprendizaje · Algoritmo: Baum-Welch (EM)' }),
          el('p', { text: 'Iteraciones: ' + output.iterations + ' · ln P(O | λ): ' + pr(hist[0]) + ' → ' + pr(hist[hist.length - 1]) }),
          el('h4', { text: 'Parámetros reestimados' }),
          ...buildHMMTablesNodes(output.model)
        );
      }
    }
  }

  /* ==========================================================================
   * ARRANQUE GENERAL
   * ========================================================================== */
  function init() {
    $('modo-app').addEventListener('change', (ev) => setMode(ev.target.value));

    // Ejemplos Redes Bayesianas
    const sel = $('ejemplos');
    const list = BN.EJEMPLOS || [];
    sel.append(el('option', { value: '', text: '— elegir —' }));
    list.forEach((e, i) => sel.append(el('option', { value: String(i), text: e.net.name || e.file })));
    sel.addEventListener('change', () => {
      if (sel.value !== '') setNetwork(JSON.parse(JSON.stringify(list[+sel.value].net)));
    });

    // Ejemplos HMM
    const selHmm = $('ejemplos-hmm');
    selHmm.addEventListener('change', async () => {
      const path = selHmm.value;
      if (!path) return;
      try {
        const resp = await fetch(path);
        if (!resp.ok) throw new Error('No se pudo leer el archivo ' + path);
        const text = await resp.text();
        loadHMMText(text);
      } catch (err) {
        const respaldo = path.includes('clima') ? DEFAULT_HMM : path.includes('estudio') ? ESTUDIO_HMM : null;
        if (respaldo) {
          setHMMModel(JSON.parse(JSON.stringify(respaldo)));
          showMessages(['Ejemplo "' + respaldo.name + '" cargado.'], 'ok');
        } else {
          showMessages(['No se pudo cargar "' + path + '". Si abriste index.html con doble clic, usa el botón "Abrir…" para seleccionarlo desde la carpeta ejemplos/.']);
        }
      }
    });

    $('btn-abrir').addEventListener('click', () => $('archivo').click());
    $('archivo').addEventListener('change', async (ev) => {
      const f = ev.target.files[0];
      if (f) loadText(await f.text());
      ev.target.value = '';
    });
    $('btn-guardar').addEventListener('click', save);
    $('btn-imprimir').addEventListener('click', () => window.print());

    // Exportar grafo a PNG (funciona en ambos modos)
    $('btn-exportar-img').addEventListener('click', () => {
      const activeCy = currentMode === 'hmm' ? hmmCy : cy;
      if (!activeCy) return;
      const pngUrl = activeCy.png({ bg: '#ffffff', full: true });
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = currentMode === 'hmm' ? 'grafo-hmm.png' : 'grafo-red-bayesiana.png';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    });

    // Historial Deshacer / Rehacer (Parte 1)
    let historialRed = [];
    let pasoActual = -1;

    function guardarEstadoRed() {
      if (currentMode !== 'bn') return;
      const estado = $('editor').value;
      if (pasoActual === -1 || historialRed[pasoActual] !== estado) {
        historialRed = historialRed.slice(0, pasoActual + 1);
        historialRed.push(estado);
        pasoActual++;
      }
    }

    setTimeout(guardarEstadoRed, 500);
    document.addEventListener('mouseup', () => setTimeout(guardarEstadoRed, 100));
    $('btn-aplicar').addEventListener('click', guardarEstadoRed);

    document.addEventListener('keydown', (e) => {
      if (currentMode !== 'bn') return;
      if (e.ctrlKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (pasoActual > 0) {
          pasoActual--;
          loadBNText(historialRed[pasoActual]);
        }
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        if (pasoActual < historialRed.length - 1) {
          pasoActual++;
          loadBNText(historialRed[pasoActual]);
        }
      }
    });

    // Eventos Parte 1
    $('btn-ejecutar').addEventListener('click', run);
    $('btn-aplicar').addEventListener('click', () => loadBNText($('editor').value));

    // Eventos Parte 2 (HMM)
    $('hmm-problema').addEventListener('change', () => {
      $('hmm-opciones-aprender').hidden = $('hmm-problema').value !== 'aprender';
    });
    $('btn-hmm-ejecutar').addEventListener('click', runHMM);
    $('btn-hmm-aplicar').addEventListener('click', applyHMMEditor);
    $('btn-hmm-aleatorio').addEventListener('click', generateRandomHMM);

    $('btn-ayuda').addEventListener('click', () => {
      const d = $('ayuda');
      if (d.showModal) d.showModal();
      else d.setAttribute('open', '');
    });

    if (list.length) {
      sel.value = '0';
      setNetwork(JSON.parse(JSON.stringify(list[0].net)));
    } else {
      showMessages(['No hay ejemplos incluidos. Abra un archivo .json.']);
    }
  }
  init();

  // ==========================================
  // LÓGICA DE FORMULARIOS Y NODOS BN (Jesús)
  // ==========================================
  let nodoSeleccionadoId = null;

  document.addEventListener('mouseup', () => {
    setTimeout(() => {
      try {
        if (currentMode === 'bn' && typeof cy !== 'undefined' && cy && cy.$) {
          const sel = cy.$('node:selected');
          if (sel.length > 0) {
            const id = sel[0].id();
            const elEditor = document.getElementById('editor');
            if (elEditor && elEditor.value) {
              const data = JSON.parse(elEditor.value);
              const nodo = data.nodes.find((n) => n.id === id);
              if (nodo) {
                nodoSeleccionadoId = id;
                document.getElementById('nodo-id').value = id;
                document.getElementById('nodo-estados').value = nodo.states.join(', ');
              }
            }
          }
        }
      } catch (e) {}
    }, 150);
  });

  function buildDefaultCPT(node, allNodes) {
    const parentNodes = node.parents.map((pId) => allNodes.find((n) => n.id === pId)).filter(Boolean);
    let combinations = [{}];

    for (const p of parentNodes) {
      const newCombos = [];
      for (const c of combinations) {
        for (const state of p.states) {
          newCombos.push({ ...c, [p.id]: state });
        }
      }
      combinations = newCombos;
    }

    const prob = Number((1 / node.states.length).toFixed(4));
    const probs = {};
    node.states.forEach((s) => (probs[s] = prob));

    return combinations.map((c) => ({
      given: c,
      probs: { ...probs },
    }));
  }

  document.addEventListener('click', (e) => {
    if (e.target && e.target.id === 'btn-guardar-nodo') {
      const inputId = document.getElementById('nodo-id');
      const inputEstados = document.getElementById('nodo-estados');
      const elEditor = document.getElementById('editor');

      if (!inputId || !inputEstados || !elEditor) return;

      const nuevoId = inputId.value.trim();
      const estados = inputEstados.value.split(',').map((s) => s.trim()).filter(Boolean);

      if (!nuevoId || estados.length === 0) return alert('Faltan datos.');

      try {
        const data = JSON.parse(elEditor.value);
        let idViejo = nodoSeleccionadoId || 'Aspersor';
        let nodeIndex = data.nodes.findIndex((n) => n.id === idViejo);

        if (nodeIndex !== -1 && idViejo !== nuevoId) {
          data.nodes[nodeIndex].id = nuevoId;
          data.nodes.forEach((n) => {
            if (n.parents) n.parents = n.parents.map((p) => (p === idViejo ? nuevoId : p));
          });
          if (data.positions && data.positions[idViejo]) {
            data.positions[nuevoId] = data.positions[idViejo];
            delete data.positions[idViejo];
          }
        } else if (nodeIndex === -1) {
          data.nodes.push({ id: nuevoId, type: 'discrete', states: [], parents: [], cpt: [] });
          nodeIndex = data.nodes.length - 1;
        }

        let targetNode = data.nodes[nodeIndex];
        targetNode.states = estados;
        targetNode.cpt = buildDefaultCPT(targetNode, data.nodes);

        data.nodes.forEach((n) => {
          if (n.parents && n.parents.includes(nuevoId)) {
            n.cpt = buildDefaultCPT(n, data.nodes);
          }
        });

        elEditor.value = JSON.stringify(data, null, 2);
        nodoSeleccionadoId = nuevoId;
        loadBNText(elEditor.value);
      } catch (err) {
        alert('Error: ' + err.message);
      }
    }

    if (e.target && e.target.id === 'btn-eliminar-nodo') {
      const inputId = document.getElementById('nodo-id');
      const elEditor = document.getElementById('editor');
      if (!inputId || !elEditor) return;

      const id = inputId.value.trim();
      if (!id) return;

      try {
        const data = JSON.parse(elEditor.value);
        const nodeIndex = data.nodes.findIndex((n) => n.id === id);

        if (nodeIndex !== -1) {
          data.nodes.splice(nodeIndex, 1);
          data.nodes.forEach((n) => {
            if (n.parents && n.parents.includes(id)) {
              n.parents = n.parents.filter((p) => p !== id);
              n.cpt = buildDefaultCPT(n, data.nodes);
            }
          });
          if (data.positions && data.positions[id]) delete data.positions[id];

          elEditor.value = JSON.stringify(data, null, 2);
          loadBNText(elEditor.value);

          inputId.value = '';
          document.getElementById('nodo-estados').value = '';
          nodoSeleccionadoId = null;
        }
      } catch (err) {}
    }
  });
})();