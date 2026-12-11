/**
 * @fileoverview Problema 3 de HMM: Aprendizaje de parámetros con Baum-Welch (EM).
 * Compatible con navegador (<script>, namespace global HMM) y Node.js (CommonJS).
 */

(function (root) {
  "use strict";

  // Conecta con el objeto global HMM compartido con forward-backward.js y hmm-io.js
  const HMM = (root.HMM = root.HMM || {});

  /**
   * @typedef {Object} HMMModel
   * @property {string} [type="hmm"] - Etiqueta fija para validación en hmm-io.js.
   * @property {string[]} [states] - Nombres de los estados ocultos (N).
   * @property {string[]} [symbols] - Nombres de los símbolos observables (M).
   * @property {number[]} pi - Probabilidades iniciales de tamaño N.
   * @property {number[][]} A - Matriz de transición (N x N).
   * @property {number[][]} B - Matriz de emisión (N x M).
   */

  /**
   * @typedef {Object} BaumWelchOptions
   * @property {number} [maxIterations=200] - Límite de vueltas de entrenamiento.
   * @property {number} [tolerance=1e-6] - Cambio mínimo en verosimilitud para detenerse.
   * @property {string[]} [states] - Nombres de estados si se inicia sin modelo.
   * @property {string[]} [symbols] - Nombres de símbolos si se inicia sin modelo.
   * @property {number} [numStates] - Cantidad de estados si no se dan nombres.
   * @property {number} [numSymbols] - Cantidad de símbolos si no se dan nombres.
   */

  /**
   * @typedef {Object} BaumWelchResult
   * @property {HMMModel} model - Modelo HMM entrenado y listo para guardar o inferir.
   * @property {number[]} logLikelihoodHistory - Historial de verosimilitud por vuelta.
   * @property {number} iterations - Total de vueltas ejecutadas.
   * @property {boolean} converged - true si se detuvo por tolerancia; false si llegó al límite.
   */

  // =========================================================================
  // 1. UTILIDADES DE PROBABILIDAD E INICIALIZACIÓN
  // =========================================================================

  /**
   * Divide cada elemento entre la suma total para asegurar que el vector sume 1.
   */
  function normalizeVector(values) {
    const sum = values.reduce((acc, val) => acc + (Number.isFinite(val) && val > 0 ? val : 0), 0);
    if (sum <= 0) {
      const uniform = 1 / values.length;
      return values.map(() => uniform);
    }
    return values.map((val) => {
      const safe = Number.isFinite(val) && val > 0 ? val : 0;
      return safe / sum;
    });
  }

  /**
   * Normaliza fila por fila para que las matrices A y B sigan siendo estocásticas.
   */
  function normalizeMatrixRows(matrix) {
    return matrix.map((row) => normalizeVector(row));
  }

  /**
   * Genera probabilidades aleatorias no uniformes para romper la simetría inicial.
   */
  function randomStochasticVector(length) {
    // [AJUSTABLE] El "+ 0.1" evita probabilidades iniciales pegadas a cero.
    // Si quieren más variabilidad aleatoria, pueden bajarlo a "+ 0.01".
    const raw = Array.from({ length }, () => Math.random() + 0.1);
    return normalizeVector(raw);
  }

  /**
   * Construye un modelo inicial aleatorio cuando el usuario solo entrega observaciones.
   * (Un modelo uniforme 0.5 se queda estancado en Baum-Welch).
   */
  function createRandomModel({ states, symbols, numStates, numSymbols } = {}) {
    const N = Array.isArray(states) && states.length > 0 ? states.length : numStates;
    const M = Array.isArray(symbols) && symbols.length > 0 ? symbols.length : numSymbols;

    if (!Number.isInteger(N) || N <= 0) {
      throw new Error("Para generar un modelo aleatorio se requieren 'states' o 'numStates' válido.");
    }
    if (!Number.isInteger(M) || M <= 0) {
      throw new Error("Para generar un modelo aleatorio se requieren 'symbols' o 'numSymbols' válido.");
    }

    // Si no pasan nombres, asigna etiquetas genéricas S0, S1... y O0, O1...
    const resolvedStates =
      Array.isArray(states) && states.length === N
        ? [...states]
        : Array.from({ length: N }, (_, i) => `S${i}`);

    const resolvedSymbols =
      Array.isArray(symbols) && symbols.length === M
        ? [...symbols]
        : Array.from({ length: M }, (_, k) => `O${k}`);

    return {
      type: "hmm",
      states: resolvedStates,
      symbols: resolvedSymbols,
      pi: randomStochasticVector(N),
      A: Array.from({ length: N }, () => randomStochasticVector(N)),
      B: Array.from({ length: N }, () => randomStochasticVector(M)),
    };
  }

  // =========================================================================
  // 2. PREPARACIÓN Y VALIDACIÓN DE ENTRADAS
  // =========================================================================

  /**
   * Traduce palabras ("caminar") a índices numéricos (0) usando forward-backward.js.
   */
  function resolveSequenceIndices(model, seq) {
    if (!Array.isArray(seq) || seq.length === 0) {
      throw new Error("La secuencia de observaciones no puede estar vacía.");
    }
    if (typeof seq[0] === "number") return seq;

    // Usa el conversor oficial del equipo si está cargado
    if (typeof HMM.toIndices === "function") {
      return HMM.toIndices(model, seq);
    }

    // Respaldo en caso de probar este archivo de forma aislada
    if (!Array.isArray(model.symbols)) {
      throw new Error("El modelo debe incluir 'symbols' para convertir nombres de observaciones a índices.");
    }
    return seq.map((obsName) => {
      const idx = model.symbols.indexOf(obsName);
      if (idx === -1) {
        throw new Error(`"${obsName}" no es un símbolo válido en model.symbols.`);
      }
      return idx;
    });
  }

  /**
   * Revisa dimensiones de pi, A, B y que las observaciones existan dentro del rango M.
   */
  function validateHMMInputs(model, sequences) {
    if (!model || !Array.isArray(model.pi) || !Array.isArray(model.A) || !Array.isArray(model.B)) {
      throw new Error("El modelo HMM debe contener los arreglos 'pi', 'A' y 'B'.");
    }

    const numStates = model.pi.length;
    if (numStates === 0) {
      throw new Error("El vector de probabilidades iniciales 'pi' no puede estar vacío.");
    }

    if (model.A.length !== numStates || model.A.some((row) => !Array.isArray(row) || row.length !== numStates)) {
      throw new Error(`La matriz de transición 'A' debe tener dimensiones ${numStates}x${numStates}.`);
    }

    if (model.B.length !== numStates || !Array.isArray(model.B[0]) || model.B[0].length === 0) {
      throw new Error("La matriz de emisión 'B' debe tener N filas (estados) y al menos 1 columna (símbolos).");
    }

    const numObsSymbols = model.B[0].length;
    if (model.B.some((row) => !Array.isArray(row) || row.length !== numObsSymbols)) {
      throw new Error(`Todas las filas de 'B' deben tener exactamente ${numObsSymbols} columnas.`);
    }

    if (!Array.isArray(sequences) || sequences.length === 0) {
      throw new Error("Se requiere al menos una secuencia de observaciones para entrenar con Baum-Welch.");
    }

    for (let s = 0; s < sequences.length; s++) {
      const seq = sequences[s];
      if (!Array.isArray(seq) || seq.length === 0) {
        throw new Error(`La secuencia en el índice ${s} está vacía o no es un arreglo.`);
      }
      for (let t = 0; t < seq.length; t++) {
        const obs = seq[t];
        if (!Number.isInteger(obs) || obs < 0 || obs >= numObsSymbols) {
          throw new Error(
            `Observación inválida (${obs}) en secuencia ${s}, paso t=${t}. Debe ser entero entre 0 y ${numObsSymbols - 1}.`
          );
        }
      }
    }

    return { numStates, numObsSymbols };
  }

  // =========================================================================
  // 3. PASO E (EXPECTATION): FORWARD Y BACKWARD ESCALADOS
  // =========================================================================

  /**
   * Calcula alpha escalado (probabilidad acumulada hacia adelante) y factores c_t.
   * El escalado evita que los números se vuelvan 0 en secuencias largas (underflow).
   */
  function forwardScaled(obsSeq, pi, A, B) {
    const T = obsSeq.length;
    const N = pi.length;
    const alphaScaled = Array.from({ length: T }, () => new Array(N).fill(0));
    const scales = new Array(T).fill(0);

    // Tiempo inicial t = 0
    let c0 = 0;
    for (let i = 0; i < N; i++) {
      const val = pi[i] * B[i][obsSeq[0]];
      alphaScaled[0][i] = val;
      c0 += val;
    }

    // Si c0 es 0, el modelo no puede producir el primer símbolo
    if (c0 <= 0 || !Number.isFinite(c0)) {
      throw new Error(
        "Secuencia imposible bajo el modelo actual (probabilidad 0 en t=0). Revisa las matrices pi y B."
      );
    }

    scales[0] = c0;
    for (let i = 0; i < N; i++) alphaScaled[0][i] /= c0;

    // Pasos siguientes t = 1 hasta T-1
    for (let t = 1; t < T; t++) {
      const obsSymbol = obsSeq[t];
      let ct = 0;

      for (let j = 0; j < N; j++) {
        let sumPrev = 0;
        for (let i = 0; i < N; i++) {
          sumPrev += alphaScaled[t - 1][i] * A[i][j];
        }
        const val = sumPrev * B[j][obsSymbol];
        alphaScaled[t][j] = val;
        ct += val;
      }

      if (ct <= 0 || !Number.isFinite(ct)) {
        throw new Error(
          `Secuencia imposible bajo el modelo actual (probabilidad 0 en t=${t}). Ningún estado puede emitir la observación.`
        );
      }

      scales[t] = ct;
      for (let j = 0; j < N; j++) alphaScaled[t][j] /= ct;
    }

    // La suma de log(c_t) equivale a log P(Observaciones | Modelo)
    const logLikelihood = scales.reduce((acc, c) => acc + Math.log(c), 0);

    return { alphaScaled, scales, logLikelihood };
  }

  /**
   * Calcula beta escalado (probabilidad hacia atrás desde el final hasta t=0)
   * reutilizando los mismos factores de escala c_t de forwardScaled.
   */
  function backwardScaled(obsSeq, A, B, scales) {
    const T = obsSeq.length;
    const N = A.length;
    const betaScaled = Array.from({ length: T }, () => new Array(N).fill(0));

    // Caso base en el último instante t = T-1
    const lastScale = scales[T - 1];
    for (let i = 0; i < N; i++) {
      betaScaled[T - 1][i] = 1 / lastScale;
    }

    // Retroceso desde T-2 hasta 0
    for (let t = T - 2; t >= 0; t--) {
      const nextObs = obsSeq[t + 1];
      const ct = scales[t];

      for (let i = 0; i < N; i++) {
        let sumNext = 0;
        for (let j = 0; j < N; j++) {
          sumNext += A[i][j] * B[j][nextObs] * betaScaled[t + 1][j];
        }
        betaScaled[t][i] = sumNext / ct;
      }
    }

    return betaScaled;
  }

  // =========================================================================
  // 4. ALGORITMO PRINCIPAL: BAUM-WELCH (CICLO EM)
  // =========================================================================

  /**
   * Entrena un HMM ajustando pi, A y B para maximizar la probabilidad de las observaciones.
   */
  function runBaumWelch(initialModel, observationsInput, options = {}) {
    // [AJUSTABLE] Valores por defecto si la interfaz no los envía en `options`:
    // - maxIterations: sube a 500 o 1000 si entrenan modelos grandes con muchos estados.
    // - tolerance: hazlo más chico (ej. 1e-8) para mayor precisión o más grande (1e-4) para rapidez.
    const { maxIterations = 200, tolerance = 1e-6 } = options;

    if (!Array.isArray(observationsInput) || observationsInput.length === 0) {
      throw new Error("Se requiere al menos una secuencia de observaciones para entrenar.");
    }

    // Permite recibir una sola secuencia ["a","b"] o varias [["a","b"], ["b","a"]]
    const rawSequences = Array.isArray(observationsInput[0])
      ? observationsInput
      : [observationsInput];

    // Si initialModel es null, crea un modelo aleatorio usando los estados pedidos
    let workingModel = initialModel;
    if (!workingModel) {
      const inferredSymbols =
        options.symbols ||
        (typeof rawSequences[0][0] === "string"
          ? Array.from(new Set(rawSequences.flat()))
          : undefined);

      // [AJUSTABLE] numStates: 2 es la cantidad de estados ocultos por defecto si no pasan `options.states`
      workingModel = createRandomModel({
        states: options.states,
        symbols: inferredSymbols,
        numStates: options.numStates || 2,
        numSymbols: options.numSymbols,
      });
    }

    const sequences = rawSequences.map((seq) => resolveSequenceIndices(workingModel, seq));
    const { numStates: N, numObsSymbols: M } = validateHMMInputs(workingModel, sequences);

    // Copias locales para no alterar el objeto original recibido por parámetro
    let pi = normalizeVector(workingModel.pi);
    let A = normalizeMatrixRows(workingModel.A);
    let B = normalizeMatrixRows(workingModel.B);

    const logLikelihoodHistory = [];
    let prevLogLikelihood = -Infinity;
    let converged = false;
    let executedIterations = 0;

    // Bucle principal de Expectation-Maximization (EM)
    for (let iter = 0; iter < maxIterations; iter++) {
      executedIterations = iter + 1;

      // Acumuladores esperados para recalcular pi, A y B al final de la vuelta
      const piNumerator = new Array(N).fill(0);
      const aNumerator = Array.from({ length: N }, () => new Array(N).fill(0));
      const aDenominator = new Array(N).fill(0);
      const bNumerator = Array.from({ length: N }, () => new Array(M).fill(0));
      const bDenominator = new Array(N).fill(0);

      let totalLogLikelihood = 0;

      for (let s = 0; s < sequences.length; s++) {
        const seq = sequences[s];
        const T = seq.length;

        // --- PASO E: Calcular probabilidades de estados ocultos ---
        const { alphaScaled, scales, logLikelihood } = forwardScaled(seq, pi, A, B);
        totalLogLikelihood += logLikelihood;

        // Caso especial si la secuencia solo tiene 1 observación
        if (T === 1) {
          const gamma0 = new Array(N).fill(0);
          let sumGamma0 = 0;
          for (let i = 0; i < N; i++) {
            gamma0[i] = alphaScaled[0][i] * scales[0];
            sumGamma0 += gamma0[i];
          }
          if (sumGamma0 <= 0) {
            throw new Error("Probabilidad nula al calcular gamma en secuencia de longitud 1.");
          }
          for (let i = 0; i < N; i++) {
            const g = gamma0[i] / sumGamma0;
            piNumerator[i] += g;
            bDenominator[i] += g;
            bNumerator[i][seq[0]] += g;
          }
          continue;
        }

        const betaScaled = backwardScaled(seq, A, B, scales);
        const gamma = Array.from({ length: T }, () => new Array(N).fill(0));

        // Calcular xi (probabilidad de transición i->j en t) y gamma (probabilidad de estar en i en t)
        for (let t = 0; t < T - 1; t++) {
          const nextObs = seq[t + 1];
          const xi = Array.from({ length: N }, () => new Array(N).fill(0));
          let xiSum = 0;

          for (let i = 0; i < N; i++) {
            for (let j = 0; j < N; j++) {
              const val = alphaScaled[t][i] * A[i][j] * B[j][nextObs] * betaScaled[t + 1][j];
              xi[i][j] = val;
              xiSum += val;
            }
          }

          if (xiSum <= 0) {
            throw new Error(`Secuencia imposible durante la actualización en t=${t} (xiSum = 0).`);
          }

          for (let i = 0; i < N; i++) {
            let rowGamma = 0;
            for (let j = 0; j < N; j++) {
              const normXi = xi[i][j] / xiSum;
              aNumerator[i][j] += normXi;
              rowGamma += normXi;
            }
            gamma[t][i] = rowGamma;
            aDenominator[i] += rowGamma;
            bDenominator[i] += rowGamma;
            bNumerator[i][seq[t]] += rowGamma;
          }
        }

        // Completar gamma para el último instante t = T-1
        let lastGammaSum = 0;
        const lastGammaRaw = new Array(N).fill(0);
        for (let i = 0; i < N; i++) {
          const val = alphaScaled[T - 1][i] * betaScaled[T - 1][i] * scales[T - 1];
          lastGammaRaw[i] = val;
          lastGammaSum += val;
        }

        if (lastGammaSum <= 0) {
          throw new Error(`Secuencia imposible en el último paso t=${T - 1} (gammaSum = 0).`);
        }

        for (let i = 0; i < N; i++) {
          const gLast = lastGammaRaw[i] / lastGammaSum;
          gamma[T - 1][i] = gLast;
          bDenominator[i] += gLast;
          bNumerator[i][seq[T - 1]] += gLast;
        }

        // Acumular probabilidad inicial en t = 0
        for (let i = 0; i < N; i++) {
          piNumerator[i] += gamma[0][i];
        }
      }

      logLikelihoodHistory.push(totalLogLikelihood);

      // Criterio de paro: si la mejora respecto a la vuelta anterior es menor a tolerance
      if (iter > 0 && Math.abs(totalLogLikelihood - prevLogLikelihood) <= tolerance) {
        converged = true;
        break;
      }
      prevLogLikelihood = totalLogLikelihood;

      // --- PASO M: Actualizar pi, A y B con los nuevos promedios esperados ---
      pi = normalizeVector(piNumerator);

      A = A.map((row, i) => {
        if (aDenominator[i] <= 0) return [...row];
        return normalizeVector(row.map((_, j) => aNumerator[i][j] / aDenominator[i]));
      });

      B = B.map((row, i) => {
        if (bDenominator[i] <= 0) return [...row];
        return normalizeVector(row.map((__, k) => bNumerator[i][k] / bDenominator[i]));
      });
    }

    // Empaqueta el resultado con el formato estándar esperado por hmm-io.js
    const trainedModel = {
      type: "hmm",
      states: workingModel.states
        ? [...workingModel.states]
        : Array.from({ length: N }, (_, i) => `S${i}`),
      symbols: workingModel.symbols
        ? [...workingModel.symbols]
        : Array.from({ length: M }, (_, k) => `O${k}`),
      pi,
      A,
      B,
    };

    return {
      model: trainedModel,
      logLikelihoodHistory,
      iterations: executedIterations,
      converged,
    };
  }

  // Exporta las funciones públicas al objeto global HMM
  HMM.learn = runBaumWelch;
  HMM.createRandomModel = createRandomModel;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = HMM;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);