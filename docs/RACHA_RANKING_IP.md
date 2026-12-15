# Racha individual, pausa y Índice de Progreso (IP)

**Feature**: 018-racha-ranking-progreso · **Última actualización**: 2026-12-12

## Racha individual

- Solo existe para la persona: los grupos no tienen racha, fichas ni penalizaciones.
- Se reconstruye desde el historial local (Dexie), no desde un contador guardado.
- Suma **1 día** por entrenamiento cumplido o por descanso planificado.
- Falta: **−5** días; dos faltas consecutivas: **−10**; el piso es **0**.
- Una **ficha** cubre una falta. Se gana 1 ficha cada **7 días válidos** consecutivos, con un máximo de **5**.
- Sin rutina activa (tradicional o CrossFit) no hay racha.
- Hidratación, nutrición y peso **no** afectan la racha.
- El marcador muestra el valor verdadero actual (puede bajar de rango) y, aparte, el máximo histórico.
- Rangos visuales: 1-49, 50-99, 100-149 y 150+.

## Pausa de la racha

- Tiene fecha de inicio y fin libres, sin cupo ni tope.
- El inicio debe ser **mañana o más adelante**; no se aceptan retroactivos.
- No se permiten superposiciones con otra pausa.
- Durante la pausa la racha se congela: entrenar no suma ni resta y no consume fichas.
- Cancelar una pausa solo recorta días futuros; lo ya pasado no se recalcula.
- La pausa **no** altera el IP.

## Índice de Progreso (IP)

Compara la ventana actual de **28 días** contra la línea base propia:

- **Base**: primeras **6 sesiones** dentro de los primeros **14 días**.
- **Actual**: sesiones de los últimos 28 días que no pertenecen a la base.
- Sin 6 sesiones ni 14 días transcurridos, el IP queda **calibrando** (`null`).

### Pilares y pesos

| Pilar                  | Peso |
| ---------------------- | ---- |
| Fuerza (e1RM)          | 45   |
| Reps con peso corporal | 15   |
| Isométricos (segundos) | 15   |
| Constancia             | 15   |
| Hidratación            | 10   |

- Un pilar sin datos se **excluye** y los pesos restantes se renormalizan.
- Mapeo de progreso: **0 % = 50 puntos**, **+50 % o más = 100**, **−50 % o menos = 0**.
- **Nutrición queda fuera** de todas las mediciones.

### Peso corporal

- Con peso registrado (`bodyMeasurements` o perfil), el IP usa **fuerza relativa**: e1RM ÷ peso, reps × peso, segundos × peso.
- El peso de cada ventana es el promedio de sus mediciones; si no hay, se usa la medición anterior más cercana.
- Sin peso, el cálculo es **absoluto** y la interfaz lo indica.
- Bajar de peso manteniendo la fuerza sube la fuerza relativa; subir peso y fuerza en la misma proporción deja el pilar neutro.

### Ranking del grupo

- Se ordena por **IP** de mayor a menor; el volumen es un dato secundario.
- Las entradas antiguas sin IP se leen como `null` (“Calibrando”) y quedan al final.
- Desempate: sesiones, luego nombre.

### Podio entre grupos (019)

- Cada grupo publica un resumen semanal en `socialGroupStats/{groupId}` al abrirse: **IP promedio** de sus integrantes calibrados, cuántos tienen IP y cuántos integrantes hay.
- Cualquier persona autenticada lee los resúmenes; solo un integrante escribe el de su grupo.
- El podio muestra los **3 grupos con mejor IP promedio** de la semana ISO actual. Filtra grupos con menos de 2 integrantes o menos de 2 con IP.
- Solo nombre de grupo, IP promedio y cantidad con IP. Sin integrantes ni identidades.
- Sin conexión se muestra el último podio guardado con su fecha. No usa Cloud Functions.

## Percentil global (opt-in)

- Es voluntario y se puede desactivar en cualquier momento.
- Solo se envía el **número del IP**; el agregado guarda **bandas de 5 puntos** sin uid, nombre ni IP exacto.
- La Cloud Function `publishProgress` actualiza `stats/progressIndex` y el documento privado `progressPrivate/{uid}` (solo banda).
- Sin conexión se muestra el último percentil cacheado; si nunca hubo, “se calcula al conectar”.
- Al desactivar, la Function retira la banda del agregado.

## Privacidad y datos

- Todos los campos son aditivos: `progressIndex`, `streakPauses`, `percentileOptIn`.
- No se borran documentos, sesiones, rutinas ni perfiles existentes.
- El cálculo del IP es de solo lectura sobre `trainingSessions`, `setRecords`, `bodyMeasurements` y agua.
