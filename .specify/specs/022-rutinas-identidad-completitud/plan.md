# Plan de implementación — 022

## Enfoque

Cambios aditivos y merge-only. Sin tocar datos remotos existentes ni borrar cuentas. Se sube `SCHEMA_VERSION` del manifiesto (31 → 32) para forzar una reconciliación única de rutinas en el próximo bootstrap; el resto es compatible con datos actuales.

## Componentes

1. **Copia local (`src/services/storage/accountSnapshot.ts`, `db.ts` v32)**
   - Tabla Dexie `accountSnapshots` (`++id, uid, createdAt`).
   - `createAccountSnapshot(uid)` lee tablas de usuario (excluye caches/semillas) y claves de usuario de localStorage.
   - `recoverAccountSnapshot(uid)` solo para el mismo UID: tombstones, cola, rutinas (unión con `mergeRoutineRows`), perfil si falta.
   - `accountWipe.ts`: el wipe de cambio de cuenta preserva snapshots; borrado de cuenta/factory reset los limpia (por UID cuando corresponde).

2. **Rutinas (`routineStore.ts`, `sync.ts`)**
   - `getAllRoutineRows()` incluye archivadas; `getAllRoutines()` filtra para UI.
   - `mergeRoutineRows()` movido a `routineStore` y re-exportado como `mergeRoutines` desde `sync`.
   - `syncAll`: lectura de `meta/routines` con `getDocsFromServer`; si falla no sube; unión con archivadas.
   - `restoreUserData`: reutiliza `metaSnap`, incluye archivadas, reporta `routinesError` (no silencia), no devuelve `new-account` con error de rutinas.
   - `autoRestore`: recupera snapshot del mismo UID antes de `processQueue`/bootstrap; si recupera rutinas/perfil de una cuenta "new-account", pasa a `restored`.
   - `localUserDataEmpty` cuenta rutinas reales.
   - `migrateRoutinesFromLocalStorage` no pisa una rutina existente.

3. **Manifiesto (`backupManifest.ts`, `bootstrapUserBackup.ts`)**
   - `SCHEMA_VERSION = 32`.
   - Campos `routinesCount`, `routinesIds`, `routinesActiveId`, `routinesStatus`, `routinesUpdatedAt`.
   - `setRoutinesSummary()`; bootstrap verifica contra servidor que todos los ids locales existen remotamente.
   - `verifyBackupComplete` valida estado, ids y activeId.
   - `originMigration` verifica también archivadas.

4. **Login y App**
   - `auth.ts`: mensaje para `auth/account-exists-with-different-credential` / `credential-already-in-use`.
   - `App.tsx`: snapshot antes del wipe; si falla el snapshot o el wipe de Dexie, cierra sesión y no mezcla cuentas.

5. **Tests**
   - `accountSnapshot.test.ts` (nuevo), ampliaciones en `sync.parity.test.ts`, `auth.test.ts`; mock `getDocsFromServer` en `sync.borrados.test.ts`.

## Riesgos y rollback

- **Sin pérdida**: todo es add-only/merge; no se borran documentos remotos ni claves de otros UIDs.
- **Snapshot**: puede ocupar espacio local; se limpia al borrar cuenta/factory reset. Si falla su creación, se aborta el cambio de cuenta (no se pierde nada).
- **Bump de schema 32**: provoca un bootstrap/sync completo por usuario en el próximo inicio; es merge-only (lectura servidor + unión por id) y ya existe lógica idempotente.
- **Rollback de código**: revertir el deploy; los campos nuevos del manifiesto son ignorados por versiones previas; Dexie v32 deja la tabla `accountSnapshots` sin afectar al resto.
- **Riesgo residual**: un dispositivo con el bundle viejo puede seguir usando el flujo anterior hasta actualizar; no se fuerza migración de UID entre correos (por diseño).

## Verificación

- `npx vitest run` (archivos afectados) y luego suite completa.
- `npx tsc --noEmit`, `npm run lint`, `npm run build`, `npm run check:release`.
- Revisar `git diff --stat` y working tree antes de commit.
