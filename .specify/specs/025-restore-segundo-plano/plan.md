# Plan de implementación — 025 Restore en segundo plano

## Enfoque

Un solo archivo de producción: `src/App.tsx`, handler `onUser`. Sin tocar `sync.ts`, la cola ni el schema.

## Cambios

1. **Liberación inmediata con locales**: después del guard `restoringUids`, si `!restoreFirst` → `setAuthChecked(true)` (la app entra ya). Si `restoreFirst` → `setAppRecovery('restoring')` como hoy, después de importar `sync`.
2. **Migración Netlify**: quitar el `setAppRecovery('restoring')` redundante dentro de `migrateOriginToPages` (en modo bloqueo ya se está en `'restoring'`; en modo fondo no se debe bloquear).
3. **Fallo (`incomplete`/`failed`)**: `setAppRecovery(localData ? 'offline-with-local-data' : 'recovery-required')` + liberar `authChecked` si hay locales (mismo patrón de la rama `offline` existente).
4. **Catch externo**: liberar `restoringUids` en el catch (evita uid trabado en el coordinador) y bloquear solo si `restoreFirst` (sin locales).

## Tests

- `src/App.restauracion.test.tsx` (nuevo): renderiza `App` con mocks de config/auth/sync/gate/páginas.
  1. locales + `autoRestore` pendiente → Inicio visible, sin "Recuperando tus datos", `autoRestore` llamado con `(uid, false)`.
  2. sin locales + pendiente → pantalla "Recuperando tus datos", sin Inicio.
  3. locales + `failed` → Inicio visible, sin pantalla de recuperación.
  4. sin locales + `failed` → "No pudimos recuperar tu información", sin Inicio (regla de cero pérdida intacta).

## Riesgos y rollback

- **Datos**: no se toca ninguna ruta de escritura/borrado; el restore sigue siendo solo-descarga con LWW. Rollback: revert del commit (solo UI en `App.tsx`).
- **Riesgo residual**: con perfil local ausente pero otros datos presentes y uid sin sello, el gate puede mostrar el onboarding un instante hasta que baje el perfil (`gateTick` lo corrige). Ventana de milisegundos read→put durante la descarga: preexistente igual en los restores en segundo plano actuales.
