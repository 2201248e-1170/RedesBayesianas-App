# Memoria técnica: algoritmo Forward-Backward (problema de evaluación)

Sección a cargo de Sebastián Rendon Silva.

## 1. Qué problema resuelve

Un modelo oculto de Markov (HMM) describe un sistema cuyos **estados no se ven**, pero que en cada instante produce una **observación** que sí se ve. Se define con λ = (π, A, B):

- **π**: probabilidad del estado inicial, π<sub>i</sub> = P(q<sub>1</sub> = i).
- **A**: probabilidades de transición, a<sub>ij</sub> = P(q<sub>t+1</sub> = j | q<sub>t</sub> = i).
- **B**: probabilidades de emisión, b<sub>i</sub>(k) = P(o<sub>t</sub> = k | q<sub>t</sub> = i).

El **problema de evaluación** pregunta: dada una secuencia de observaciones O = o<sub>1</sub>, …, o<sub>T</sub>, ¿qué tan probable es según el modelo? Es decir, calcular **P(O | λ)**. Cuando el usuario elige *Evaluar*, la aplicación usa Forward-Backward.

Además de P(O | λ), el algoritmo calcula **γ<sub>t</sub>(i) = P(q<sub>t</sub> = i | O, λ)**: la probabilidad de que el sistema estuviera en el estado *i* en el instante *t*, sabiendo toda la secuencia observada.

## 2. Por qué no se prueban todas las secuencias

La forma directa es sumar P(O, Q | λ) sobre **todas** las secuencias de estados Q posibles. Con N estados y T observaciones hay **N<sup>T</sup>** secuencias: con 2 estados y 50 observaciones son más de 10<sup>15</sup>. Forward-Backward reutiliza los cálculos de cada instante (programación dinámica) y cuesta del orden de **T · N²** operaciones.

## 3. El algoritmo

**Forward.** α<sub>t</sub>(i) = P(o<sub>1</sub>, …, o<sub>t</sub>, q<sub>t</sub> = i | λ) acumula, instante por instante, la probabilidad de lo observado hasta ahora terminando en el estado *i*:

- Inicio: α<sub>1</sub>(i) = π<sub>i</sub> · b<sub>i</sub>(o<sub>1</sub>)
- Paso: α<sub>t+1</sub>(j) = [ Σ<sub>i</sub> α<sub>t</sub>(i) · a<sub>ij</sub> ] · b<sub>j</sub>(o<sub>t+1</sub>)
- Final: **P(O | λ) = Σ<sub>i</sub> α<sub>T</sub>(i)**

**Backward.** β<sub>t</sub>(i) = P(o<sub>t+1</sub>, …, o<sub>T</sub> | q<sub>t</sub> = i, λ) hace lo mismo de atrás hacia adelante:

- Inicio: β<sub>T</sub>(i) = 1
- Paso: β<sub>t</sub>(i) = Σ<sub>j</sub> a<sub>ij</sub> · b<sub>j</sub>(o<sub>t+1</sub>) · β<sub>t+1</sub>(j)

**Combinación.**

- γ<sub>t</sub>(i) = α<sub>t</sub>(i) · β<sub>t</sub>(i) / P(O | λ)
- ξ<sub>t</sub>(i, j) = α<sub>t</sub>(i) · a<sub>ij</sub> · b<sub>j</sub>(o<sub>t+1</sub>) · β<sub>t+1</sub>(j) / P(O | λ), la probabilidad de pasar de *i* a *j* entre *t* y *t+1*. Baum-Welch usa γ y ξ para reestimar el modelo.

**Escalamiento.** En secuencias largas, α y β se vuelven tan pequeñas que la computadora las redondea a 0. Por eso, en cada instante la implementación divide α<sub>t</sub> entre su suma c<sub>t</sub> y guarda ese factor; β se divide entre los mismos factores. Así, ln P(O | λ) = Σ<sub>t</sub> ln c<sub>t</sub>. Las pruebas comprueban que una secuencia de 2000 observaciones da un resultado válido.

## 4. Ejemplo calculado a mano

Modelo del archivo `ejemplos/hmm-clima.json`: no vemos el clima (Lluvioso, Soleado), solo lo que hace una persona (caminar, comprar, limpiar).

| | π | A → Lluvioso | A → Soleado | B: caminar | B: comprar | B: limpiar |
|---|---|---|---|---|---|---|
| **Lluvioso** | 0.6 | 0.7 | 0.3 | 0.1 | 0.4 | 0.5 |
| **Soleado** | 0.4 | 0.4 | 0.6 | 0.6 | 0.3 | 0.1 |

Observaciones: **caminar, comprar, limpiar**.

**Forward:**

| t | α<sub>t</sub>(Lluvioso) | α<sub>t</sub>(Soleado) |
|---|---|---|
| 1 | 0.6 · 0.1 = **0.06** | 0.4 · 0.6 = **0.24** |
| 2 | (0.06·0.7 + 0.24·0.4) · 0.4 = **0.0552** | (0.06·0.3 + 0.24·0.6) · 0.3 = **0.0486** |
| 3 | (0.0552·0.7 + 0.0486·0.4) · 0.5 = **0.02904** | (0.0552·0.3 + 0.0486·0.6) · 0.1 = **0.004572** |

**P(O | λ) = 0.02904 + 0.004572 = 0.033612**

**Backward:**

| t | β<sub>t</sub>(Lluvioso) | β<sub>t</sub>(Soleado) |
|---|---|---|
| 3 | 1 | 1 |
| 2 | 0.7·0.5 + 0.3·0.1 = **0.38** | 0.4·0.5 + 0.6·0.1 = **0.26** |
| 1 | 0.7·0.4·0.38 + 0.3·0.3·0.26 = **0.1298** | 0.4·0.4·0.38 + 0.6·0.3·0.26 = **0.1076** |

Comprobación: Σ<sub>i</sub> π<sub>i</sub> · b<sub>i</sub>(caminar) · β<sub>1</sub>(i) = 0.06·0.1298 + 0.24·0.1076 = 0.033612, el mismo valor que da Forward.

**Probabilidad de cada estado (γ):**

| t | Observación | P(Lluvioso \| O) | P(Soleado \| O) |
|---|---|---|---|
| 1 | caminar | 0.2317 | 0.7683 |
| 2 | comprar | 0.6241 | 0.3759 |
| 3 | limpiar | 0.8640 | 0.1360 |

Por ejemplo, γ<sub>1</sub>(Lluvioso) = 0.06 · 0.1298 / 0.033612 ≈ 0.2317. Interpretación: el primer día probablemente estuvo soleado (la persona salió a caminar), y el último probablemente llovió (se quedó a limpiar).

## 5. Implementación

- Archivo: `src/hmm/forward-backward.js`. Funciona en el navegador (`window.HMM.infer`) y en Node.
- Firma: `infer(model, observations)` → `{ likelihood, logLikelihood, alpha, beta, scale, gamma, xi, observations }`.
- Las observaciones pueden darse como nombres de símbolos o como índices.
- Antes de calcular, valida el modelo y lanza un error con un mensaje claro si una fila no suma 1, si hay un símbolo desconocido o si la secuencia es imposible para el modelo (P = 0).

## 6. Verificación

Las pruebas están en `tests/forward-backward.test.js` (se ejecutan con `node --test tests/forward-backward.test.js`):

1. **Cálculo a mano:** el resultado coincide con P(O | λ) = 0.1038 para *caminar, comprar*.
2. **Fuerza bruta:** para varias secuencias, P(O | λ) y γ coinciden con la suma sobre todas las N<sup>T</sup> secuencias de estados (función `bruteForce`), con diferencias menores a 10<sup>-12</sup>. Para el ejemplo de la sección 4, ambos métodos dan 0.033612.
3. **Coherencia:** cada fila de γ suma 1, cada ξ<sub>t</sub> suma 1 y Σ<sub>j</sub> ξ<sub>t</sub>(i, j) = γ<sub>t</sub>(i).
4. **Secuencias largas:** con 2000 observaciones el logaritmo de la probabilidad es finito gracias al escalamiento.
5. **Errores:** los modelos y observaciones inválidos se rechazan con mensajes claros.

## 7. Limitaciones

- Calcula probabilidades de los estados ocultos dada toda la secuencia, pero no la secuencia de estados más probable; eso lo resuelve Viterbi (problema de decodificación).
- Para secuencias muy largas, `likelihood` puede mostrarse como 0 por redondeo; en ese caso el valor confiable es `logLikelihood`.

## Referencias

- Rabiner, L. R. (1989). A tutorial on hidden Markov models and selected applications in speech recognition. *Proceedings of the IEEE, 77*(2), 257–286.
- Jurafsky, D. y Martin, J. H. *Speech and Language Processing* (3.ª ed., borrador), apéndice A: Hidden Markov Models.
