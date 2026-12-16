# Plan técnico: Paridad de dominios y migración sin pérdida (021)

## Enfoque

1. Ampliar la sincronización existente a las tres tablas propias que faltaban, reutilizando `SYNC_TABLES`, la cola y `applyDownloadPolicy`.
2. Encolar las escrituras que no lo hacían.
3. Forzar una reconciliación única en `autoRestore` mediante `bootstrapUserBackup` + bump de `SCHEMA_VERSION`; el bootstrap ya hace `syncAll` (descarga-merge + subida merge por id) y verifica manifiesto.
4. Publicar el mismo `dist` en ambos dominios (Cloudflare Pages por CI y Netlify por despliegue manual).

## Datos y política de sincronización

| Tabla                 | id          | Política descarga                      | Escritura                                                    |
| --------------------- | ----------- | -------------------------------------- | ------------------------------------------------------------ |
| `hydrationBottleLogs` | `id` (UUID) | append-only (`ADD_ONLY`/`APPEND_ONLY`) | `writeHydrationLog` encola                                   |
| `hydrationBottles`    | `id`        | LWW por `updatedAt`                    | `saveBottleConfigs` encola                                   |
| `customFoods`         | `id`        | LWW por `updatedAt`                    | `create/updateCustomFood` encolan; borrar registra tombstone |

- `writeHydrationLog` escribe `hydrationBottleLogs` + espejo `hydrationLogs` y encola ambas con el mismo id.
- Los defaults de botellas se siembran con `updatedAt` fijo antiguo (`1970-01-01T00:00:00.000Z`) para no ganar por LWW a una configuración real remota.
- `SCHEMA_VERSION` del manifiesto pasa de 30 a 31. `bootstrapUserBackup` solo hace trabajo si no hay manifiesto, está incompleto/marcado `dirty` o tiene esquema distinto; luego vuelve a ser no-op.
- `autoRestore` llama `bootstrapUserBackup(uid)` best-effort después del restore/cola y antes de cualquier retorno temprano por throttle (en segundo plano cuando el restore está throttled para no bloquear el arranque); si `restoreUserData` falla/está offline, no ejecuta bootstrap. `new-account` también pasa por bootstrap para subir datos locales preexistentes.
- `syncAll` ya descarga y aplica política antes de subir con `setDoc(..., { merge: true })` por id; union de rutinas en `meta/routines` con `mergeRoutines`.

## Migración de usuarios

### Con cuenta (recomendado)

1. Abrir `https://altheafit.netlify.app/` actualizado e iniciar sesión con la misma cuenta. El bootstrap sube los datos locales que antes eran solo locales.
2. Esperar “Sincronizado” (o Perfil → Sincronizar ahora). Opcional: exportar respaldo JSON desde Perfil.
3. Abrir `https://altheafit.pages.dev/` con la misma cuenta: `restoreUserData` baja y mergea todo.
4. No borrar datos de Netlify ni usar reinicio de fábrica.

### Sin cuenta (anónimo)

Los datos viven solo en el navegador del origen. Exportar JSON en `altheafit.netlify.app` (Perfil → Tus datos → Respaldo JSON) e importar/combinar en `altheafit.pages.dev`. No hay sincronización automática sin identidad.

## Despliegue

- Cloudflare Pages: push a `main` → CI construye, testea y publica `dist`.
- Netlify: el auto-deploy de GitHub está bloqueado por créditos (`Skipped due to account credit usage exceeded`) y el despliegue manual por API/CLI también responde `403 Account credit usage exceeded - new deploys are blocked until credits are added`. El sitio sigue en el bundle viejo; cuando el propietario desbloquee créditos (o se renueve el período el 2026-12-29), desplegar el mismo `dist` con `--no-build --dir dist`, usando el token local sin imprimirlo ni commitearlo. No redirigir Netlify a `pages.dev` ni usar snippets mientras el service worker viejo precachee `index.html`.
- Verificar que ambos dominios sirven el mismo `index.html`, entry bundle y assets; ejecutar `npm run verify:deploy -- <url>`.

## Archivos

- `src/services/sync/syncTables.ts`
- `src/services/firebase/sync.ts`
- `src/services/firebase/backupManifest.ts`
- `src/services/recovery/hydrationBottles.ts`
- `src/services/recovery/recoveryService.ts`
- `src/services/storage/customFoodStore.ts`
- Tests nuevos/actualizados: `sync.test.ts`, `sync.parity.test.ts`, `isolation.test.ts`, `hydrationBottles.test.ts`, `customFoodStore.test.ts`.

## Verificación

- `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`, `npm run check:release`.
- Test de migración: datos locales Netlify → bootstrap sube → base vacía → restore recupera entrenamientos, series, hidratación, botellas, macros, alimentos personalizados, perfil y rutinas (`activeId` y días).
- Test de throttle + esquema viejo: `autoRestore(false)` llama bootstrap y sube aunque el restore esté throttled.
- Test de defaults de botellas: no pisan configuración remota real.
- Verificación en vivo de ambos dominios y assets.

## Rollback / conservación

- Cambios aditivos de código; no hay migración destructiva de IndexedDB ni borrado de colecciones.
- Si un sync falla, los datos locales y la cola permanecen; el manifiesto queda `incomplete`/`dirty` y se reintenta.
- Rollback de código: revertir commit del frontend; los documentos nuevos en Firestore son aditivos y no afectan al bundle anterior. Para el manifiesto, el esquema 31 solo hace que el build viejo (30) vuelva a hacer bootstrap una vez, sin borrar datos.

## Riesgos

- Netlify puede seguir sin auto-deploy por créditos; cada release requiere despliegue manual o configurar CI con `NETLIFY_AUTH_TOKEN`.
- Usuarios anónimos no migran solos; dependen de exportar/importar JSON.
- Si un dispositivo Netlify antiguo sembró defaults de botellas con fecha posterior a una configuración remota real y no la editó explícitamente, LWW podría preferir esos defaults; el seed nuevo con fecha fija evita que vuelva a ocurrir.
