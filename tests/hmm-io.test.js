/**
 * Pruebas de guardado, carga y validación de modelos HMM.
 * Ejecutar con:  node --test tests/hmm-io.test.js
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const IO = require("../src/hmm/hmm-io.js");
const FB = require("../src/hmm/forward-backward.js");

const texto = fs.readFileSync(path.join(__dirname, "../ejemplos/hmm-clima.json"), "utf8");

test("el ejemplo del clima se carga sin errores", () => {
  const r = IO.loadHMM(texto);
  assert.deepEqual(r.errors, []);
  assert.equal(r.model.states.length, 2);
});

test("guardar y volver a abrir no pierde información", () => {
  const a = IO.loadHMM(texto).model;
  const b = IO.loadHMM(IO.serializeHMM(a)).model;
  assert.deepEqual(b, a);
});

test("un modelo cargado del archivo funciona con infer", () => {
  const m = IO.loadHMM(texto).model;
  const r = FB.infer(m, m.observations);
  assert.ok(Math.abs(r.likelihood - FB.bruteForce(m, m.observations).likelihood) < 1e-15);
});

test("reporta TODOS los errores, con mensajes claros", () => {
  const malo = JSON.parse(texto);
  malo.pi = [0.5, 0.6];               // suma 1.1
  malo.A[1] = [0.4];                  // fila incompleta
  malo.B[0] = [0.1, 0.4, 1.5];        // valor fuera de [0, 1]
  malo.observations = ["nadar"];      // símbolo desconocido
  const v = IO.validateHMM(malo);
  assert.equal(v.ok, false);
  const todo = v.errors.join("\n");
  assert.match(todo, /"pi".*suman 1\.1/);
  assert.match(todo, /A, fila "Soleado".*se esperaban 2/);
  assert.match(todo, /B, fila "Lluvioso", posición 3/);
  assert.match(todo, /"nadar" no es un símbolo/);
  assert.equal(v.errors.length, 4);
});

test("rechaza estructura inválida", () => {
  assert.match(IO.loadHMM("{ no es json").errors[0], /JSON mal formado/);
  assert.match(IO.validateHMM({ ...JSON.parse(texto), type: undefined }).errors.join(), /"type": "hmm"/);
  assert.match(IO.validateHMM({ ...JSON.parse(texto), states: ["A", "A"] }).errors.join(), /repetidos/);
  assert.match(IO.validateHMM({ ...JSON.parse(texto), states: ["Solo"] }).errors.join(), /entre 2 y 10/);
});

test("distingue archivos de HMM y de redes bayesianas", () => {
  assert.equal(IO.detectFileType(texto), "hmm");
  assert.equal(IO.detectFileType('{"version":1,"nodes":[]}'), "bn");
  assert.equal(IO.detectFileType("[1,2]"), null);
  assert.equal(IO.detectFileType("no es json"), null);
});
