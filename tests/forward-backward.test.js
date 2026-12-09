/**
 * Pruebas de Forward-Backward (infer).
 * Ejecutar con:  node --test tests/forward-backward.test.js
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const HMM = require("../src/hmm/forward-backward.js");

/** Ejemplo clásico del clima: no vemos el clima, solo lo que hace una persona. */
const clima = {
  type: "hmm",
  states: ["Lluvioso", "Soleado"],
  symbols: ["caminar", "comprar", "limpiar"],
  pi: [0.6, 0.4],
  A: [
    [0.7, 0.3],
    [0.4, 0.6],
  ],
  B: [
    [0.1, 0.4, 0.5],
    [0.6, 0.3, 0.1],
  ],
};

const cerca = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

test("coincide con el cálculo a mano (2 observaciones)", () => {
  // α1(L) = 0.6·0.1 = 0.06        α1(S) = 0.4·0.6 = 0.24
  // α2(L) = (0.06·0.7 + 0.24·0.4)·0.4 = 0.0552
  // α2(S) = (0.06·0.3 + 0.24·0.6)·0.3 = 0.0486
  // P(O) = 0.0552 + 0.0486 = 0.1038
  const r = HMM.infer(clima, ["caminar", "comprar"]);
  cerca(r.likelihood, 0.1038);
  cerca(r.alpha[1][0], 0.0552 / 0.1038);
});

test("coincide con la fuerza bruta en varias secuencias", () => {
  const secuencias = [
    ["caminar"],
    ["limpiar", "limpiar", "caminar"],
    ["caminar", "comprar", "limpiar", "comprar", "caminar"],
    [0, 2, 1, 1, 0, 2, 2, 1],
  ];
  for (const obs of secuencias) {
    const r = HMM.infer(clima, obs);
    const ref = HMM.bruteForce(clima, obs);
    cerca(r.likelihood, ref.likelihood, 1e-15);
    r.gamma.forEach((fila, t) => fila.forEach((g, i) => cerca(g, ref.gamma[t][i])));
  }
});

test("gamma y xi son distribuciones válidas y coherentes", () => {
  const r = HMM.infer(clima, ["caminar", "comprar", "limpiar", "limpiar"]);
  for (const fila of r.gamma) cerca(fila.reduce((a, b) => a + b), 1);
  r.xi.forEach((m, t) => {
    cerca(m.flat().reduce((a, b) => a + b), 1);
    // sumar xi sobre j da gamma
    m.forEach((fila, i) => cerca(fila.reduce((a, b) => a + b), r.gamma[t][i]));
  });
});

test("secuencias largas no se vuelven cero (escalamiento)", () => {
  const obs = Array.from({ length: 2000 }, (_, t) => t % 3);
  const r = HMM.infer(clima, obs);
  assert.ok(Number.isFinite(r.logLikelihood));
  assert.ok(r.logLikelihood < -1000);
});

test("rechaza modelos y observaciones inválidas con mensajes claros", () => {
  assert.throws(() => HMM.infer({ ...clima, pi: [0.5, 0.6] }, ["caminar"]), /suma/);
  assert.throws(() => HMM.infer(clima, []), /al menos una observación/);
  assert.throws(() => HMM.infer(clima, ["nadar"]), /no es un símbolo/);
  const imposible = { ...clima, B: [[1, 0, 0], [1, 0, 0]] };
  assert.throws(() => HMM.infer(imposible, ["comprar"]), /imposible/);
});
