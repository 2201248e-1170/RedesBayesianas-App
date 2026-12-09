# Formato de archivo de una red bayesiana (JSON)

Una red se guarda como un archivo de texto UTF-8 con extensión `.json`. El mismo formato se usa para
**guardar, abrir e importar** redes en la aplicación y para los ejemplos de `ejemplos/`.

## Estructura

```json
{
  "version": 1,
  "name": "Nombre de la red",
  "nodes": [
    {
      "id": "Lluvia",
      "states": ["sí", "no"],
      "parents": [],
      "cpt": [
        { "given": {}, "probs": { "sí": 0.2, "no": 0.8 } }
      ]
    },
    {
      "id": "Aspersor",
      "states": ["encendido", "apagado"],
      "parents": ["Lluvia"],
      "cpt": [
        { "given": { "Lluvia": "sí" }, "probs": { "encendido": 0.01, "apagado": 0.99 } },
        { "given": { "Lluvia": "no" }, "probs": { "encendido": 0.4,  "apagado": 0.6  } }
      ]
    }
  ],
  "positions": { "Lluvia": { "x": 120, "y": 40 }, "Aspersor": { "x": 60, "y": 180 } }
}
```

| Campo | Obligatorio | Descripción |
|---|---|---|
| `version` | no | Versión del formato. Hoy es `1`; si aparece con otro valor se rechaza. |
| `name` | no | Nombre para mostrar. |
| `nodes` | **sí** | Lista de nodos (3 a 10). |
| `nodes[].id` | **sí** | Nombre único del nodo (texto no vacío). |
| `nodes[].states` | **sí** | Estados posibles: lista de **2 o más** textos distintos. Pueden ser más de dos. |
| `nodes[].parents` | **sí** | Ids de los padres (lista; vacía si no tiene). Define las aristas dirigidas `padre → nodo`. |
| `nodes[].cpt` | **sí** | Tabla de probabilidad condicional: **una fila por cada combinación de estados de los padres**. |
| `cpt[].given` | **sí** | Estado de cada padre en esa fila: `{ "Padre1": "estado", ... }`. `{}` si no hay padres. |
| `cpt[].probs` | **sí** | `P(nodo = estado | given)` para **todos** los estados del nodo. |
| `positions` | no | Posición `{x, y}` de cada nodo en el grafo (solo visual). |

Los hijos y las aristas no se guardan: se derivan de `parents`.

## Reglas de validación

La aplicación rechaza (con un mensaje que indica el problema) cualquier red que:

1. Tenga menos de 3 o más de 10 nodos.
2. Tenga `id` vacíos o repetidos.
3. Tenga un nodo con menos de 2 estados, o estados vacíos o repetidos.
4. Tenga padres que no existen, repetidos, o un nodo que sea su propio padre.
5. Contenga **ciclos** (debe ser un grafo dirigido acíclico).
6. Tenga una CPT con un número de filas distinto al de combinaciones de padres, combinaciones repetidas,
   estados desconocidos en `given` o `probs`, o probabilidades fuera de [0, 1].
7. Tenga filas cuyas probabilidades **no sumen 1** (tolerancia 10⁻⁶).

## Consultas

Una consulta se describe con:

- **Variables de consulta:** una o más (ids de nodos).
- **Evidencia:** un objeto `{ "id": "estado", ... }`; las variables de evidencia no pueden ser de consulta.

Resultado: `P(consultas | evidencia)` — la distribución conjunta de las variables de consulta y la marginal
de cada una —, además de `P(evidencia)`.

## Ejemplos

Los archivos de `ejemplos/` siguen este formato. Para que la aplicación los ofrezca en el menú «Ejemplo»,
ejecutar `node tools/build-ejemplos.js` después de agregar o cambiar uno.


---

## Modelos ocultos de Markov (HMM)

A partir de la Parte 2, la aplicación también guarda y abre **modelos ocultos de Markov**. Son archivos JSON, igual que las redes bayesianas, pero con `"type": "hmm"`. Al presionar **Abrir…**, la aplicación revisa ese campo para saber qué tipo de archivo es.

Ejemplo completo: `ejemplos/hmm-clima.json`.

```json
{
  "version": 1,
  "type": "hmm",
  "name": "HMM · Clima y actividades",
  "states": ["Lluvioso", "Soleado"],
  "symbols": ["caminar", "comprar", "limpiar"],
  "pi": [0.6, 0.4],
  "A": [
    [0.7, 0.3],
    [0.4, 0.6]
  ],
  "B": [
    [0.1, 0.4, 0.5],
    [0.6, 0.3, 0.1]
  ],
  "observations": ["caminar", "comprar", "limpiar"]
}
```

### Campos

| Campo | Obligatorio | Descripción |
|---|---|---|
| `version` | No | Versión del formato. Si aparece, debe ser `1`. |
| `type` | Sí | Siempre `"hmm"`. |
| `name` | No | Nombre del modelo. |
| `states` | Sí | Nombres de los **N estados ocultos** (de 2 a 10, sin repetir). |
| `symbols` | Sí | Nombres de los **M símbolos observables** (de 2 a 20, sin repetir). |
| `pi` | Sí | Probabilidad inicial: `pi[i]` = P(estado inicial = `states[i]`). Lista de N números. |
| `A` | Sí | Matriz de transición N × N: `A[i][j]` = P(siguiente estado = `states[j]` \| estado actual = `states[i]`). |
| `B` | Sí | Matriz de emisión N × M: `B[i][k]` = P(se observa `symbols[k]` \| estado = `states[i]`). |
| `observations` | No | Secuencia de observaciones guardada para consultar. Cada elemento debe ser un nombre de `symbols`. |
| `positions` | No | Posición de cada estado en el dibujo, igual que en las redes bayesianas. |

El orden importa: la fila `i` de `A` y de `B`, y el valor `i` de `pi`, corresponden a `states[i]`; la columna `k` de `B` corresponde a `symbols[k]`.

### Validación al abrir

La aplicación revisa el archivo antes de cargarlo y muestra **todos** los errores encontrados, no solo el primero:

- que el JSON esté bien formado y tenga `"type": "hmm"`;
- que `states` y `symbols` tengan el tamaño permitido, con nombres de texto no vacíos y sin repetir;
- que `pi`, cada fila de `A` y cada fila de `B` tengan el largo correcto, con valores entre 0 y 1 que **sumen 1** (tolerancia de 10⁻⁶);
- que cada observación guardada sea un símbolo del modelo.

Si algo falla, el modelo no se carga y se explica qué corregir; por ejemplo: `"pi" (probabilidad inicial): las probabilidades suman 1.1 y deben sumar 1.`

### Guardar de nuevo

Al guardar, la aplicación escribe siempre los campos en el mismo orden. Abrir un archivo y volver a guardarlo no pierde información; la prueba `tests/hmm-io.test.js` lo comprueba.
