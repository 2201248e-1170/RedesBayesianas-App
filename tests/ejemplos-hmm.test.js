/**
 * Comprueba los resultados de los ejemplos de HMM documentados en
 * docs/verificacion-hmm.md (los 3 problemas en cada ejemplo).
 * Ejecutar con:  node --test tests/ejemplos-hmm.test.js
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
require("../src/hmm/forward-backward.js");
require("../src/hmm/hmm-io.js");
require("../src/hmm/viterbi.js");
require("../src/hmm/baum-welch.js");
const HMM = globalThis.HMM;

const cargar = (f) => {
  const r = HMM.loadHMM(fs.readFileSync(path.join(__dirname, "../ejemplos", f), "utf8"));
  assert.deepEqual(r.errors, []);
  return r.model;
};
const cerca = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
const redondear = (m) => m.map((fila) => fila.map((v) => Math.round(v * 1e4) / 1e4));

/** Recalcula una vuelta de Baum-Welch aparte, con gamma y xi de Forward-Backward. */
function unaVuelta(model, obs) {
  const r = HMM.infer(model, obs);
  const N = model.states.length, M = model.symbols.length, T = obs.length;
  const A = [...Array(N)].map((_, i) => [...Array(N)].map((_, j) => {
    let n = 0, d = 0;
    for (let t = 0; t < T - 1; t++) { n += r.xi[t][i][j]; d += r.gamma[t][i]; }
    return n / d;
  }));
  const B = [...Array(N)].map((_, i) => [...Array(M)].map((_, k) => {
    let n = 0, d = 0;
    for (let t = 0; t < T; t++) { d += r.gamma[t][i]; if (r.observations[t] === k) n += r.gamma[t][i]; }
    return n / d;
  }));
  return { pi: r.gamma[0], A, B };
}

function verificarAprendizaje(model, obs, esperado) {
  const r = HMM.learn(model, obs, { maxIterations: 200 });
  const h = r.logLikelihoodHistory;
  assert.equal(r.converged, true);
  assert.equal(r.iterations, esperado.vueltas);
  cerca(h[0], esperado.inicial, 1e-4);
  cerca(h.at(-1), esperado.final, 1e-4);
  for (let i = 1; i < h.length; i++) assert.ok(h[i] >= h[i - 1] - 1e-9, `la verosimilitud bajó en la vuelta ${i}`);
  assert.deepEqual(HMM.validateHMM(r.model).errors, []);
  cerca(HMM.infer(r.model, obs).logLikelihood, h.at(-1), 1e-6);
  assert.deepEqual(redondear([r.model.pi]), [esperado.pi]);
  assert.deepEqual(redondear(r.model.A), esperado.A);
  assert.deepEqual(redondear(r.model.B), esperado.B);
  const ref = unaVuelta(model, obs);
  const v1 = HMM.learn(model, obs, { maxIterations: 1, tolerance: -1 }).model;
  ref.A.flat().forEach((v, i) => cerca(v, v1.A.flat()[i], 1e-12));
  ref.B.flat().forEach((v, i) => cerca(v, v1.B.flat()[i], 1e-12));
  ref.pi.forEach((v, i) => cerca(v, v1.pi[i], 1e-12));
}

test("Ejemplo 1 (clima): evaluar", () => {
  const m = cargar("hmm-clima.json");
  const r = HMM.infer(m, m.observations);
  cerca(r.likelihood, 0.033612, 1e-12);
  cerca(r.likelihood, HMM.bruteForce(m, m.observations).likelihood, 1e-15);
  assert.deepEqual(redondear(r.gamma), [[0.2317, 0.7683], [0.6241, 0.3759], [0.864, 0.136]]);
});

test("Ejemplo 1 (clima): decodificar", () => {
  const m = cargar("hmm-clima.json");
  const r = HMM.decode(m, m.observations);
  const ref = HMM.bruteForceDecode(m, m.observations);
  assert.deepEqual(r.path, ["Soleado", "Lluvioso", "Lluvioso"]);
  cerca(r.probability, 0.01344, 1e-12);
  assert.deepEqual(r.pathIndices, ref.pathIndices);
  assert.equal(ref.ties, 1);
});

test("Ejemplo 1 (clima): aprender", () => {
  const m = cargar("hmm-clima.json");
  verificarAprendizaje(m,
    ["caminar", "comprar", "limpiar", "limpiar", "comprar", "caminar", "caminar", "limpiar", "comprar", "comprar", "limpiar", "caminar"],
    { vueltas: 135, inicial: -13.3574, final: -11.9534, pi: [0, 1],
      A: [[0.75, 0.25], [0.6667, 0.3333]], B: [[0, 0.5, 0.5], [1, 0, 0]] });
});

test("Ejemplo 2 (estudio): evaluar", () => {
  const m = cargar("hmm-estudio.json");
  const r = HMM.infer(m, m.observations);
  cerca(r.likelihood, 0.030618, 1e-12);
  cerca(r.likelihood, HMM.bruteForce(m, m.observations).likelihood, 1e-15);
  assert.deepEqual(redondear(r.gamma), [[0.6526, 0.2128, 0.1346], [0.1477, 0.5898, 0.2625], [0.0822, 0.1991, 0.7187]]);
});

test("Ejemplo 2 (estudio): decodificar", () => {
  const m = cargar("hmm-estudio.json");
  const r = HMM.decode(m, m.observations);
  const ref = HMM.bruteForceDecode(m, m.observations);
  assert.deepEqual(r.path, ["Concentrado", "Cansado", "Distraído"]);
  cerca(r.probability, 0.009, 1e-12);
  assert.deepEqual(r.pathIndices, ref.pathIndices);
  assert.equal(ref.ties, 1);
});

test("Ejemplo 2 (estudio): aprender", () => {
  const m = cargar("hmm-estudio.json");
  verificarAprendizaje(m,
    ["acierto", "acierto", "error", "error", "celular", "celular", "acierto", "error", "celular", "acierto", "acierto", "error", "celular", "celular", "error"],
    { vueltas: 46, inicial: -16.8829, final: -10.889, pi: [1, 0, 0],
      A: [[0.4, 0.6, 0], [0, 0.25, 0.75], [0.4, 0.2, 0.4]], B: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] });
});
