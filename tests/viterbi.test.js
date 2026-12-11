/**
 * Pruebas de Viterbi (decode).
 * Ejecutar con:  node --test tests/viterbi.test.js
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
require("../src/hmm/forward-backward.js");
require("../src/hmm/viterbi.js");
const HMM = globalThis.HMM;

const clima = JSON.parse(fs.readFileSync(path.join(__dirname, "../ejemplos/hmm-clima.json"), "utf8"));
const cerca = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

test("coincide con el cálculo a mano (caminar, comprar, limpiar)", () => {
  // δ1: L = 0.6·0.1 = 0.06                 S = 0.4·0.6 = 0.24
  // δ2: L = max(0.06·0.7, 0.24·0.4)·0.4 = 0.0384 (viene de S)
  //     S = max(0.06·0.3, 0.24·0.6)·0.3 = 0.0432 (viene de S)
  // δ3: L = max(0.0384·0.7, 0.0432·0.4)·0.5 = 0.01344 (viene de L)
  //     S = max(0.0384·0.3, 0.0432·0.6)·0.1 = 0.002592 (viene de S)
  // Mejor final: L (0.01344) → L → S.  Camino: Soleado, Lluvioso, Lluvioso
  const r = HMM.decode(clima, ["caminar", "comprar", "limpiar"]);
  assert.deepEqual(r.path, ["Soleado", "Lluvioso", "Lluvioso"]);
  cerca(r.probability, 0.01344);
  cerca(Math.exp(r.delta[1][0]), 0.0384);
  cerca(Math.exp(r.delta[1][1]), 0.0432);
  assert.deepEqual(r.backpointer[1], [1, 1]);
});

test("coincide con la fuerza bruta en muchas secuencias", () => {
  let revisadas = 0;
  for (let T = 1; T <= 8; T++) {
    for (let rep = 0; rep < 20; rep++) {
      const obs = Array.from({ length: T }, (_, t) => (t * 7 + rep * 3 + T) % 3);
      const r = HMM.decode(clima, obs);
      const ref = HMM.bruteForceDecode(clima, obs);
      cerca(r.probability, ref.probability, 1e-15);
      if (ref.ties === 1) assert.deepEqual(r.pathIndices, ref.pathIndices);
      revisadas++;
    }
  }
  assert.equal(revisadas, 160);
});

test("la probabilidad del mejor camino nunca supera P(O) de Forward", () => {
  const obs = ["caminar", "limpiar", "comprar", "limpiar", "caminar"];
  assert.ok(HMM.decode(clima, obs).probability <= HMM.infer(clima, obs).likelihood);
});

test("secuencias largas no se vuelven cero (logaritmos)", () => {
  const obs = Array.from({ length: 2000 }, (_, t) => t % 3);
  const r = HMM.decode(clima, obs);
  assert.equal(r.path.length, 2000);
  assert.ok(Number.isFinite(r.logProbability));
});

test("respeta transiciones imposibles (probabilidad 0)", () => {
  const m = { ...clima, A: [[1, 0], [0.5, 0.5]] }; // de Lluvioso nunca se pasa a Soleado
  const r = HMM.decode(m, ["limpiar", "caminar", "caminar"]);
  for (let t = 1; t < r.path.length; t++) {
    assert.ok(!(r.path[t - 1] === "Lluvioso" && r.path[t] === "Soleado"));
  }
});

test("rechaza datos inválidos con mensajes claros", () => {
  assert.throws(() => HMM.decode(clima, []), /al menos una observación/);
  assert.throws(() => HMM.decode(clima, ["nadar"]), /no es un símbolo/);
  assert.throws(() => HMM.decode({ ...clima, pi: [0.5, 0.6] }, ["caminar"]), /suma/);
  assert.throws(() => HMM.decode({ ...clima, B: [[1, 0, 0], [1, 0, 0]] }, ["comprar"]), /imposible/);
});
