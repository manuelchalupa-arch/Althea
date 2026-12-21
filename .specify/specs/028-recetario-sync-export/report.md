# Informe: Sync y export de `recipeConfig` (028)

**Fecha**: 2026-12-21 · **Estado**: Implementado y verificado localmente

## Cambios

| Archivo                                           | Cambio                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/services/sync/syncTables.ts`                 | `recipeConfig` en `SYNC_TABLES` (personal, `appendOnly: false`, `deletions: 'sync'`, `restore: true`); `idFieldFor('recipeConfig') → 'key'`. `RESOURCE_REGISTRY` se deriva solo.                                                                                                                                               |
| `src/services/nutrition/weeklyRecipes.ts`         | `saveWeeklyPlan` encola `enqueueForCurrentUser('recipeConfig', …)` para el plan y para el archivo creado (fire-and-forget, mismo patrón que `customFoodStore`).                                                                                                                                                                |
| `src/services/storage/exportImport.ts`            | 14 puntos espejo de `streakRestMarks`: `EXPORT_OPTIONAL_TABLES`, `ExportData`, `collectAllData` (destructure/toArray/return), `migrate`, `ImportPreview.summary`, `ImportResult.imported`, spec de import (`key: 'key'`), `tablesToImport` (`key: 'key'`), `countSpecs` (`key: 'key'`), contadores de preview (fallo y éxito). |
| `src/services/nutrition/recipeConfigSync.test.ts` | Nuevo: registro/idField, enqueue + upload por `key`, LWW por `updatedAt` (remoto más nuevo gana / remoto viejo no pisa), export + preview + import con restauración en dispositivo vacío, copia v5 sin `recipeConfig` sigue válida.                                                                                            |
| `src/test/integridad.datos.test.tsx`              | La simulación de copia v4 ahora elimina también `recipeConfig` (aditiva de v5).                                                                                                                                                                                                                                                |
| `.specify/specs/028-recetario-sync-export/`       | spec + plan + tasks.                                                                                                                                                                                                                                                                                                           |

Automático (sin cambios): `sync.ts` (`TABLES = SYNC_TABLES`, LWW default), `bootstrapUserBackup`/`verifyBackupComplete`/`restoreUserData`, reglas Firestore (`users/{uid}/{document=**}` ya cubre la colección; sin índices compuestos).

## Datos (cero pérdida)

- Sin cambios de schema Dexie (v34 existente), sin `upgrade`, sin deletes.
- Descarga LWW por `updatedAt` por mismo `key`; lo local más nuevo nunca se sobrescribe; conflictos reportados.
- Export/import: `recipeConfig` es **opcional v5** → copias v4/v5 anteriores siguen siendo válidas y no se les inventa la tabla; si la traen se valida igual (conteos + manifiesto).
- El alta en `SYNC_TABLES` dispara el re-respaldo de manifiestos `complete` viejos vía el gate `totalTables` (fix `69f2b90`, ya con tests).

## Verificación

`tsc --noEmit` ✓ · `lint` 0 warnings ✓ · `test:ci` **270 archivos / 2217 tests en verde** (+4 nuevos; 1 archivo/3 tests saltados por diseño: reglas en emulador sin correr) ✓ · `build` ✓ · `check:release` ✓.

## Riesgo residual

- Al primer arranque con red tras actualizar, `bootstrapUserBackup` re-subirá todas las tablas (idempotente; coste de red acotado al tamaño del respaldo).
- Usuarios que generen planes SIN sesión Firebase o con la cola fallida solo los subirán en el próximo `syncAll`/bootstrap.
- `weeklyRecipes`/`recipeFeedback`/`weeklyShoppingList` siguen sin sincronizar (sin escrituras reales; si algún día se escriben, toca activarlas con su propio análisis).
