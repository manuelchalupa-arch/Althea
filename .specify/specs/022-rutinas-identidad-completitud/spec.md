# Feature Specification: Rutinas por UID, copia local y completitud de respaldo (022)

**Feature Branch**: `022-rutinas-identidad-completitud`

**Created**: 2026-12-18

**Status**: Implementada

**Input**: "Las rutinas no se comparten entre Netlify y Pages para el mismo correo; mejorar y actualizar la comprobación y completitud de cada aspecto técnico relevante de la información de los usuarios."

## Contexto

- La identidad real es el UID de Firebase Auth, no el correo. `users/{uid}` está aislado por reglas; el mismo correo puede tener varios UID (Google vs contraseña, cuenta recreada, cuentas históricas).
- Las rutinas viven embebidas en `users/{uid}/meta/routines` (lista + `activeId`), fuera de `SYNC_TABLES` (34 tablas). `routineDays`/`routineExercises` están vacías.
- Al cambiar de UID en el mismo navegador, `App.tsx` limpia Dexie y claves `rutinas:*` antes de restaurar el UID nuevo. Sin copia previa, un fallo de restauración deja al usuario sin datos locales.
- `backupManifest` no incluía rutinas; `verifyBackupComplete` no las verificaba; `restoreUserData` silenciaba errores del bloque de rutinas; `syncAll` leía `meta/routines` de caché y subía una lista que podía pisar una rutina agregada en otro dispositivo; las versiones archivadas no se sincronizaban.
- No se hace merge automático por correo: el email del perfil es editable y permitiría heredar datos ajenos. La recuperación entre UIDs distintos queda manual y controlada.

## User Scenarios & Testing

### User Story 1 — Volver a una cuenta no pierde lo local (P1)

Un usuario cambia de cuenta (UID distinto) en el mismo navegador. Antes del wipe se guarda una copia local de seguridad del UID anterior. Al volver a ese UID, si la nube no tiene algún dato local (rutinas, perfil, cola pendiente, tombstones), se recupera desde la copia y se vuelve a subir.

**Independent Test**: sembrar rutina/perfil/cola, crear snapshot, limpiar local con `preserveSnapshots`, limpiar remoto y ejecutar `autoRestore(uid, true)`: estado `restored`, rutina local y remota presentes, manifiesto completo.

### User Story 2 — El respaldo declara y verifica las rutinas (P1)

`bootstrapUserBackup` verifica contra el servidor que todos los ids locales de rutina (incluidas versiones archivadas) existen en `meta/routines` y guarda en el manifiesto cantidad, ids, `activeId` y estado. `verifyBackupComplete` falla si falta una rutina declarada, si el `activeId` no existe o si el estado no es `uploaded`.

**Independent Test**: bootstrap con rutina visible + archivada → manifiesto con ambos ids; borrar una rutina del remoto → `verifyBackupComplete` devuelve `complete:false`.

### User Story 3 — Sincronizar rutinas nunca pisa lo remoto (P1)

`syncAll` lee `meta/routines` desde el servidor. Si la lectura falla, no sube rutinas (marca `downloadFailed`/`uploadFailed`) para no reemplazar la lista con una versión incompleta. El merge incluye versiones archivadas y respeta tombstones.

**Independent Test**: `mergeRoutines` conserva local+remoto, LWW por `updatedAt` y tombstones; `syncAll` no escribe `meta/routines` si la lectura remota falla.

### User Story 4 — Método de login distinto se explica (P1)

Si el correo ya existe con otro proveedor, el login muestra un mensaje claro indicando usar el método original, en lugar de un error genérico.

**Independent Test**: `toMessage('auth/account-exists-with-different-credential', ...)` menciona "otro método".

### Edge Cases

- **Cambio de cuenta con IndexedDB lleno/bloqueado**: si no se puede crear la copia local, no se borra nada y se cierra sesión para no perder datos ni mezclar cuentas.
- **Wipe de Dexie fallido**: si `dexieDeleted=false`, se cierra sesión sin restaurar el UID nuevo.
- **Borrado de cuenta**: elimina solo los snapshots del UID borrado. **Factory reset**: limpia todos los snapshots locales.
- **Rutina borrada explícitamente**: el tombstone del snapshot impide que la copia la resucite.
- **Snapshot de otro UID**: nunca se aplica a la cuenta actual.
- **Rutinas sin `meta/routines` remoto** (cuenta sin rutinas): manifiesto completo con `routinesCount=0`, `routinesIds=[]`, `routinesStatus=uploaded`.
- **Manifiesto anterior (schema 31)**: `SCHEMA_VERSION` sube a 32; el próximo bootstrap reconcilia una vez y completa las rutinas.

## Requirements

- **FR-001**: La identidad de datos sigue siendo el UID; no se implementa merge automático por correo.
- **FR-002**: Antes de limpiar por cambio de cuenta se DEBE crear una copia local (`accountSnapshots`, Dexie v32) con tablas de usuario y claves de usuario; el wipe de cambio de cuenta la preserva.
- **FR-003**: La copia se recupera solo para el mismo UID (rutinas + versiones archivadas, `activeId`, perfil si falta, cola pendiente y tombstones); nunca cruza cuentas.
- **FR-004**: Si no hay copia o el wipe de Dexie falla, no se restaura el UID nuevo y se cierra sesión.
- **FR-005**: `syncAll` DEBE leer `meta/routines` con `getDocsFromServer`; si falla, no sube rutinas. La unión incluye rutinas archivadas.
- **FR-006**: `bootstrapUserBackup` DEBE verificar en el servidor que todo id local de rutina está en `meta/routines` y escribir resumen de rutinas en el manifiesto; sin eso el manifiesto no queda `complete`.
- **FR-007**: `verifyBackupComplete` DEBE exigir `routinesStatus='uploaded'`, todos los `routinesIds` presentes remotamente y `routinesActiveId` válido.
- **FR-008**: `restoreUserData` DEBE reportar `routinesError` y `backupComplete=false` si falla la aplicación local de rutinas; no debe devolver `new-account` si hubo error de rutinas.
- **FR-009**: `localUserDataEmpty` DEBE considerar rutinas reales en `routineStore`.
- **FR-010**: La migración legacy `rutinas:list` no DEBE pisar rutinas existentes en `routineStore`.
- **FR-011**: El login DEBE mapear `auth/account-exists-with-different-credential` a un mensaje accionable.
- **FR-012**: Borrado de cuenta y factory reset DEBEN limpiar los snapshots correspondientes; el cambio de cuenta no.

## Success Criteria

- Tests nuevos/actualizados: snapshot (crear, preservar, recuperar, no cruzar UID, tombstone), manifiesto con rutinas (visibles + archivadas, falta → incompleto), recuperación end-to-end tras cambio de cuenta, `toMessage`, wipe selectivo.
- `tsc`, lint, suite completa, build y `check:release` en verde.
- Sin cambios destructivos en datos remotos: todo es aditivo/merge-only.

## Key Entities

- **Rutina**: `RoutineData` en `routineStore`; versiones archivadas (`archived:true`, id `{id}-vN`).
- **`meta/routines`**: `{ list: RoutineData[], activeId, updatedAt }` por UID.
- **Snapshot local**: `AccountSnapshotRow` (`uid`, `createdAt`, `tables`, `localStorage`, `complete`).
- **Manifiesto**: `UserBackupManifest` + `routinesCount/routinesIds/routinesActiveId/routinesStatus`.
