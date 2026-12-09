/**
 * @file Validación, carga y guardado de Modelos Ocultos de Markov (HMM).
 *
 * Sigue el mismo estilo que `src/validate.js` (redes bayesianas):
 *   - las funciones devuelven TODOS los errores encontrados, no solo el primero;
 *   - los mensajes están en español y dicen qué arreglar.
 *
 * Formato documentado en docs/FORMATO.md (sección "Modelos ocultos de Markov").
 *
 *   HMM.validateHMM(model)    -> { ok, errors: [string] }
 *   HMM.loadHMM(textoJSON)    -> { model, errors }   (model = null si hay errores)
 *   HMM.serializeHMM(model)   -> string JSON
 *   HMM.detectFileType(texto) -> "bn" | "hmm" | null
 *
 * Funciona en el navegador (window.HMM) y en Node (require).
 *
 * @author Sebastián Rendon Silva
 */
(function (root) {
  "use strict";
  const HMM = (root.HMM = root.HMM || {});

  /** Mínimo y máximo de estados ocultos por modelo. */
  const MIN_STATES = 2;
  const MAX_STATES = 10;
  /** Mínimo y máximo de símbolos observables por modelo. */
  const MIN_SYMBOLS = 2;
  const MAX_SYMBOLS = 20;
  /** Tolerancia para "las probabilidades suman 1" (la misma que en redes bayesianas). */
  const TOL = 1e-6;

  const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);

  /**
   * Revisa una lista de nombres (estados o símbolos): que sea lista, que tenga
   * el tamaño permitido, que cada nombre sea texto no vacío y que no se repitan.
   *
   * @param {*}        list    Lo que venga en el archivo.
   * @param {string}   field   "states" o "symbols".
   * @param {string}   what    Nombre en español para el mensaje.
   * @param {number}   min
   * @param {number}   max
   * @param {string[]} errors  Lista donde se agregan los errores.
   * @returns {boolean} true si la lista es válida.
   */
  function checkNames(list, field, what, min, max, errors) {
    if (!Array.isArray(list)) {
      errors.push('Falta la lista "' + field + '" (' + what + ").");
      return false;
    }
    let ok = true;
    if (list.length < min || list.length > max) {
      errors.push('"' + field + '" debe tener entre ' + min + " y " + max + " " + what + " (tiene " + list.length + ").");
      ok = false;
    }
    if (list.some((x) => typeof x !== "string" || x.trim() === "")) {
      errors.push('Todos los elementos de "' + field + '" deben ser texto no vacío.');
      return false;
    }
    if (new Set(list).size !== list.length) {
      errors.push('Hay nombres repetidos en "' + field + '".');
      ok = false;
    }
    return ok;
  }

  /**
   * Revisa una fila de probabilidades: largo correcto, valores entre 0 y 1, suma 1.
   *
   * @param {*}        row
   * @param {number}   length  Largo esperado.
   * @param {string}   name    Cómo se llama la fila en el mensaje (p. ej. 'A, fila "Lluvioso"').
   * @param {string[]} errors
   */
  function checkRow(row, length, name, errors) {
    if (!Array.isArray(row)) return errors.push(name + ": debe ser una lista de " + length + " números.");
    if (row.length !== length) return errors.push(name + ": se esperaban " + length + " valores y hay " + row.length + ".");
    let sum = 0;
    let ok = true;
    row.forEach((v, k) => {
      if (typeof v !== "number" || !isFinite(v) || v < 0 || v > 1) {
        errors.push(name + ", posición " + (k + 1) + ": debe ser un número entre 0 y 1.");
        ok = false;
      } else sum += v;
    });
    if (ok && Math.abs(sum - 1) > TOL) {
      errors.push(name + ": las probabilidades suman " + +sum.toFixed(6) + " y deben sumar 1.");
    }
  }

  /**
   * Valida un modelo HMM completo y junta todos los errores.
   *
   * @param {*} model  Objeto leído del archivo.
   * @returns {{ ok: boolean, errors: string[] }}
   *
   * @example
   * const v = HMM.validateHMM(modelo);
   * if (!v.ok) mostrarErrores(v.errors);
   */
  function validateHMM(model) {
    const errors = [];
    if (!isObj(model)) return { ok: false, errors: ["El modelo debe ser un objeto JSON."] };
    if (model.type !== "hmm") errors.push('Falta "type": "hmm" (así la app sabe que es un modelo oculto de Markov).');
    if (model.version !== undefined && model.version !== 1) {
      errors.push("Versión de formato no soportada: " + model.version + " (se esperaba 1).");
    }

    const statesOk = checkNames(model.states, "states", "estados ocultos", MIN_STATES, MAX_STATES, errors);
    const symbolsOk = checkNames(model.symbols, "symbols", "símbolos observables", MIN_SYMBOLS, MAX_SYMBOLS, errors);

    // Las tablas solo se revisan si sabemos cuántos estados y símbolos hay.
    if (statesOk) {
      const N = model.states.length;
      checkRow(model.pi, N, '"pi" (probabilidad inicial)', errors);

      if (!Array.isArray(model.A) || model.A.length !== N) {
        errors.push('"A" (transiciones) debe tener ' + N + " filas, una por estado.");
      } else {
        model.A.forEach((row, i) => checkRow(row, N, 'A, fila "' + model.states[i] + '"', errors));
      }

      if (symbolsOk) {
        const M = model.symbols.length;
        if (!Array.isArray(model.B) || model.B.length !== N) {
          errors.push('"B" (emisiones) debe tener ' + N + " filas, una por estado.");
        } else {
          model.B.forEach((row, i) => checkRow(row, M, 'B, fila "' + model.states[i] + '"', errors));
        }
      }
    }

    // Observaciones guardadas (opcionales): deben ser símbolos del modelo.
    if (model.observations !== undefined) {
      if (!Array.isArray(model.observations)) {
        errors.push('"observations" debe ser una lista de símbolos.');
      } else if (symbolsOk) {
        model.observations.forEach((o, t) => {
          if (!model.symbols.includes(o)) errors.push('Observación ' + (t + 1) + ': "' + o + '" no es un símbolo del modelo.');
        });
      }
    }

    return { ok: errors.length === 0, errors };
  }

  /**
   * Lee un archivo de texto JSON y lo valida como modelo HMM.
   *
   * @param {string} text  Contenido del archivo.
   * @returns {{ model: (Object|null), errors: string[] }}  model es null si hay errores.
   */
  function loadHMM(text) {
    let model;
    try {
      model = JSON.parse(text);
    } catch (e) {
      return { model: null, errors: ["JSON mal formado: " + e.message] };
    }
    const v = validateHMM(model);
    return v.ok ? { model, errors: [] } : { model: null, errors: v.errors };
  }

  /**
   * Convierte el modelo a texto JSON para guardarlo. Siempre escribe los campos
   * en el mismo orden, para que el archivo sea fácil de leer y de comparar.
   *
   * @param {Object} model
   * @returns {string}
   */
  function serializeHMM(model) {
    const out = {
      version: 1,
      type: "hmm",
      name: model.name || "Modelo sin nombre",
      states: model.states,
      symbols: model.symbols,
      pi: model.pi,
      A: model.A,
      B: model.B,
    };
    if (model.observations && model.observations.length) out.observations = model.observations;
    if (model.positions) out.positions = model.positions;
    return JSON.stringify(out, null, 2);
  }

  /**
   * Dice qué tipo de archivo es, para que el botón "Abrir…" use el cargador correcto.
   *
   * @param {string} text  Contenido del archivo.
   * @returns {("bn"|"hmm"|null)}  "hmm" si trae type "hmm"; "bn" si trae la lista "nodes"; null si no se reconoce.
   */
  function detectFileType(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      return null;
    }
    if (isObj(data) && data.type === "hmm") return "hmm";
    if (isObj(data) && Array.isArray(data.nodes)) return "bn";
    return null;
  }

  HMM.MIN_STATES = MIN_STATES;
  HMM.MAX_STATES = MAX_STATES;
  HMM.MIN_SYMBOLS = MIN_SYMBOLS;
  HMM.MAX_SYMBOLS = MAX_SYMBOLS;
  HMM.validateHMM = validateHMM;
  HMM.loadHMM = loadHMM;
  HMM.serializeHMM = serializeHMM;
  HMM.detectFileType = detectFileType;
  if (typeof module !== "undefined" && module.exports) module.exports = HMM;
})(typeof globalThis !== "undefined" ? globalThis : this);
