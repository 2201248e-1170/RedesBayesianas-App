/**
 * @file Algoritmo de Viterbi para Modelos Ocultos de Markov (HMM).
 *
 * Resuelve el problema de DECODIFICACIÓN:
 *   ¿Cuál es la secuencia de estados ocultos más probable, dadas las observaciones?
 *   Q* = argmax_Q P(Q | O, λ)
 *
 * Es igual que Forward, pero en lugar de SUMAR las formas de llegar a cada estado,
 * se queda con la MEJOR (máximo) y recuerda de dónde vino (backpointer).
 * Trabaja con logaritmos para que el resultado no se vuelva 0 en secuencias largas.
 *
 * Usa HMM.validateModel y HMM.toIndices de forward-backward.js, por lo que en
 * index.html debe cargarse DESPUÉS de ese archivo.
 *
 * @author Sebastián Rendon Silva
 */
(function (root) {
  "use strict";
  if (typeof module !== "undefined" && module.exports && !(root.HMM && root.HMM.toIndices)) {
    require("./forward-backward.js");
  }
  const HMM = (root.HMM = root.HMM || {});

  /**
   * Resultado de `decode`.
   *
   * @typedef {Object} DecodeResult
   * @property {string[]}   path            Secuencia de estados más probable, con nombres.
   * @property {number[]}   pathIndices     La misma secuencia, como índices de estado.
   * @property {number}     logProbability  ln P(Q*, O | λ): logaritmo de la probabilidad conjunta del mejor camino.
   * @property {number}     probability     P(Q*, O | λ). Puede ser 0 por redondeo en secuencias muy largas; usar logProbability.
   * @property {number[][]} delta           delta[t][i] = ln de la probabilidad del mejor camino que termina en el estado i en el instante t.
   * @property {number[][]} backpointer     backpointer[t][i] = estado anterior en ese mejor camino (−1 en t = 0).
   * @property {number[]}   observations    Las observaciones convertidas a índices de símbolo.
   */

  /** ln(x), con ln(0) = −∞ (sin advertencias ni NaN). */
  const ln = (x) => (x > 0 ? Math.log(x) : -Infinity);

  /**
   * Algoritmo de Viterbi (problema de DECODIFICACIÓN).
   *
   * Pasos:
   *  1. Inicio:  δ_1(i) = ln π_i + ln b_i(o_1)
   *  2. Paso:    δ_t(j) = max_i [ δ_{t−1}(i) + ln a_ij ] + ln b_j(o_t),  ψ_t(j) = el i que da ese máximo
   *  3. Final:   el mejor último estado es argmax_i δ_T(i)
   *  4. Regreso: se sigue ψ de atrás hacia adelante para reconstruir el camino.
   *
   * Costo: O(T · N²). No prueba las N^T secuencias posibles.
   * Si dos caminos empatan, se elige el de estado con índice menor.
   *
   * @param {Object}            model         Modelo HMM (states, symbols, pi, A, B).
   * @param {(string|number)[]} observations  Secuencia observada (nombres o índices de símbolo).
   * @returns {DecodeResult}
   * @throws {Error} Si el modelo o las observaciones no son válidos, o si la secuencia es imposible.
   *
   * @example
   * const r = HMM.decode(modelo, ["caminar", "comprar", "limpiar"]);
   * r.path;         // ["Soleado", "Lluvioso", "Lluvioso"]
   * r.probability;  // probabilidad de ese camino junto con las observaciones
   */
  function decode(model, observations) {
    HMM.validateModel(model);
    const obs = HMM.toIndices(model, observations);
    const N = model.states.length;
    const T = obs.length;
    const logA = model.A.map((row) => row.map(ln));
    const logB = model.B.map((row) => row.map(ln));

    // ---- 1. Inicio ----
    const delta = [model.pi.map((p, i) => ln(p) + logB[i][obs[0]])];
    const backpointer = [new Array(N).fill(-1)];

    // ---- 2. Paso: quedarse con el mejor camino a cada estado ----
    for (let t = 1; t < T; t++) {
      const row = new Array(N);
      const back = new Array(N);
      for (let j = 0; j < N; j++) {
        let best = -Infinity;
        let arg = 0;
        for (let i = 0; i < N; i++) {
          const v = delta[t - 1][i] + logA[i][j];
          if (v > best) {
            best = v;
            arg = i;
          }
        }
        row[j] = best + logB[j][obs[t]];
        back[j] = arg;
      }
      delta.push(row);
      backpointer.push(back);
    }

    // ---- 3. Mejor último estado ----
    let last = 0;
    for (let i = 1; i < N; i++) if (delta[T - 1][i] > delta[T - 1][last]) last = i;
    const logProbability = delta[T - 1][last];
    if (logProbability === -Infinity) {
      throw new Error("La secuencia es imposible para este modelo: ningún camino de estados la puede producir.");
    }

    // ---- 4. Regreso por los backpointers ----
    const pathIndices = new Array(T);
    pathIndices[T - 1] = last;
    for (let t = T - 1; t > 0; t--) pathIndices[t - 1] = backpointer[t][pathIndices[t]];

    return {
      path: pathIndices.map((i) => model.states[i]),
      pathIndices,
      logProbability,
      probability: Math.exp(logProbability),
      delta,
      backpointer,
      observations: obs,
    };
  }

  /**
   * Cálculo de referencia por FUERZA BRUTA: prueba TODAS las N^T secuencias de
   * estados y regresa la de mayor P(Q, O | λ). Solo para verificar `decode` en
   * ejemplos chicos.
   *
   * @param {Object}            model
   * @param {(string|number)[]} observations
   * @returns {{ pathIndices: number[], probability: number, ties: number }}  ties = cuántos caminos empatan con el mejor.
   * @throws {Error} Si hay más de 2,000,000 de secuencias que revisar.
   */
  function bruteForceDecode(model, observations) {
    HMM.validateModel(model);
    const obs = HMM.toIndices(model, observations);
    const N = model.states.length;
    const T = obs.length;
    if (Math.pow(N, T) > 2e6) throw new Error("Demasiadas secuencias para la fuerza bruta; use un ejemplo más chico.");
    let best = -1;
    let bestQ = null;
    let ties = 0;
    const q = new Array(T).fill(0);
    for (;;) {
      let p = model.pi[q[0]] * model.B[q[0]][obs[0]];
      for (let t = 1; t < T; t++) p *= model.A[q[t - 1]][q[t]] * model.B[q[t]][obs[t]];
      if (p > best * (1 + 1e-12)) {
        best = p;
        bestQ = q.slice();
        ties = 1;
      } else if (Math.abs(p - best) <= best * 1e-12) ties++;
      let t = T - 1;
      while (t >= 0 && ++q[t] === N) q[t--] = 0;
      if (t < 0) break;
    }
    return { pathIndices: bestQ, probability: best, ties };
  }

  HMM.decode = decode;
  HMM.bruteForceDecode = bruteForceDecode;
  if (typeof module !== "undefined" && module.exports) module.exports = HMM;
})(typeof globalThis !== "undefined" ? globalThis : this);
