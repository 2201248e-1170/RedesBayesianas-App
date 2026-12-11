/**
 * @fileoverview Pruebas unitarias para Baum-Welch (HMM.learn).
 * Ejecutar desde la terminal con:
 *   node --test tests/baum-welch.test.js
 */

// Módulos nativos de Node.js para pruebas, aserciones y lectura de archivos
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Carga los 3 módulos de HMM en el objeto global HMM (simula el orden de <script> en index.html)
const HMM = require("../src/hmm/forward-backward.js");
require("../src/hmm/hmm-io.js");
require("../src/hmm/baum-welch.js");
const H = globalThis.HMM; // Contiene infer, toIndices, validateHMM, learn, etc.

// =========================================================================
// 1. DATOS DE PRUEBA Y FUNCIÓN DE REFERENCIA
// =========================================================================

// [AJUSTABLE] Carga el modelo base del ejemplo del clima; pueden apuntar a otro JSON en ejemplos/
const clima = JSON.parse(fs.readFileSync(path.join(__dirname, "../ejemplos/hmm-clima.json"), "utf8"));

// [AJUSTABLE] Secuencia de observaciones usada para entrenar y validar las pruebas
const obs = [
  "caminar", "comprar", "limpiar", "limpiar", "comprar", "caminar",
  "caminar", "limpiar", "comprar", "comprar", "limpiar", "caminar"
];

/**
 * Calcula manualmente una sola iteración de Baum-Welch usando gamma y xi de HMM.infer.
 * Sirve como referencia independiente para comprobar que la matemática de H.learn es exacta.
 */
function unaVueltaDeReferencia(model, o) {
  const r = HMM.infer(model, o);
  const N = model.states.length;
  const M = model.symbols.length;
  const T = o.length;

  // Recalcula matriz de transición A sumando transiciones esperadas xi / visitas esperadas gamma
  const A = [...Array(N)].map((_, i) => [...Array(N)].map((_, j) => {
    let num = 0, den = 0;
    for (let t = 0; t < T - 1; t++) {
      num += r.xi[t][i][j];
      den += r.gamma[t][i];
    }
    return num / den;
  }));

  // Recalcula matriz de emisión B sumando visitas donde ocurrió el símbolo k / visitas totales en estado i
  const B = [...Array(N)].map((_, i) => [...Array(M)].map((_, k) => {
    let num = 0, den = 0;
    for (let t = 0; t < T; t++) {
      den += r.gamma[t][i];
      if (r.observations[t] === k) num += r.gamma[t][i];
    }
    return num / den;
  }));

  return { pi: r.gamma[0], A, B };
}

// Calcula la diferencia máxima elemento por elemento entre dos vectores o matrices
const dif = (x, y) => Math.max(...x.flat().map((v, i) => Math.abs(v - y.flat()[i])));

// =========================================================================
// 2. BATERÍA DE PRUEBAS UNITARIAS
// =========================================================================

test("una vuelta coincide con la referencia calculada con infer", () => {
  const ref = unaVueltaDeReferencia(clima, obs);
  // Ejecuta exactamente 1 vuelta (tolerance: -1 evita que se detenga antes)
  const m = H.learn(clima, obs, { maxIterations: 1, tolerance: -1 }).model;

  // Verifica que pi, A y B coincidan con precisión de punto flotante (< 1e-12)
  assert.ok(dif(ref.pi, m.pi) < 1e-12);
  assert.ok(dif(ref.A, m.A) < 1e-12);
  assert.ok(dif(ref.B, m.B) < 1e-12);
});

test("la verosimilitud nunca baja entre vueltas y converge", () => {
  // [AJUSTABLE] maxIterations: 300 da margen extra para asegurar convergencia del ejemplo del clima
  const r = H.learn(clima, obs, { maxIterations: 300 });
  const h = r.logLikelihoodHistory;

  // Propiedad matemática clave de EM: log-verosimilitud debe ser monótona no decreciente
  for (let i = 1; i < h.length; i++) {
    assert.ok(h[i] >= h[i - 1] - 1e-9, `bajó en la vuelta ${i}`);
  }
  assert.ok(r.converged);
  assert.ok(h.at(-1) > h[0]);
});

test("el modelo aprendido es válido, se guarda y lo acepta infer", () => {
  const r = H.learn(clima, obs, { maxIterations: 300 });

  // Verifica compatibilidad completa con hmm-io.js (validación y guardado/carga JSON)
  assert.deepEqual(H.validateHMM(r.model).errors, []);
  assert.notEqual(H.loadHMM(H.serializeHMM(r.model)).model, null);

  // Verifica que la verosimilitud final coincida con la que calcula forward-backward.js
  assert.ok(Math.abs(HMM.infer(r.model, obs).logLikelihood - r.logLikelihoodHistory.at(-1)) < 1e-6);
});

test("no modifica el modelo de entrada", () => {
  const copia = JSON.parse(JSON.stringify(clima));
  H.learn(clima, obs, { maxIterations: 20 });

  // Asegura inmutabilidad: el modelo original no debe alterarse durante el entrenamiento
  assert.deepEqual(clima, copia);
});

test("sin modelo inicial genera uno aleatorio y sí aprende", () => {
  // [AJUSTABLE] Pueden cambiar los nombres de estados en `states` si prueban otro escenario
  const r = H.learn(null, obs, { states: ["Lluvioso", "Soleado"], maxIterations: 300 });

  assert.deepEqual(H.validateHMM(r.model).errors, []);
  assert.deepEqual(r.model.states, ["Lluvioso", "Soleado"]);
  assert.ok(r.logLikelihoodHistory.at(-1) > r.logLikelihoodHistory[0]);
});

test("un modelo uniforme se queda atorado (por eso se usa uno aleatorio)", () => {
  // Demuestra por qué inicializar todo en 0.5 / 0.333 es un punto silla donde A no cambia
  const uniforme = {
    ...clima,
    pi: [0.5, 0.5],
    A: [[0.5, 0.5], [0.5, 0.5]],
    B: [[1 / 3, 1 / 3, 1 / 3], [1 / 3, 1 / 3, 1 / 3]]
  };
  const r = H.learn(uniforme, obs, { maxIterations: 50 });
  assert.ok(dif(r.model.A, uniforme.A) < 1e-12);
});

test("errores claros: secuencia imposible y símbolo desconocido", () => {
  // Si B tiene probabilidad 0 para "comprar" en todos los estados, debe lanzar error con "imposible"
  assert.throws(() => H.learn({ ...clima, B: [[1, 0, 0], [1, 0, 0]] }, ["comprar"]), /imposible/);

  // Si se pasa un símbolo inexistente ("nadar"), debe lanzar error con "no es un símbolo"
  assert.throws(() => H.learn(clima, ["nadar"]), /no es un símbolo/);
});