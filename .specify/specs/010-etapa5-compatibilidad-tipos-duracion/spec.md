# P1 IA — Etapa 5: compatibilidad de tipos y duración

## Objetivo

Eliminar incompatibilidades de representación entre `WEIGHT_REPS`, `REPS` y `DURATION`.

## Requisitos

- `WEIGHT_REPS`: peso + repeticiones.
- `REPS`: repeticiones sin peso.
- `DURATION`: duración en segundos, sin exigir peso ni repeticiones.
- `GeneratedRoutine` y tipos relacionados adaptados al mínimo.
- Consumidores de `GeneratedRoutine` afectados revisados/adaptados.
- `estimateRoutineMinutes()` contempla duración real de series `DURATION`.
- No convertir minutos a segundos; no inventar duraciones sin dato de origen válido.
- Compatibilidad de lectura con rutinas históricas; sin modificar ni migrar registros persistidos.
- Sin refactor general de tipos; sin cambios de comportamiento en modalidades existentes.

## No objetivo

ETL/migraciones, commit/push/deploy, UI de `DURATION` completa.
