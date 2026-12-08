# Tasks — Feature 014

## Datos y validación

- [x] T001 `RoutineSeriesPlan`/`RutinaSeriesPlan`/`DayEx.series` con `targetDurationSec`.
- [x] T002 Propagar segundos por serie en el mapeo de rutina a sesión.
- [x] T003 `validateSetRecord`: peso opcional en `REPS` y `DURATION`.
- [x] T004 `handleSetDone`: lastre en `REPS`/`DURATION` y detalle de descanso en segundos.

## Rutina

- [x] T005 Editor: duración (s) y peso opcional en `DURATION`; peso opcional en `REPS`.
- [x] T006 Plan por serie: segundos para `DURATION`, reps para el resto, peso opcional.
- [x] T007 Propagar duración/peso del ejercicio a sus series.

## Entrenar

- [x] T008 Retirar selector de tipo de serie (regresión sin selector).
- [x] T009 Columna de peso visible en todas las modalidades.
- [x] T010 Cronómetro solo `DURATION` con `Date.now()` e iniciar/detener.
- [x] T011 Auto-confirmación al objetivo + descanso existente.
- [x] T012 Overlay de parpadeo + confetti con `prefers-reduced-motion`.

## Atlas muscular

- [x] T013 `durationSec` en historial unificado y filas del atlas.
- [x] T014 Contribuciones por región con tiempo ponderado por rol.
- [x] T015 Métrica `Tiempo` en `atlasQuery`, `muscleAtlasData` y `MuscleAtlas`.
- [x] T016 Resumen del período con tiempo total.

## Verificación

- [x] T017 Tests: cronómetro, peso opcional, métrica tiempo.
- [x] T018 `tsc`, lint, `test:ci`, build.
- [ ] T019 Revisión manual en navegador (Rutina, Entrenar, Progreso).
