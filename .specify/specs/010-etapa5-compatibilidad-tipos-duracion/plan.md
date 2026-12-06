# Plan

1. `src/services/ai/routineBuilderIA.ts`
   - `GeneratedRoutine.dayExercises[]`: `reps?`, `weight?`; `measurementMode?`; `targetDurationSec?` (segundos); `normalizedSet?`; opcionales de catálogo.
   - `estimateRoutineMinutes()`: `DURATION` usa `targetDurationSec ?? normalizedSet.targetDurationSec` (finito ≥0, si no 0 trabajo); no min→s; `WEIGHT_REPS`/`REPS`/históricas sin cambios.
   - `validateGeneratedRoutine()`: reps 1..30 no exigido en `DURATION`.
   - Coherencia previa: imports `measurementIA`, `measurementMode` duplicado, `clampNum`, `newExercise`, `validatedExercise`.
2. Consumidor `src/pages/Rutina.tsx`: `fromGeneratedDayExercises`, `weight ?? null`, `reps ?? 0`, `(ex.weight ?? 0) > 0`, `RutinaDayExercise` + `measurementMode`/`targetDurationSec`.
3. `src/services/training/sessionStore.ts`: aditivo `measurementMode` en `SessionExercise`, `targetDurationSec` en `PlannedExerciseInput`, propagación.
4. Tests nuevos; verificación `npx tsc --noEmit` + vitest serial.

Nota: `reps ?? 0` sólo en frontera `RutinaData` por `RutinaDayExercise.reps` obligatorio; no afecta `DURATION`. `restSec` default intacto.
