# Tasks — 026 Racha v2 (prompt SPEC 025)

- [x] T001 Crear artefactos spec-kit en `.specify/specs/026-racha-v2/` (nota de numeración por 025 ocupado).
- [x] T002 Motor: `computeStreakV2`, constantes de penalidad y estado de riesgo en `streak.ts`; v1 intacto.
- [x] T003 Flag `VITE_FEATURE_STREAK_V2` (`streakFeature.ts`, `vite-env.d.ts`, `.env*.example`).
- [x] T004 DB v35 aditiva `streakRestMarks` (`db.ts`) con tipo `StreakRestMark`.
- [x] T005 Datos: lectura de marcas activas, cuota semanal `R`, `loadStreak` v1/v2, `markRestToday`, `cancelRestToday`, `restQuota` (`streakData.ts`).
- [x] T006 Sync/backup: `SYNC_TABLES`, `APPEND_ONLY`, `RESOURCE_REGISTRY` (`deletions: 'none'`), `ADD_ONLY` en `sync.ts`.
- [x] T007 Export/import: tabla aditiva opcional en `ExportData`, `collectAllData`, validación v4/v5 retrocompatible, conflictos, import, verificación, preview.
- [x] T008 UI `Racha.tsx`: contador, botón "Hoy descanso" con confirmación accesible, cancelar marca, "Racha en riesgo", cuota agotada.
- [x] T009 Tests: motor v2 + propiedad v2 ≥ v1, datos (semana incompleta, cambio de rutina, pausa, cancelación), migración v34→v35 + rollback flag, sync/export/import/backup con tabla nueva, reglas emulador, componente Racha.
- [x] T010 Verificación local: lint, tsc/build, test:ci, check:release y revisión de `verify-build-env.mjs`.
- [x] T011 Informe de fase (archivos, impacto, migración/rollback, verificación y riesgos).
