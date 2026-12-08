# Plan técnico — Feature 014

## Flujo de datos

```
Rutina (targetDurationSec por serie)
  → routineStore.RoutineSeriesPlan
  → utils/routine.DayEx.series
  → useTrainingSession.createReadySession
  → sessionStore.PlannedSetSnapshot.targetDurationSec
  → Entrenar → ExerciseSeriesTable (cronómetro)
  → SetRecord.actualDurationSec
  → history.UnifiedSet.durationSec
  → Progreso → muscleContributions + atlasQuery (métrica tiempo)
```

## Cambios

1. **Tipos de plan**
   - `RoutineSeriesPlan` y `RutinaSeriesPlan` suman `targetDurationSec?`.
   - `DayEx.series` y los mapeos conservan el campo ya soportado por
     `PlannedSetSnapshot`.

2. **Validación**
   - `validateSetRecord`: `REPS` y `DURATION` aceptan `actualWeight` opcional
     finito ≥ 0; `DURATION` sigue exigiendo segundos y `finishReason`.

3. **Rutina**
   - Editor de ejercicio: `DURATION` muestra Series + Duración (s) + Peso
     opcional; `REPS` muestra Series + Reps + Peso opcional.
   - Plan por serie: columna de segundos para `DURATION`, reps para el resto y
     peso opcional siempre. El valor por serie manda sobre el del ejercicio.
   - Al cambiar la duración o el peso a nivel ejercicio se propaga a las series.

4. **ExerciseSeriesTable**
   - Se retira el selector de tipo de serie (vuelve a etiqueta de solo lectura
     si el plan trae un tipo distinto de `NORMAL`).
   - Columna de peso visible en las tres modalidades (vacío = sin lastre).
   - Cronómetro por fila solo en `DURATION`: iniciar/detener, `Date.now()`,
     intervalo de 250 ms, auto-confirmación al objetivo.
   - Overlay de finalización con parpadeo y confetti CSS; fallback estático con
     `prefers-reduced-motion`.
   - El botón de inicio y la edición respetan `restLocked` y
     `nextUncompletedIdx`.

5. **Entrenar**
   - `handleSetDone` envía el lastre en `REPS` y `DURATION`.
   - `nextSeriesInfo.detail` muestra segundos en `DURATION` en lugar de kg × reps.

6. **Historial y atlas**
   - `UnifiedSet`, `unifiedAllCompletedSets`, `UnifiedLog` y `AtlasSetRow`
     incorporan `durationSec`.
   - `RegionContribution.durationSec` acumula segundos ponderados por rol.
   - `AtlasMetric` suma `tiempo`; `metricValueOf`, `summarizeRows`,
     `buildAtlasMuscleData`, `MuscleAtlas` y el resumen de Progreso la muestran.
   - Una serie cronometrada sin reps ni carga sigue contando como actividad.

## Riesgos y mitigaciones

- **Series históricas sin duración**: `durationSec` opcional; los cálculos
  ignoran el faltante y no inventan tiempo.
- **Doble confirmación del cronómetro**: el timer se limpia antes de confirmar y
  `handleSetDone` sigue bloqueado por `restLocked`.
- **Animaciones**: se desactivan con `prefers-reduced-motion`; el aviso textual
  permanece.
- **Datos ajenos**: no se tocan `Perfil.tsx`, PNGs, tests existentes de otras
  features ni históricos.

## Verificación

- Tests nuevos: cronómetro/auto-confirmación, peso opcional en `REPS`/`DURATION`,
  métrica tiempo en atlas y contribuciones.
- Tests existentes de modalidades, atlas, Progreso y rest-lock.
- `npx tsc --noEmit`, `npm run lint`, `npm run test:ci`, `npm run build`.
