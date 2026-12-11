# Problema 3 de HMM: Aprendizaje con el Algoritmo de Baum-Welch

## 1. Objetivo del problema
Dado un conjunto de secuencias de observaciones `O = (o_0, o_1, ..., o_{T-1})` y la cantidad de estados ocultos `N`, el algoritmo de Baum-Welch estima y ajusta los parámetros del Modelo Oculto de Markov `lambda = (pi, A, B)` para maximizar la probabilidad `P(O | lambda)` de haber observado esos datos.

A diferencia de los problemas de evaluación o decodificación, aquí no conocemos los estados reales por los que pasó el sistema; solo vemos las observaciones externas y el algoritmo deduce los parámetros más probables de forma iterativa.

---

## 2. Funcionamiento del algoritmo (Expectation-Maximization)
Baum-Welch es un caso particular del método **Expectation-Maximization (EM)**. Parte de un modelo inicial y repite dos pasos en cada vuelta hasta que la mejora en la log-verosimilitud `log P(O | lambda)` es menor a una tolerancia definida (`tolerance = 1e-6`) o se alcanza el límite de vueltas (`maxIterations = 200`):

### Paso E (Expectation / Estimación)
Con los parámetros actuales `(pi, A, B)` y apoyándose en los recorridos hacia adelante (`alpha`) y hacia atrás (`beta`), se calculan dos probabilidades esperadas para cada instante de tiempo `t`:

1. **Probabilidad de estar en el estado `i` en el tiempo `t` (`gamma_t(i)`):**
   Indica qué tan probable es que el sistema estuviera en el estado oculto `i` en el paso `t`, dada toda la secuencia observada:
   `gamma_t(i) = P(q_t = i | O, lambda)`

2. **Probabilidad de transición del estado `i` al estado `j` en el tiempo `t` (`xi_t(i, j)`):**
   Indica qué tan probable es pasar del estado `i` en el paso `t` al estado `j` en el paso `t + 1`:
   `xi_t(i, j) = P(q_t = i, q_{t+1} = j | O, lambda)`

### Paso M (Maximization / Actualización)
Usando los valores esperados `gamma` y `xi` acumulados a lo largo de toda la secuencia, se recalculan los parámetros del modelo mediante promedios ponderados:

* **Nueva distribución inicial (`pi_i`):**
  Probabilidad esperada de iniciar en el estado `i` en el primer instante (`t = 0`):
  `pi_i_nuevo = gamma_0(i)`

* **Nueva matriz de transición (`A[i][j]`):**
  Número esperado de saltos de `i` hacia `j` dividido entre el total de veces que se salió del estado `i`:
  `A_nuevo[i][j] = suma_{t=0..T-2} xi_t(i, j) / suma_{t=0..T-2} gamma_t(i)`

* **Nueva matriz de emisión (`B[i][k]`):**
  Número esperado de veces que se estuvo en el estado `i` y se emitió el símbolo `k`, dividido entre el total de veces que se estuvo en el estado `i`:
  `B_nuevo[i][k] = suma_{t: o_t = k} gamma_t(i) / suma_{t=0..T-1} gamma_t(i)`

---

## 3. Decisiones clave de implementación (`src/hmm/baum-welch.js`)

* **Escalado numérico (`c_t`) para evitar underflow:**
  Al multiplicar muchas probabilidades menores a 1 en secuencias largas, los valores de `alpha_t` se acercan tanto a cero que la computadora los redondea a `0`. En cada paso `t`, el algoritmo divide `alpha_t` entre su suma `c_t` y guarda dichos factores para calcular la log-verosimilitud exacta como `suma log(c_t)` sin perder precisión.
* **Inicialización aleatoria no uniforme:**
  Si se inicia con probabilidades exactamente iguales (por ejemplo, todo en `0.5`), ambos estados quedan simétricos y el algoritmo se estanca sin aprender. Cuando el usuario no entrega un modelo inicial (`initialModel = null`), se genera automáticamente un modelo inicial aleatorio y normalizado para romper esa simetría.
* **Detección de secuencias imposibles:**
  Si en algún instante `t` la suma de probabilidades `c_t` es igual a `0`, significa que el modelo actual no tiene ningún camino válido para producir esa observación, por lo que se detiene y lanza un error descriptivo.
* **Compatibilidad con el sistema:**
  Acepta secuencias por nombre de símbolo (por ejemplo, `"caminar"`) convirtiéndolas con `HMM.toIndices`, no modifica el modelo de entrada y devuelve un objeto con `type: "hmm"` listo para validarse y guardarse con `hmm-io.js`.

---

## 4. Ejemplo de verificación (Modelo del clima)
Para validar la implementación (`tests/baum-welch.test.js`), se utilizó el modelo de ejemplo `ejemplos/hmm-clima.json` con dos estados ocultos (`Lluvioso`, `Soleado`) y tres símbolos observables (`caminar`, `comprar`, `limpiar`), entrenado con la secuencia de 12 observaciones:

`["caminar", "comprar", "limpiar", "limpiar", "comprar", "caminar", "caminar", "limpiar", "comprar", "comprar", "limpiar", "caminar"]`

Al ejecutar `HMM.learn(clima, obs, { maxIterations: 300 })`:
1. **Exactitud en una vuelta:** Los nuevos valores de `pi`, `A` y `B` tras 1 iteración coinciden con el cálculo de referencia hecho a partir de `HMM.infer` con una diferencia menor a `1e-12`.
2. **Convergencia:** La log-verosimilitud sube de forma monótona en cada iteración sin disminuir nunca y alcanza la convergencia (`converged = true`) en **135 iteraciones**.
3. **Integridad:** El modelo resultante pasa sin errores `HMM.validateHMM`, puede serializarse y recargarse con `hmm-io.js`, y reproduce exactamente la misma log-verosimilitud al evaluarse nuevamente con `HMM.infer`.