# Feature Specification: Restore de Firebase en segundo plano (025)

**Feature Branch**: `main` (entrega directa)

**Created**: 2026-12-19

**Status**: Implementado y verificado

**Input**: "Al entrar a la app aparece una pantalla completa 'Recuperando tus datos' (Firebase) que hace perder tiempo de uso. Debe ocurrir en segundo plano mientras el usuario usa la app, sin perder datos de Firebase ni del usuario."

## Contexto

- `Layout` en `src/App.tsx` muestra `AppRecoveryScreen` a pantalla completa cuando `appRecovery` es `'restoring'` o `'recovery-required'`, o cuando `authChecked` es false.
- En el handler `onUser`, `setAppRecovery('restoring')` se seteaba **incondicionalmente** antes de `autoRestore(uid, restoreFirst)`: toda la descarga (~34 tablas con `getDocsFromServer`) tapaba la app aunque ya hubiera datos locales.
- El propio código ya documentaba la intención contraria (comentario en `onUser`: "si ya hay datos locales, el restore corre en segundo plano y no demora la entrada") y ya existen restores en segundo plano sin bloqueo: `visibilitychange`, evento `online` y throttle de 5 min (`AUTO_RESTORE_MS`).
- **Cero pérdida de datos**: `restoreUserData` es solo descarga (P0-E) y mezcla con `applyDownloadPolicy` (LWW por `updatedAt`; tablas `ADD_ONLY` conservan siempre lo local); nunca borra ni resetea.

## User Scenarios & Testing

### User Story 1 — Entrar con datos locales sin esperar (P1)

Con datos locales (perfil/sesiones/rutinas existentes), al iniciar la sesión la app queda usable de inmediato y el restore corre en segundo plano; no aparece la pantalla "Recuperando tus datos".

**Independent Test**: `App.restauracion.test.tsx` — con `localUserDataEmpty=false` y `autoRestore` pendiente, se renderiza Inicio y no hay texto "Recuperando tus datos".

### User Story 2 — Dispositivo nuevo o cambio de cuenta sigue bloqueando (P1)

Sin datos locales (dispositivo nuevo, o tras el wipe de cambio de cuenta con copia previa) el bloqueo se mantiene: el perfil debe bajar antes del gate de onboarding. Si el restore falla sin locales, sigue el bloqueo "No pudimos recuperar tu información" con reintento; nada se borra.

**Independent Test**: con `localUserDataEmpty=true` y `autoRestore` pendiente/fallido, se muestra la pantalla de recuperación y NO Inicio.

### User Story 3 — Fallo de restore con locales no bloquea (P2)

Si el restore falla o queda incompleto pero hay datos locales, la app sigue usable (mismo criterio que el estado `offline-with-local-data`); los reintentos automáticos en `visibilitychange`/`online` siguen corriendo.

**Independent Test**: con locales y `autoRestore='failed'`, Inicio queda visible y no aparece ninguna pantalla de recuperación.

### Edge Cases

- Cambio de cuenta con wipe: `restoreFirst=true` → bloqueo preservado (ruta crítica de cero pérdida).
- Excepción antes/durante `autoRestore`: sin locales → bloqueo con reintento (como hoy); con locales → sin bloqueo. El uid se retira del coordinador `restoringUids` también en el catch (evita que un fallo deje la cuenta "en restauración" para siempre).
- Gate de onboarding: se re-evalúa con `gateTick` al terminar el restore. Riesgo acotado: con perfil local ausente pero otros datos presentes, el usuario podría ver el onboarding un instante antes de que baje el perfil (se corrige solo).

## Requirements

- **FR-001**: Con datos locales, liberar `authChecked` antes de esperar `autoRestore`; no setear `'restoring'`.
- **FR-002**: Con `restoreFirst=true` (local vacío o tras wipe) conservar el bloqueo `'restoring'` exactamente como hoy.
- **FR-003**: En `incomplete`/`failed`/excepción, bloquear solo si no hay datos locales; con locales, no bloquear.
- **FR-004**: No cambiar `restoreUserData`, `autoRestore`, `applyDownloadPolicy` ni la cola: la política de mezcla que evita pérdida queda intacta.
- **FR-005**: Cero pérdida: ninguna operación de borrado/limpieza nueva; rutas de wipe de cambio de cuenta intactas.

## Out of scope

- Indicador visual de "sincronizando en segundo plano" (no pedido).
- Cambios en la política de mezcla/cola de sincronización.
