# Plan: Sync y export de `recipeConfig` (028)

**Created**: 2026-12-21 · **Status**: En implementación

## Diseño (cambio mínimo, patrón repetido de `streakRestMarks` en 026)

| Capa          | Archivo                                                                                | Cambio                                                                                                                                                                                                                                                                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Registro      | `src/services/sync/syncTables.ts`                                                      | `'recipeConfig'` en `SYNC_TABLES` + `case 'recipeConfig': return 'key'` en `idFieldFor`. `RESOURCE_REGISTRY` se deriva solo.                                                                                                                                                                                                                            |
| Cola          | `src/services/nutrition/weeklyRecipes.ts`                                              | `enqueueForCurrentUser('recipeConfig', key)` tras cada `put` en `saveWeeklyPlan` (plan y archivo).                                                                                                                                                                                                                                                      |
| Sync/backup   | (automático)                                                                           | `sync.ts` (`TABLES = SYNC_TABLES`, LWW default), `bootstrapUserBackup`, `verifyBackupComplete`, `restoreUserData` ya iteran `SYNC_TABLES`. Gate `totalTables` (fix `69f2b90`) re-respaldа a los usuarios existentes.                                                                                                                                    |
| Reglas        | (sin cambio)                                                                           | `users/{uid}/{document=**}` ya cubre `users/{uid}/recipeConfig/{key}`.                                                                                                                                                                                                                                                                                  |
| Export/import | `src/services/storage/exportImport.ts`                                                 | 14 puntos espejo de `streakRestMarks`: `EXPORT_OPTIONAL_TABLES`, `ExportData`, `collectAllData` (destructure/toArray/return), `migrate`, interfaces `ImportPreview.summary` + `ImportResult.imported`, spec de import (`key: 'key'`), `tablesToImport` (`key: 'key'`), `countSpecs` (`key: 'key'`), contadores de preview (fallo y éxito) e `imported`. |
| Tests         | `src/services/sync/` + `src/services/nutrition/weeklyRecipes.test.ts` + test de export | Ver FR-006.                                                                                                                                                                                                                                                                                                                                             |

## Riesgos y mitigación

- **Re-respaldo masivo**: al sumar la tabla, todos los manifiestos `complete` viejos re-corren `bootstrapUserBackup` (idempotente, solo sube; ya probado en `69f2b90`).
- **Validación de copias viejas**: `recipeConfig` solo como opcional v5 → copias anteriores siguen importando.
- **Nada se borra**: sin deletes locales de la tabla; LWW por `updatedAt`; sin `upgrade` de Dexie.

## Verificación

`npx tsc --noEmit` · `npm run lint` · `npm run test:ci` · `npm run build` · `npm run check:release`.
