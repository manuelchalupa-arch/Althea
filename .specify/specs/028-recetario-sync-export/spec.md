# Feature Specification: Sync y export del recetario (`recipeConfig`) (028)

**Feature Branch**: `main` (entrega directa)

**Created**: 2026-12-21

**Status**: En implementación

**Input**: "Cerrar el último hueco de pérdida de datos: `recipeConfig` (planes semanales y archivos del recetario, Dexie v34) es la ÚNICA tabla del recetario con datos reales y hoy no se sincroniza, no entra en el backup remoto ni en export/import. Añadirla al ciclo completo (cola → Firestore → backup → export/import) con cero pérdida."

## Contexto

- `recipeConfig` (PK `key`, filas `{ key, value, updatedAt }`) guarda los planes semanales (`weeklyPlan:<fecha>`) y sus archivos (`archive:<fecha>:<ts>`). Escritura única: `saveWeeklyPlan` en `src/services/nutrition/weeklyRecipes.ts`.
- `weeklyRecipes`, `recipeFeedback` y `weeklyShoppingList` están declaradas en Dexie pero NUNCA se escriben (tablas muertas): fuera de alcance.
- Hoy: la tabla no está en `SYNC_TABLES` (ni cola, ni backup, ni restore) ni en `exportImport.ts` → cambiar de dispositivo o exportar pierde los planes.
- Reglas Firestore: `users/{uid}/{document=**}` solo dueño → cobertura automática, sin cambio de reglas.
- `bootstrapUserBackup` ya re-corre cuando `totalTables` no coincide con `SYNC_TABLES.length` (fix `69f2b90`), así que el alta en `SYNC_TABLES` dispara el re-respaldo de usuarios existentes.

## Requisitos

- **FR-001**: `recipeConfig` en `SYNC_TABLES` (personal, `appendOnly: false`, `deletions: 'sync'`, `restore: true`) e `idFieldFor('recipeConfig') → 'key'`. Sin índices compuestos ni cambios de reglas.
- **FR-002**: `saveWeeklyPlan` encola `enqueueForCurrentUser('recipeConfig', key)` para el plan y para el archivo creado (mismo patrón que `customFoodStore`), fire-and-forget con `.catch(() => {})`.
- **FR-003**: Descarga con LWW por `updatedAt` (política default de `applyDownloadPolicy`): gana lo más nuevo; nunca se borra lo local más nuevo. `restoreUserData` la incluye por ser `SYNC_TABLES`.
- **FR-004**: Export: `recipeConfig` agregada a `EXPORT_OPTIONAL_TABLES` (copias v4/v5 anteriores sin ella siguen válidas; si la traen se valida igual) + `ExportData`, `collectAllData`, `migrate`, `ImportPreview.summary`, `ImportResult.imported`, specs de import (clave `key`), `countSpecs` y preview.
- **FR-005**: Cero pérdida: nada se borra ni se resetea; merge remoto+local sin sobrescribir lo local más nuevo; la cola es idempotente (doc id estable = `key`).
- **FR-006**: Tests: `idFieldFor`/`SYNC_TABLES`, LWW de `applyDownloadPolicy` para `recipeConfig`, export con la tabla y validación de copia vieja sin ella, enqueue en `saveWeeklyPlan`.

## Escenarios de borde

- Copia v5 sin `recipeConfig`: válida, importa sin esa tabla (opcional ausente → se omite).
- Copia nueva con `recipeConfig: []`: manifiesto y conteos la declaran → válida.
- Archivo creado por re-guardar el plan: clave única (`…:<ts>` con sufijo `-n`); sube como documento independiente.
- Sin sesión activa: `enqueueForCurrentUser` no encola (comportamiento existente); `syncAll`/bootstrap sube igual las filas locales.
- Dos dispositivos con planes distintos del mismo día: gana el `updatedAt` más nuevo; el otro queda como conflicto reportado, no se sobrescribe en silencio.

## Fuera de alcance

- `weeklyRecipes`, `recipeFeedback`, `weeklyShoppingList` (sin escrituras reales).
- Cambios en reglas/índices Firestore, en Dexie (sin nueva versión) o en la UI del recetario.
- Deploy, commit o migración de datos existentes (el re-respaldo los sube).
