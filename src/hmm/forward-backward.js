/**
 * @file Algoritmo Forward-Backward para Modelos Ocultos de Markov (HMM).
 *
 * Resuelve el problema de EVALUACIÓN:
 *   - ¿Qué tan probable es una secuencia de observaciones, dado el modelo?  → P(O | λ)
 *   - ¿Qué tan probable es cada estado oculto en cada instante?             → γ_t(i)
 *
 * Usa escalamiento (Rabiner, 1989) para que las probabilidades no se vuelvan
 * cero en secuencias largas.
 *
 * Funciona en el navegador (queda disponible como `window.HMM`) y en Node
 * (`require("./forward-backward.js")`).
 *
 * @author Sebastián Rendon Silva
 */
(function (root) {
  "use strict";

  /**
   * Modelo Oculto de Markov. Lo comparten `infer`, `decode` y `learn`.
   *
   * @typedef {Object} HMMModel
   * @property {"hmm"}      [type]   Tipo de modelo (para el archivo JSON).
   * @property {string[]}   states   Nombres de los N estados ocultos.
   * @property {string[]}   symbols  Nombres de los M símbolos observables.
   * @property {number[]}   pi       Probabilidad inicial: pi[i] = P(q_1 = i). Largo N.
   * @property {number[][]} A        Transición: A[i][j] = P(q_{t+1} = j | q_t = i). N × N.
   * @property {number[][]} B        Emisión:    B[i][k] = P(o_t = k | q_t = i). N × M.
   */

  /**
   * Resultado de `infer`.
   *
   * @typedef {Object} InferResult
   * @property {number}       likelihood     P(O | λ). Puede ser 0 por redondeo si la secuencia es muy larga; usar logLikelihood.
   * @property {number}       logLikelihood  ln P(O | λ). Siempre confiable.
   * @property {number[][]}   alpha          α escalada: alpha[t][i] = P(q_t = i | o_1..o_t). Cada fila suma 1.
   * @property {number[][]}   beta           β escalada (útil para Baum-Welch).
   * @property {number[]}     scale          scale[t] = P(o_t | o_1..o_{t-1}). El producto de todas es P(O | λ).
   * @property {number[][]}   gamma          gamma[t][i] = P(q_t = i | O, λ). Cada fila suma 1.
   * @property {number[][][]} xi             xi[t][i][j] = P(q_t = i, q_{t+1} = j | O, λ). Largo T − 1.
   * @property {number[]}     observations   Las observaciones convertidas a índices de símbolo.
   */

  /** Tolerancia para revisar que una fila de probabilidades sume 1. */
  const TOL = 1e-6;

  /**
   * Revisa que el modelo tenga la forma y los valores correctos.
   * Lanza un Error con un mensaje claro si algo está mal.
   *
   * @param {HMMModel} model
   * @throws {Error} Si el modelo no es válido.
   */
  function validateModel(model) {
    if (!model || typeof model !== "object") throw new Error("El modelo HMM no existe o no es un objeto.");
    const { states, symbols, pi, A, B } = model;
    if (!Array.isArray(states) || states.length < 1) throw new Error("El modelo debe tener al menos un estado oculto.");
    if (!Array.isArray(symbols) || symbols.length < 1) throw new Error("El modelo debe tener al menos un símbolo observable.");
    if (new Set(states).size !== states.length) throw new Error("Hay estados ocultos repetidos.");
    if (new Set(symbols).size !== symbols.length) throw new Error("Hay símbolos repetidos.");
    const N = states.length;
    const M = symbols.length;

    checkRow(pi, N, "π (probabilidad inicial)");
    if (!Array.isArray(A) || A.length !== N) throw new Error(`A debe tener ${N} filas (una por estado).`);
    A.forEach((row, i) => checkRow(row, N, `A, fila "${states[i]}"`));
    if (!Array.isArray(B) || B.length !== N) throw new Error(`B debe tener ${N} filas (una por estado).`);
    B.forEach((row, i) => checkRow(row, M, `B, fila "${states[i]}"`));
  }

  /**
   * Revisa que una fila tenga el largo esperado, valores entre 0 y 1, y que sume 1.
   *
   * @param {number[]} row
   * @param {number}   length  Largo esperado.
   * @param {string}   name    Nombre para el mensaje de error.
   */
  function checkRow(row, length, name) {
    if (!Array.isArray(row) || row.length !== length) throw new Error(`${name} debe tener ${length} valores.`);
    let sum = 0;
    for (const p of row) {
      if (typeof p !== "number" || !Number.isFinite(p) || p < 0 || p > 1) {
        throw new Error(`${name} tiene un valor fuera de [0, 1]: ${p}.`);
      }
      sum += p;
    }
    if (Math.abs(sum - 1) > TOL) throw new Error(`${name} suma ${sum.toFixed(6)}, pero debe sumar 1.`);
  }

  /**
   * Convierte las observaciones a índices de símbolo.
   * Acepta nombres ("caminar") o índices (0, 1, ...), incluso mezclados.
   *
   * @param {HMMModel}              model
   * @param {(string|number)[]}     observations
   * @returns {number[]} Índices de símbolo.
   * @throws {Error} Si la secuencia está vacía o tiene un símbolo desconocido.
   */
  function toIndices(model, observations) {
    if (!Array.isArray(observations) || observations.length === 0) {
      throw new Error("Debe haber al menos una observación.");
    }
    const M = model.symbols.length;
    return observations.map((o, t) => {
      if (typeof o === "number") {
        if (!Number.isInteger(o) || o < 0 || o >= M) throw new Error(`La observación ${t + 1} (${o}) no es un índice de símbolo válido.`);
        return o;
      }
      const k = model.symbols.indexOf(o);
      if (k === -1) throw new Error(`La observación ${t + 1} ("${o}") no es un símbolo del modelo.`);
      return k;
    });
  }

  /**
   * Algoritmo Forward-Backward (problema de EVALUACIÓN).
   *
   * Pasos:
   *  1. Forward:  α_t(i) = P(o_1..o_t, q_t = i). Se normaliza cada paso y se
   *     guarda el factor en scale[t]; así ln P(O|λ) = Σ ln scale[t].
   *  2. Backward: β_t(i) = P(o_{t+1}..o_T | q_t = i), escalada con los mismos factores.
   *  3. γ_t(i) = α_t(i)·β_t(i)  (probabilidad de cada estado en cada instante).
   *  4. ξ_t(i,j) = α_t(i)·A[i][j]·B[j][o_{t+1}]·β_{t+1}(j) / scale[t+1]  (la usa Baum-Welch).
   *
   * Costo: O(T · N²). No prueba todas las secuencias de estados.
   *
   * @param {HMMModel}          model         Modelo HMM.
   * @param {(string|number)[]} observations  Secuencia observada (nombres o índices de símbolo).
   * @returns {InferResult}
   * @throws {Error} Si el modelo o las observaciones no son válidos, o si la secuencia es imposible (P = 0).
   *
   * @example
   * const r = HMM.infer(modelo, ["caminar", "comprar", "limpiar"]);
   * r.likelihood;   // P(O | λ)
   * r.gamma[0];     // probabilidad de cada estado en el instante 1
   */
  function infer(model, observations) {
    validateModel(model);
    const obs = toIndices(model, observations);
    const { pi, A, B } = model;
    const N = model.states.length;
    const T = obs.length;

    // ---- 1. Forward (con escalamiento) ----
    const alpha = [];
    const scale = [];
    for (let t = 0; t < T; t++) {
      const row = new Array(N);
      for (let j = 0; j < N; j++) {
        let s;
        if (t === 0) {
          s = pi[j];
        } else {
          s = 0;
          for (let i = 0; i < N; i++) s += alpha[t - 1][i] * A[i][j];
        }
        row[j] = s * B[j][obs[t]];
      }
      const c = row.reduce((a, b) => a + b, 0);
      if (c === 0) {
        throw new Error(`La secuencia es imposible para este modelo: la observación ${t + 1} tiene probabilidad 0.`);
      }
      for (let j = 0; j < N; j++) row[j] /= c;
      alpha.push(row);
      scale.push(c);
    }

    // ---- 2. Backward (escalada con los mismos factores) ----
    const beta = new Array(T);
    beta[T - 1] = new Array(N).fill(1);
    for (let t = T - 2; t >= 0; t--) {
      const row = new Array(N);
      for (let i = 0; i < N; i++) {
        let s = 0;
        for (let j = 0; j < N; j++) s += A[i][j] * B[j][obs[t + 1]] * beta[t + 1][j];
        row[i] = s / scale[t + 1];
      }
      beta[t] = row;
    }

    // ---- 3. Gamma ----
    const gamma = alpha.map((row, t) => {
      const g = row.map((a, i) => a * beta[t][i]);
      const s = g.reduce((x, y) => x + y, 0); // ya es ~1; se normaliza por redondeo
      return g.map((v) => v / s);
    });

    // ---- 4. Xi ----
    const xi = [];
    for (let t = 0; t < T - 1; t++) {
      const m = [];
      for (let i = 0; i < N; i++) {
        const r = new Array(N);
        for (let j = 0; j < N; j++) {
          r[j] = (alpha[t][i] * A[i][j] * B[j][obs[t + 1]] * beta[t + 1][j]) / scale[t + 1];
        }
        m.push(r);
      }
      xi.push(m);
    }

    const logLikelihood = scale.reduce((s, c) => s + Math.log(c), 0);
    return {
      likelihood: Math.exp(logLikelihood),
      logLikelihood,
      alpha,
      beta,
      scale,
      gamma,
      xi,
      observations: obs,
    };
  }

  /**
   * Cálculo de referencia por FUERZA BRUTA: suma P(O, Q | λ) sobre TODAS las
   * N^T secuencias de estados Q. Sirve solo para verificar `infer` en ejemplos
   * chicos (crece exponencialmente).
   *
   * @param {HMMModel}          model
   * @param {(string|number)[]} observations
   * @returns {{ likelihood: number, gamma: number[][] }}
   * @throws {Error} Si hay más de 2,000,000 de secuencias que revisar.
   */
  function bruteForce(model, observations) {
    validateModel(model);
    const obs = toIndices(model, observations);
    const N = model.states.length;
    const T = obs.length;
    if (Math.pow(N, T) > 2e6) throw new Error("Demasiadas secuencias para la fuerza bruta; use un ejemplo más chico.");

    const gammaSum = Array.from({ length: T }, () => new Array(N).fill(0));
    let total = 0;
    const q = new Array(T).fill(0);
    for (;;) {
      let p = model.pi[q[0]] * model.B[q[0]][obs[0]];
      for (let t = 1; t < T; t++) p *= model.A[q[t - 1]][q[t]] * model.B[q[t]][obs[t]];
      total += p;
      for (let t = 0; t < T; t++) gammaSum[t][q[t]] += p;
      // siguiente secuencia (contador en base N)
      let t = T - 1;
      while (t >= 0 && ++q[t] === N) q[t--] = 0;
      if (t < 0) break;
    }
    return { likelihood: total, gamma: gammaSum.map((r) => r.map((v) => v / total)) };
  }

  const api = { infer, bruteForce, validateModel, toIndices };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.HMM = Object.assign(root.HMM || {}, api);
})(typeof globalThis !== "undefined" ? globalThis : this);
