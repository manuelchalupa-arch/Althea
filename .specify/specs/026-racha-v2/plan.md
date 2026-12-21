# Plan de implementación — 026 Racha v2 (prompt SPEC 025)

## Enfoque

Cambios aditivos y mínimos. El motor v1 (`computeStreak`) queda intacto para el interruptor apagado; se agrega `computeStreakV2` en el mismo archivo con las constantes de penalidad en un solo lugar. La única migración de base es `db.version(35).stores({ streakRestMarks: 'id, date' })`.

## Cambios

1. **Motor (`src/services/streak/streak.ts`)**: `computeStreakV2` con cuota semanal (mapa opcional `weekRestQuota`, fallback inferido de `plannedRest`), marcas `restMarked` en `StreakDay`, penales suaves (`FIRST_MISS_PENALTY=0`, `MISS_PENALTY=5`, `CONSECUTIVE_MISS_PENALTY=10`) y estado `atRisk`/`consecutiveMisses`. `computeStreak` v1 sin cambios de comportamiento.
2. **Feature flag (`src/services/streak/streakFeature.ts`)**: `isStreakV2Enabled()` lee `import.meta.env.VITE_FEATURE_STREAK_V2 !== '0'`. Declarar en `src/vite-env.d.ts`. Documentar en `.env.example`, `.env.production.example`, `.env.staging.example`.
3. **Datos (`src/services/streak/streakData.ts`)**:
   - leer `streakRestMarks` activas (`!canceledAt`);
   - armar días con `restMarked`, pausas y plan;
   - calcular `R` por semana lunes–domingo desde `getTrainingDayForDate` (solo fechas ≥ `cycle.startDate`);
   - `loadStreak()` usa v2 o v1 según flag; expone `restQuota` (límite, usados, estado de hoy, puede marcar) en v2;
   - `markRestToday()` / `cancelRestToday()`: solo hoy; validan cuota; escriben `streakRestMarks` (id = fecha) y encolan sync (`enqueueForCurrentUser`);
   - `cancelRestToday` completa `canceledAt`, nunca borra.
4. **Base (`src/services/storage/db.ts`)**: tipo `StreakRestMark`, declaración de tabla y `this.version(35).stores({ streakRestMarks: 'id, date' })`. No se tocan versiones 1–34 ni upgrades.
5. **Sync/backup**: agregar `streakRestMarks` a `SYNC_TABLES`, `APPEND_ONLY`, `RESOURCE_REGISTRY` con `deletions: 'none'`, y a `ADD_ONLY` en `sync.ts`. Backup (`bootstrapUserBackup`) y restore lo toman genéricamente de `SYNC_TABLES`. Reglas Firestore: la regla genérica `users/{uid}/{document=**}` ya restringe al dueño; se agrega test de reglas.
6. **Export/import (`exportImport.ts`)**: agregar `streakRestMarks?` opcional a `ExportData`, `collectAllData`, `migrateExportData` (tabla aditiva), validación v4/v5 (tabla aditiva opcional: copias viejas sin la tabla siguen siendo válidas; si está declarada se valida su conteo), `detectConflicts`, `applyImport`, `verifyImport`, preview. Se conserva `version: 5` y `schemaVersion: 29` para no romper clientes/copias previas; el export nuevo incluye la tabla y conteo.
7. **UI (`Racha.tsx`)**: con flag activo muestra contador de descansos, botón "Hoy descanso" (diálogo de confirmación accesible `useDialogA11y`), estado "Racha en riesgo", y "Cancelar marca" si ya se marcó hoy. Sin flag, render idéntico al anterior.
8. **Tests**:
   - `streak.test.ts`: v1 intacto + v2 (cuota, descanso marcado, excedente, penales suaves, piso, fichas, pausa, propiedad v2 ≥ v1 con PRNG determinista).
   - `streakData.test.ts`: cuota semanal (semana incompleta, cambio de rutina a mitad de semana, pausa), marcas solo hoy, cuota agotada, cancelación vía `canceledAt`, flag apagado.
   - Nuevo `streakMigration.test.ts`: DB v34 con datos → abre v35 → datos intactos + tabla nueva; rollback lógico con flag off sin mutar datos.
   - Sync/export/backup: registro en `SYNC_TABLES`, export/import con `streakRestMarks`, compatibilidad con copia v5 antigua sin la tabla, sync append-only + manifiesto.
   - Reglas en emulador: dueño escribe/lee su `streakRestMarks`; otro usuario no; payload inválido de `publicRanking` en fase 027.
   - `Racha` componente: a11y (botón/diálogo) y comportamiento (marcar, confirmar, cancelar, cuota agotada, riesgo).

## Migración y rollback

- **Migración v34 → v35**: solo se agrega el store `streakRestMarks` (`id, date`); ninguna tabla ni fila existente se modifica. Test con base v34 preexistente y verificación de conteos/contenido antes y después.
- **Rollback funcional**: `VITE_FEATURE_STREAK_V2=0` restaura el cálculo v1 y oculta la UI nueva; los datos de `streakRestMarks` quedan intactos (no se borran). Rollback de código: revertir cambios deja la tabla huérfana sin afectar la app (no hay downgrade de versión Dexie en producción sin backup/restore; documentado).
- **Impacto**: cero cambios a cuentas, rutinas, sesiones, perfil o sync existente; tabla nueva aislada.

## Riesgos residuales

- `streakRestMarks` es append-only en descarga LWW (`ADD_ONLY`): la cancelación en otro dispositivo con la misma fila ya descargada no pisa la copia local hasta un restore completo; se documenta como límite conocido del patrón append-only.
- `schemaVersion` de export sigue en 29 y `SCHEMA_VERSION` de backup en 32 (preexistentes, desfasados respecto de Dexie v35); no se cambian para no romper validaciones ni clientes previos.
- Reglas de emulador solo verificables si el emulador local está disponible; si no, se documenta como no verificado.
