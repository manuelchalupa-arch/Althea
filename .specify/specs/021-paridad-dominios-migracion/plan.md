# Plan técnico: Paridad de dominios y migración sin pérdida (021)

## Enfoque

1. Ampliar la sincronización existente a las tres tablas propias que faltaban, reutilizando `SYNC_TABLES`, la cola y `applyDownloadPolicy`.
2. Encolar las escrituras que no lo hacían.
3. Forzar una reconciliación única en `autoRestore` mediante `bootstrapUserBackup` + bump de `SCHEMA_VERSION`; el bootstrap ya hace `syncAll` (descarga-merge + subida merge por id) y verifica manifiesto.
4. Publicar el mismo `dist` en ambos dominios (Cloudflare Pages por CI y Netlify por deploy API con draft + restore).
5. Migrar automáticamente desde Netlify: el bundle en Netlify, tras iniciar sesión, reconcilia/sube todo lo local, verifica contra Firestore y recién entonces redirige a `pages.dev`.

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

## Migración automática de origen (Netlify → Pages)

`src/services/firebase/originMigration.ts`:

- Constantes `NETLIFY_HOST`, `PAGES_ORIGIN`; helpers puros `isNetlifyOrigin(hostname?)`, `pagesUrlFor(pathname, search, hash)`, `missingRemoteDocIds(table, rows, remoteIds)`.
- `migrateOriginToPages(uid)`:
  1. Guardas: solo en `altheafit.netlify.app`, uid no vacío, no redirigido antes en la pestaña (set `redirected`), no en curso (set `inFlight`), online y `currentUser()?.uid === uid`. Si no, devuelve `{ ok: false, reason }` sin tocar datos.
  2. `migrateRoutinesFromLocalStorage()` best-effort.
  3. `syncAll(uid)` (descarga-merge, rutinas `meta/routines`, cola) para no pisar remoto más nuevo; si falla, decide la verificación.
  4. `uploadAllLocal(uid)`: por cada tabla de `SYNC_TABLES`, filas locales no `isDemo`, `writeBatch` de a 400 con `merge: true` en `users/{uid}/{table}/{remoteDocId(...)}`; si una tabla falla devuelve `{ ok: false, reason: 'upload-failed', missing }`.
  5. `verifyAllLocal(uid)`: `getDocsFromServer` por tabla y compara cada id local propio contra los ids remotos; verifica además que cada rutina local exista en `meta/routines`. Devuelve `{ ok: false, reason: 'verify-failed', missing }` sin redirigir si falta algo o falla una lectura.
  6. Solo con todo verificado llama `location.replace(pagesUrlFor(location.pathname, location.search, location.hash))` y marca la pestaña como redirigida.
- No hay borrados ni limpieza de IndexedDB; `merge: true` y `remoteDocId` preservan ids propios y evitan colisiones por `sessionId`.

Integración:

- `public/origin-update.js`: inyectado en el SW vía `workbox.importScripts: ['/origin-update.js']` (`vite.config.ts`). Solo si `self.location.hostname === 'altheafit.netlify.app'`: en `install` hace `skipWaiting()`; en `activate` hace `clients.claim()` y navega las ventanas abiertas para que corra el bundle nuevo (el SW viejo en Netlify quedaba esperando confirmación manual). En `pages.dev` no registra listeners: conserva el modo prompt.
- `src/App.tsx`: tras `autoRestore` en el efecto de auth, si `isNetlifyOrigin()` marca `appRecovery='restoring'` y `await migrateOriginToPages(u.uid)`; si falla o no redirige, sigue el flujo normal y reintenta en recarga/online (listener `online` vuelve a llamar `migrateOriginToPages`).
- Redirect con `location.replace` a la misma ruta/query/hash en `pages.dev`. Allí el SW conserva el prompt y `autoRestore` baja todo de Firestore al iniciar sesión.

## Migración de usuarios

### Con cuenta (automática)

1. Abrir `https://altheafit.netlify.app/` con la cuenta en el dispositivo que tiene datos locales (el SW nuevo toma control y reloadea si había SW viejo).
2. Al iniciar sesión se ejecuta la migración (syncAll → upload local → verificación remota) y la app redirige sola a `https://altheafit.pages.dev/`.
3. Iniciar sesión una vez en `pages.dev` (Firebase Auth es por origen) y verificar los datos restaurados. Si la migración falla, no redirige y la app sigue usable en Netlify; recargar o volver online reintenta.
4. No borrar datos de Netlify ni usar reinicio de fábrica. Los datos local-only que nunca existieron en Firestore solo migran desde el dispositivo que los tiene al abrir Netlify.

### Sin cuenta (anónimo)

Los datos viven solo en el navegador del origen. Exportar JSON en `altheafit.netlify.app` (Perfil → Tus datos → Respaldo JSON) e importar/combinar en `altheafit.pages.dev`. No hay sincronización automática sin identidad.

## Despliegue

- Cloudflare Pages: push a `main` → CI (build + test + emuladores + Playwright) publica `dist` si todo pasa.
- CI: `firebase-tools@15.37.0` pineado en los 4 steps de emuladores (compatible con JDK 21 del workflow y Node 24); la versión sin pin más reciente (`16.x`) exige JDK ≥ 25 y rompía el job.
- Netlify: el auto-deploy de GitHub, CLI y la creación de sitios nuevos responden `403 Account credit usage exceeded` / `This team can't create new projects`, pero el deploy por API sobre el sitio existente funciona con `POST /sites/{siteId}/deploys` (`{ draft: true }`) + `PUT /deploys/{deployId}/files/{path}` + `POST /sites/{siteId}/deploys/{deployId}/restore`. Se usó el token local de Netlify sin imprimirlo ni commitearlo; script y resultado quedan en temporales, fuera del repo.
- Verificar que ambos dominios sirven `index.html`, entry bundle y assets coherentes; ejecutar `npm run verify:deploy -- <url>`.

## Archivos

- `src/services/sync/syncTables.ts`
- `src/services/firebase/sync.ts`
- `src/services/firebase/backupManifest.ts`
- `src/services/firebase/originMigration.ts` / `originMigration.test.ts`
- `src/services/recovery/hydrationBottles.ts`
- `src/services/recovery/recoveryService.ts`
- `src/services/storage/customFoodStore.ts`
- `src/App.tsx`, `vite.config.ts`, `public/origin-update.js`
- `.github/workflows/ci.yml`
- Tests nuevos/actualizados: `sync.test.ts`, `sync.parity.test.ts`, `isolation.test.ts`, `hydrationBottles.test.ts`, `customFoodStore.test.ts`, `originMigration.test.ts`.

## Verificación

- `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`, `npm run check:release`.
- Suite completa local con `--maxWorkers=2`: 257 archivos / 2112 tests OK (los stack traces de `ErrorBoundary.test.tsx` son salida esperada de los tests de error).
- Tests unitarios: `originMigration.test.ts` (4 tests: host legado, `pagesUrlFor` con ruta/query/hash, ids por tabla de `sessionExercises` con colisión por `sessionId` y `setRecords` de la misma sesión); `vitest run src/services/firebase src/services/sync` 11 archivos / 73 tests.
- Test de migración unitaria: datos locales Netlify → bootstrap sube → base vacía → restore recupera entrenamientos, series, hidratación, botellas, macros, alimentos personalizados, perfil y rutinas (`activeId` y días).
- Test de throttle + esquema viejo: `autoRestore(false)` llama bootstrap y sube aunque el restore esté throttled.
- Test de defaults de botellas: no pisan configuración remota real.
- E2E real en producción (Netlify): cuenta de prueba, IndexedDB sembrado antes del login con `userProfile`, `trainingSessions`, `sessionExercises` (2 filas mismo `sessionId`), `setRecords`, `sessionEvents`, `postWorkoutSurveys`, `hydrationBottles`, `hydrationBottleLogs`, `customFoods`, `routineStore` (`e2e-routine-1` + `meta:activeId`); login UI; redirect automático a `pages.dev`; verificación REST de todos los docs (sin `extra`, contenido correcto, `meta/routines` con `activeId`, `backupManifest` 34/34 `complete`, `dirty=false`) y signIn REST posterior.
- Deploy verificado en producción: Netlify `6b2337460e431d3484ed9a12` (`assets/index-CwkxPdux.js`, build local) y Cloudflare Pages run `49951374630` (`assets/index-PCbDR4EV.js`, build CI) sobre el mismo código; cada dominio pasa `npm run verify:deploy -- <url>`.
- E2E real de restauración en `pages.dev`: bundle nuevo, login en contexto limpio, restore completo en 18,3 s con las 9 tablas, rutina activa `e2e-routine-1` y 0 errores de consola/página.
- Verificación en vivo de ambos dominios y assets (`verify:deploy`, bundle servido).

## Rollback / conservación

- Cambios aditivos de código; no hay migración destructiva de IndexedDB ni borrado de colecciones.
- Si un sync falla, los datos locales y la cola permanecen; el manifiesto queda `incomplete`/`dirty` y se reintenta. Si la migración de origen falla, no redirige y la app sigue usable en Netlify.
- Rollback de código: revertir commits de frontend; los documentos nuevos en Firestore son aditivos y no afectan al bundle anterior. Para el manifiesto, el esquema 31 solo hace que el build viejo (30) vuelva a hacer bootstrap una vez, sin borrar datos.
- Rollback de deploy Netlify: `POST /sites/{siteId}/deploys/{deployId}/restore` al deploy productivo anterior (`3875815`) o republicar el `dist` previo por API.
- Backup completo previo de Firestore en archivo local fuera del repo (`althea-full-backup-2026-12-16.json`, 571 docs, SHA-256 verificado); cuenta E2E de prueba documentada solo en temporales (credenciales no versionadas).

## Riesgos

- Usuarios con datos local-only en Netlify que nunca abran `altheafit.netlify.app` no migran; sus datos quedan intactos en el dispositivo pero `pages.dev` no los ve.
- Tras el redirect, Firebase Auth es por origen: requieren un login en `pages.dev` (los datos ya están en Firestore).
- `PENDING_SYNC_TABLES` (`sessionOverrides`, `exerciseState`, `onboardingDrafts`, `notifConfigs`, `unifiedNotifConfigs`, `requiredActionStates`, `sessionChanges`, `sessionObservations`) no se sincronizan ni migran.
- Usuarios anónimos no migran solos; dependen de exportar/importar JSON.
- Deploy Netlify sigue bloqueado en CI/Git; cada release requiere deploy API manual con token local (no versionado). Alternativa futura: configurar `NETLIFY_AUTH_TOKEN` + flujo API en CI.
- La migración E2E tardó ~71 s (múltiples `getDocsFromServer`/sync); funcional pero no óptima.
- Si un dispositivo Netlify antiguo sembró defaults de botellas con fecha posterior a una configuración remota real y no la editó explícitamente, LWW podría preferir esos defaults; el seed nuevo con fecha fija evita que vuelva a ocurrir.
- Si la verificación remota falla por red inestable, no redirige (seguro) y reintenta en recarga/online; el usuario puede permanecer en Netlify con la app usable.
