# Tasks: Sync y export de `recipeConfig` (028)

**Created**: 2026-12-21

- [x] T001 `syncTables.ts`: `recipeConfig` en `SYNC_TABLES`; `idFieldFor('recipeConfig') → 'key'`.
- [x] T002 `weeklyRecipes.ts`: enqueue en `saveWeeklyPlan` (plan + archivo), fire-and-forget.
- [x] T003 `exportImport.ts`: 14 puntos espejo de `streakRestMarks` (lista opcional, interfaces, collect, migrate, specs de import con `key`, contadores de preview/import).
- [x] T004 Tests: `idFieldFor`/`SYNC_TABLES` + LWW `applyDownloadPolicy('recipeConfig')`; enqueue en `saveWeeklyPlan`; export con la tabla + copia v5 sin ella sigue válida + import conserva `key`.
- [x] T005 Verificación: `tsc --noEmit`, `lint` (0 warnings), `test:ci`, `build`, `check:release`.
- [ ] T006 Commit con impacto/rollback/riesgo residual + push + CI en verde.
