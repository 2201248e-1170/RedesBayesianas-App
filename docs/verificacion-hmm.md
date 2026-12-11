# Verificación de los ejemplos de HMM

Cada ejemplo resuelve los **tres problemas** de los modelos ocultos de Markov. Los resultados de la aplicación se comparan con un **cálculo a mano** y con un **procedimiento independiente**:

| Problema | Algoritmo de la app | Verificación independiente |
|---|---|---|
| Evaluar | Forward-Backward (`HMM.infer`) | Cálculo a mano y **fuerza bruta**: suma de P(O, Q) sobre las N<sup>T</sup> secuencias de estados (`HMM.bruteForce`). |
| Decodificar | Viterbi (`HMM.decode`) | Cálculo a mano y **fuerza bruta**: la secuencia de estados con mayor P(Q, O) entre las N<sup>T</sup> posibles (`HMM.bruteForceDecode`). |
| Aprender | Baum-Welch (`HMM.learn`) | Primera vuelta recalculada aparte con γ y ξ de Forward-Backward; la verosimilitud nunca baja entre vueltas; el modelo final es válido y Forward-Backward da la misma verosimilitud. |

Todos los valores de este documento están comprobados por la prueba automática `tests/ejemplos-hmm.test.js`.

---

## Ejemplo 1 — Clima y actividades (2 estados, 3 símbolos)

Archivo: `ejemplos/hmm-clima.json`. No vemos el clima; solo lo que hace una persona cada día.

| Estado | π | A → Lluvioso | A → Soleado | B: caminar | B: comprar | B: limpiar |
|---|---|---|---|---|---|---|
| Lluvioso | 0.6 | 0.7 | 0.3 | 0.1 | 0.4 | 0.5 |
| Soleado | 0.4 | 0.4 | 0.6 | 0.6 | 0.3 | 0.1 |

Observaciones para evaluar y decodificar: **caminar, comprar, limpiar**.

### 1.1 Evaluar (Forward)

| t | Observación | α<sub>t</sub>(Lluvioso) | α<sub>t</sub>(Soleado) |
|---|---|---|---|
| 1 | caminar | 0.6·0.1 = **0.06** | 0.4·0.6 = **0.24** |
| 2 | comprar | (0.06·0.7 + 0.24·0.4)·0.4 = **0.0552** | (0.06·0.3 + 0.24·0.6)·0.3 = **0.0486** |
| 3 | limpiar | (0.0552·0.7 + 0.0486·0.4)·0.5 = **0.02904** | (0.0552·0.3 + 0.0486·0.6)·0.1 = **0.004572** |

**P(O | λ) = 0.02904 + 0.004572 = 0.033612.** Fuerza bruta (8 secuencias): 0.033612. ✅

Probabilidad de cada estado (γ): día 1 Soleado 0.7683; día 2 Lluvioso 0.6241; día 3 Lluvioso 0.8640.

### 1.2 Decodificar (Viterbi)

| t | δ<sub>t</sub>(Lluvioso) | viene de | δ<sub>t</sub>(Soleado) | viene de |
|---|---|---|---|---|
| 1 | 0.06 | — | 0.24 | — |
| 2 | máx(0.06·0.7, **0.24·0.4**)·0.4 = **0.0384** | Soleado | máx(0.06·0.3, **0.24·0.6**)·0.3 = **0.0432** | Soleado |
| 3 | máx(**0.0384·0.7**, 0.0432·0.4)·0.5 = **0.01344** | Lluvioso | máx(0.0384·0.3, **0.0432·0.6**)·0.1 = **0.002592** | Soleado |

El mejor final es Lluvioso (0.01344). Siguiendo de dónde viene cada uno: **Soleado → Lluvioso → Lluvioso**, con P = **0.01344**. Fuerza bruta: el mismo camino y la misma probabilidad, sin empates. ✅

### 1.3 Aprender (Baum-Welch)

- Observaciones (12): caminar, comprar, limpiar, limpiar, comprar, caminar, caminar, limpiar, comprar, comprar, limpiar, caminar
- Modelo inicial: el del archivo. Opciones: `maxIterations: 200`, tolerancia 10<sup>-6</sup>.

| | Inicial | Aprendido |
|---|---|---|
| ln P(O \| λ) | −13.3574 | **−11.9534** |
| P(O \| λ) | 1.58 × 10<sup>-6</sup> | **6.44 × 10<sup>-6</sup>** (4 veces más probable) |
| Vueltas | | 135 (convergió) |

Modelo aprendido: π = [0, 1]; A = [[0.75, 0.25], [0.6667, 0.3333]]; B(Lluvioso) = [0, 0.5, 0.5]; B(Soleado) = [1, 0, 0].

Verificación: la primera vuelta coincide con la calculada aparte con γ y ξ (diferencia < 10<sup>-12</sup>); la verosimilitud sube en cada vuelta; el modelo pasa la validación y Forward-Backward da −11.9534. ✅

Interpretación: con solo 12 observaciones, el modelo aprende que "Soleado" siempre produce *caminar* y "Lluvioso" produce *comprar* o *limpiar*. Explica mejor esta secuencia, pero está sobreajustado: con más datos los valores serían menos extremos.

---

## Ejemplo 2 — Estudiante haciendo tarea (3 estados, 3 símbolos)

Archivo: `ejemplos/hmm-estudio.json`. No vemos cómo está el estudiante; solo vemos el resultado de cada ejercicio o si agarró el celular.

| Estado | π | A → Concentrado | A → Cansado | A → Distraído | B: acierto | B: error | B: celular |
|---|---|---|---|---|---|---|---|
| Concentrado | 0.5 | 0.6 | 0.3 | 0.1 | 0.8 | 0.15 | 0.05 |
| Cansado | 0.2 | 0.2 | 0.5 | 0.3 | 0.4 | 0.5 | 0.1 |
| Distraído | 0.3 | 0.3 | 0.2 | 0.5 | 0.2 | 0.3 | 0.5 |

Observaciones para evaluar y decodificar: **acierto, error, celular**.

### 2.1 Evaluar (Forward)

**t = 1 (acierto):** α(Concentrado) = 0.5·0.8 = **0.4**; α(Cansado) = 0.2·0.4 = **0.08**; α(Distraído) = 0.3·0.2 = **0.06**

**t = 2 (error):**
- Concentrado: (0.4·0.6 + 0.08·0.2 + 0.06·0.3)·0.15 = 0.274·0.15 = **0.0411**
- Cansado: (0.4·0.3 + 0.08·0.5 + 0.06·0.2)·0.5 = 0.172·0.5 = **0.086**
- Distraído: (0.4·0.1 + 0.08·0.3 + 0.06·0.5)·0.3 = 0.094·0.3 = **0.0282**

**t = 3 (celular):**
- Concentrado: (0.0411·0.6 + 0.086·0.2 + 0.0282·0.3)·0.05 = 0.05032·0.05 = **0.002516**
- Cansado: (0.0411·0.3 + 0.086·0.5 + 0.0282·0.2)·0.1 = 0.06097·0.1 = **0.006097**
- Distraído: (0.0411·0.1 + 0.086·0.3 + 0.0282·0.5)·0.5 = 0.04401·0.5 = **0.022005**

**P(O | λ) = 0.002516 + 0.006097 + 0.022005 = 0.030618.** Fuerza bruta (27 secuencias): 0.030618. ✅

Probabilidad de cada estado (γ):

| t | Observación | Concentrado | Cansado | Distraído |
|---|---|---|---|---|
| 1 | acierto | **0.6526** | 0.2128 | 0.1346 |
| 2 | error | 0.1477 | **0.5898** | 0.2625 |
| 3 | celular | 0.0822 | 0.1991 | **0.7187** |

### 2.2 Decodificar (Viterbi)

**t = 2 (error):**
- Concentrado: máx(**0.4·0.6**, 0.08·0.2, 0.06·0.3)·0.15 = 0.24·0.15 = **0.036** (viene de Concentrado)
- Cansado: máx(**0.4·0.3**, 0.08·0.5, 0.06·0.2)·0.5 = 0.12·0.5 = **0.06** (viene de Concentrado)
- Distraído: máx(**0.4·0.1**, 0.08·0.3, 0.06·0.5)·0.3 = 0.04·0.3 = **0.012** (viene de Concentrado)

**t = 3 (celular):**
- Concentrado: máx(**0.036·0.6**, 0.06·0.2, 0.012·0.3)·0.05 = **0.00108** (viene de Concentrado)
- Cansado: máx(0.036·0.3, **0.06·0.5**, 0.012·0.2)·0.1 = **0.003** (viene de Cansado)
- Distraído: máx(0.036·0.1, **0.06·0.3**, 0.012·0.5)·0.5 = **0.009** (viene de Cansado)

El mejor final es Distraído (0.009), que viene de Cansado, que viene de Concentrado: **Concentrado → Cansado → Distraído**, con P = **0.009**. Fuerza bruta: el mismo camino y la misma probabilidad, sin empates. ✅

Interpretación: el estudiante empezó concentrado, se cansó (cometió un error) y terminó distraído (agarró el celular).

### 2.3 Aprender (Baum-Welch)

- Observaciones (15): acierto, acierto, error, error, celular, celular, acierto, error, celular, acierto, acierto, error, celular, celular, error
- Modelo inicial: el del archivo. Opciones: `maxIterations: 200`, tolerancia 10<sup>-6</sup>.

| | Inicial | Aprendido |
|---|---|---|
| ln P(O \| λ) | −16.8829 | **−10.8890** |
| P(O \| λ) | 4.65 × 10<sup>-8</sup> | **1.87 × 10<sup>-5</sup>** (unas 400 veces más probable) |
| Vueltas | | 46 (convergió) |

Modelo aprendido (redondeado a 4 decimales):

| Estado | π | A → Concentrado | A → Cansado | A → Distraído | B: acierto | B: error | B: celular |
|---|---|---|---|---|---|---|---|
| Concentrado | 1 | 0.4 | 0.6 | 0 | 1 | 0 | 0 |
| Cansado | 0 | 0 | 0.25 | 0.75 | 0 | 1 | 0 |
| Distraído | 0 | 0.4 | 0.2 | 0.4 | 0 | 0 | 1 |

Verificación: la primera vuelta coincide con la calculada aparte con γ y ξ (diferencia < 10<sup>-12</sup>); la verosimilitud sube en cada vuelta; el modelo pasa la validación y Forward-Backward da −10.8890. ✅

Interpretación: con 15 observaciones, el modelo aprende que cada estado produce un solo tipo de observación (Concentrado → acierto, Cansado → error, Distraído → celular) y estima las transiciones a partir de la secuencia: por ejemplo, después de cansarse, el estudiante se distrae el 75 % de las veces. Es un caso claro de sobreajuste por pocos datos.
