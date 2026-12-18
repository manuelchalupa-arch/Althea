# RELEASE — Informe de producción

> **ESTADO FINAL: PUBLICADO el 2026-10-20 → https://altheafit.netlify.app**
> (Frontend en Netlify · Backend Firebase `althea-4b1d0` · Hosting Firebase deshabilitado, ver §6)
> Ver §6 (Release ejecutado) al final. El §1–§5 que siguen son el análisis del
> intento bloqueado del 2026-10-10, conservado como histórico.

| Dato                       | Valor                                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------- |
| Fecha del intento          | 2026-10-10                                                                              |
| Commit en árbol de trabajo | `1fb12f7` (`1fb12f7ca5ea8113b155f2207b024e1aff231471`) — **59 archivos SIN COMMITTEAR** |
| Entorno objetivo           | producción (Firebase Hosting + Cloudflare Worker `althea-proxy-production`)             |
| **Resultado del intento**  | **BLOCKED — no se desplegó nada** (superado por el release del 2026-10-20, §6)          |

Ningún comando de despliegue fue ejecutado. No se corrieron
`worker:deploy:production`, `worker:secret:production`, `worker:kv:production`,
`deploy:hosting:production` ni ningún deploy de `firestore.rules`.

---

## 1. Condiciones previas (§1) — veredicto real

| #   | Condición                                                    | Veredicto              | Evidencia                                                                                                                                                                                                |
| --- | ------------------------------------------------------------ | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | CI verde                                                     | **FAIL**               | 59 archivos modificados sin commitear; el CI no puede haber corrido sobre este código                                                                                                                    |
| 2   | Staging validado (Auth/Firestore/Worker/CORS/Coach/PWA)      | **FAIL**               | Sólo el Worker de staging está validado (28 PASS). Auth E2E, aislamiento Firestore, Hosting, CSP live, PWA y Coach remoto siguen `NOT VALIDATED`                                                         |
| 3   | Clave Groq histórica sustituida + nueva en los Workers       | **FAIL**               | `worker:staging:preflight` → `GROQ_API_KEY_NOT_SET_ON_WORKER`; el Worker de staging responde 503 fail-closed                                                                                             |
| 4   | Clave antigua de Groq revocada                               | **FAIL**               | `docs/INFRAESTRUCTURA.md` §9 → **NOT REVOKED**                                                                                                                                                           |
| 5   | CalorieNinjas revocada o resultado documentado               | **FAIL**               | §9 → **NOT REVOKED**                                                                                                                                                                                     |
| 6   | `.env.production` correcto                                   | **FAIL**               | Sólo contiene `VITE_GROQ_PROXY_URL`; faltan las 6 `VITE_FIREBASE_*` y `FIREBASE_PRODUCTION_PROJECT_ID`                                                                                                   |
| 7   | `CORS_ORIGIN` de producción coincide con los orígenes reales | **NOT VERIFIABLE**     | Está en `https://althea.app,https://www.althea.app`, pero sin proyecto de producción declarado no hay Hosting que lo sirva ni forma de confirmar el dominio real                                         |
| 8   | KV de producción con ID válido y distinto del de staging     | **FAIL**               | `worker/wrangler.production.toml:40` → `REEMPLAZAR_KV_NAMESPACE_ID_PRODUCTION`                                                                                                                           |
| 9   | Durable Object enlazada y migración compatible               | **FAIL** (no aplicado) | El binding y `migrations tag = v1` existen en el toml, pero no se aplicaron a un Worker de producción desplegado. Ojo: si el Worker de producción ya tiene una migración `v1`, el tag debe incrementarse |
| 10  | `check:release` sin secretos en el bundle                    | **PASS**               | 114 archivos revisados, 0 claves; `gsk_` ausente de `dist/`                                                                                                                                              |
| 11  | Guard de despliegue exige autorización                       | **PASS**               | `deploy-hosting.mjs production` → `FAIL-CLOSED` en 3 escenarios (verificado el 2026-10-10)                                                                                                               |

**Cinco condiciones críticas en FAIL. Regla §1 aplicada: no se despliega.**

## 2. Artefactos reales disponibles para rollback

| Artefacto                            | Valor verificado                                                 |
| ------------------------------------ | ---------------------------------------------------------------- |
| Commit                               | `1fb12f7` (con 59 archivos sin commitear — **no es publicable**) |
| Proyecto Firebase de producción      | **desconocido / no declarado**                                   |
| Release de Hosting                   | **no existe** (nunca se desplegó)                                |
| Versión del Worker de producción     | **no desplegada**                                                |
| Worker de staging (único desplegado) | `althea-proxy-staging` · `f38181b8-0a9e-4f2a-9231-0dbd853d8ed6`  |

Sin commit publicado, sin release de Hosting y sin versión de Worker en
producción, **no hay nada que revertir**. Ver `docs/RELEASE_ROLLBACK.md`.

## 3. Protecciones (§4) — estado antes de cualquier release

| Protección                                   | Estado                                                                                           |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Rate limit Durable Object (fuerte)           | implementado y verificado en vivo en **staging** (`X-RateLimit-Mode: durable-object`, límite 20) |
| Rate limit KV (degradado)                    | implementado; namespace de producción **sin crear**                                              |
| CORS fail-closed (allowlist exacta, sin `*`) | implementado en ambos tomls                                                                      |
| CSP + headers de Hosting                     | implementados, con guard en CI (`hostingHeaders.test.ts`)                                        |
| Reglas `firestore.rules` (`users/{uid}`)     | versionadas; **nunca desplegadas** a ningún proyecto real                                        |
| Presupuesto/alertas Firebase y Cloudflare    | **no verificables** desde el repositorio; requieren consola del propietario                      |
| WAF                                          | **no disponible / no configurado**; se mantiene todo el hardening del Worker                     |

## 4. Para desbloquear el release

En orden estricto (§1 → §2 → §3):

1. **Revocar** la clave histórica de Groq y la de CalorieNinjas en sus consolas, y reportar el resultado real.
2. Completar el **staging**: `npm run setup:environments`, `npm run worker:secret:staging`, deploy de Hosting + `firestore.rules`, y pasar `staging:auth:e2e`, `staging:firestore:e2e`, `staging:http:smoke`, `staging:hosting:check` y `staging:pwa:check`.
3. **Committer** los 59 archivos pendientes y ver CI verde sobre ese commit.
4. Completar `.env.production` (6 claves `VITE_FIREBASE_*` + `FIREBASE_PRODUCTION_PROJECT_ID`) vía `npm run setup:environments`.
5. Crear el **KV de producción** y registrar el ID real en `worker/wrangler.production.toml` (nunca un ID ficticio).
6. Confirmar el **dominio real** de producción para alinear `CORS_ORIGIN`.
7. `npm run worker:secret:production` con la clave nueva pegada en el terminal del propietario.
8. Autorización explícita del propietario → `ALTHEA_ALLOW_PRODUCTION_DEPLOY=1 npm run deploy:hosting:production` + deploy de `firestore.rules` con `--project` explícito.

---

## 6. Release ejecutado — 2026-10-20 ✅ PUBLICADO EN NETLIFY

**URL en vivo: https://altheafit.netlify.app** · Backend: Firebase `althea-4b1d0` (único entorno). El Hosting de Firebase (`althea-4b1d0.web.app`) quedó **deshabilitado** (404) por decisión del propietario: Firebase es SOLO backend.

| Artefacto              | Valor                                                                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend               | **Netlify deploy** 2026-10-20 (`--no-build` de `dist` compilado en verde) — bundle en vivo verificado: config `althea-4b1d0` + proxy + `/onboarding` 200                                          |
| Worker producción      | `althea-proxy-production` · Version ID `bd6472e9-0e73-49f9-b42c-2f4858074cca` (CORS con `altheafit.netlify.app`)                                                                                  |
| Worker security matrix | **28 PASS / 0 FAIL** (CORS/métodos/Content-Type/límites/payload/rate limit `durable-object`)                                                                                                      |
| Groq E2E               | **200 con contenido del modelo** vía proxy desde origen netlify y web.app (antes: los 4 NOT VALIDATED)                                                                                            |
| KV producción          | namespace `RATE_LIMIT_PRODUCTION` → `598bd1ae4ca9455ab86181d55ae69217`                                                                                                                            |
| Firestore rules        | desplegadas a `althea-4b1d0` (`users/{uid}`)                                                                                                                                                      |
| Hosting Firebase       | **DISABLED** 2026-10-20 (`web.app` → 404). El sitio default **no es borrable** (API: `FAILED_PRECONDITION: Cannot delete default Hosting Site`). Se reactiva con `firebase deploy --only hosting` |
| Build/secret scan      | `check:release` OK — **0 claves** en `dist/`                                                                                                                                                      |
| Suite previa           | tsc 0 · lint 0 · **1648 tests OK** · build PWA OK                                                                                                                                                 |

### Desviaciones respecto del plan §1 (decisiones del propietario)

1. **Proyecto único** `althea-4b1d0` para staging y producción — se prescindió del entorno Firebase separado; `staging:firestore:e2e` no aplica (aborta si staging == producción por diseño). El Worker `althea-proxy-staging` queda como banco de pruebas de seguridad.
2. **Clave histórica de Groq NO revocada** — el propietario decidió usar sólo la clave nueva (2026-10-20) y no rotar la vieja; riesgo aceptado y registrado en `INFRAESTRUCTURA.md` §9.
3. **CalorieNinjas sin acción** — fuera de runtime desde `7f3c687` (sin clientes/claves/llamadas); el bloqueo §1.5 era obsoleto.
4. **CI sobre el release**: los archivos del intento anterior fueron commiteados y subidos (commits `3c50871`, `a6c7d96`, `4f40d93`) + commits de preparación y publicación (`beaf655`…`7beb682` + docs) — **push autorizado por el propietario y ejecutado**.
5. **Dominio**: el frontend vive en `https://altheafit.netlify.app` (CORS del Worker incluye ese origen + `althea.app` + `www.althea.app`). Hosting Firebase deshabilitado; `althea-4b1d0.web.app` ya no sirve la app.
6. **VAPID/push**: sin clave → notificaciones push deshabilitadas (no bloqueante; añadir desde Firebase Console → Cloud Messaging si se desea).
7. **Build nativo de Netlify falla con WIP ajeno**: el sitio tiene build command `npm run build` en la UI; si hay código sin commitear que no compila, el deploy automático falla. La publicación se hizo con `--no-build` + `dist` verde. `netlify.toml` versiona las `VITE_*` para que el build de Netlify (cuando esté verde) tenga la config completa.

### Rollback (ya disponible)

```bash
cd worker && npx wrangler rollback -c wrangler.production.toml   # worker
# frontend Netlify: redeploy del dist anterior:
#   npx netlify-cli deploy --prod --no-build --dir dist --site 42c60f79-a4b4-4161-a194-79c79192ca83
# reactivar Hosting Firebase (quedó DISABLED):
#   firebase deploy --only hosting --project althea-4b1d0
```

---

## 7. Release 021 — Paridad de dominios y migración automática sin pérdida (2026-12-16)

**Estado: bundle actualizado y migración automática publicados en Netlify; Cloudflare Pages actualizado y verificado por CI; migración E2E verificada en producción en ambos dominios.**

| Artefacto              | Valor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Commits                | `6831520` feat(021) · `af71ea0` fix(021) bootstrap en segundo plano · `9874534` docs(021) · `ab6e221` auto-migración Netlify→Pages · `c473796` fix(021) CI                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Cloudflare Pages       | CI run `49951374630` sobre `c473796` en success (`build-and-test` + `deploy-production`); sirve `assets/index-PCbDR4EV.js`; `verify:deploy` OK. El hash difiere del build local de Netlify por el entorno de build, con el mismo código/commit                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Netlify                | Deploy API `6b2337460e431d3484ed9a12` (draft + `restore`) sobre el sitio `42c60f79-a4b4-4161-a194-79c79192ca83`; sirve `assets/index-CwkxPdux.js`, `sw.js` con `importScripts('/origin-update.js')` y chunk `originMigration-CMLuZcEz.js`; `verify:deploy` OK                                                                                                                                                                                                                                                                                                                                                                                                        |
| CI                     | `c473796` pinea `firebase-tools@15.37.0` en los 4 steps de emuladores (JDK 21); run `49951374630` success con todos los steps en verde, incluidos emuladores Firestore, budgets 4A, group results y deploy-production                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| E2E Netlify → Pages    | Cuenta de prueba `althea.migration.e2e.1797470628201@example.com` (uid `pCLGQoBGVcSgXXnNeWnlF0mREwJ3`): 10 tablas sembradas en IndexedDB antes del login; redirect automático a `pages.dev/onboarding` en 71475 ms; verificación REST de todos los doc IDs propios (sin colisión por `sessionId`), contenido correcto, `meta/routines` con `e2e-routine-1` y `activeId`, `backupManifest` `complete` 34/34 `dirty=false`; signIn REST posterior OK                                                                                                                                                                                                                   |
| E2E restauración Pages | Contexto limpio en `pages.dev` con el bundle `assets/index-PCbDR4EV.js`: login por UI con la cuenta migrada; restore completo en 18300 ms; las 9 tablas con todos sus ids y contenido correcto (`userProfile/me`, `trainingSessions/e2e-session-1`, `sessionExercises/e2e-se-1,e2e-se-2`, `setRecords/e2e-se-1:set:1,e2e-se-2:set:1`, `sessionEvents/e2e-ev-1,e2e-ev-2`, `postWorkoutSurveys/e2e-survey-1`, `hydrationBottles/e2e-bottle-1`, `hydrationBottleLogs/e2e-bottle-log-1`, `customFoods/e2e-food-1`); `routineStore` con `e2e-routine-1` y `meta:activeId: e2e-routine-1`; UI en `/` mostrando “¡HOLA, E2E MIGRACIÓN!”; 0 errores de consola y 0 de página |
| Verificación local     | `tsc` OK · lint OK · suite completa 257 archivos/2112 tests OK · `vitest run src/services/firebase src/services/sync` 11 archivos/73 tests OK · build OK · `check:release` OK (149 archivos, 0 claves)                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Cambio de datos        | Aditivo y merge-only: `hydrationBottleLogs` (append-only), `hydrationBottles` y `customFoods` en `SYNC_TABLES`; cola completada; `SCHEMA_VERSION` 30→31 con bootstrap idempotente; sin borrados ni reinicios                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

### Migración automática de origen

- El bundle en Netlify ejecuta `migrateOriginToPages(uid)` al iniciar sesión: `syncAll` (descarga-merge + `meta/routines` + cola) → `uploadAllLocal` (writeBatch de 400 con `merge:true` y el id propio de cada tabla) → `verifyAllLocal` (`getDocsFromServer` por tabla y por rutina en `meta/routines`). Solo si cada id local existe remotamente hace `location.replace` a `pages.dev` con la misma ruta/query/hash.
- `public/origin-update.js` (inyectado con `workbox.importScripts`) hace `skipWaiting` + `clients.claim()` + navegación solo en el host Netlify, para que el SW viejo no deje la app anterior esperando confirmación manual. En `pages.dev` el SW conserva el modo prompt.
- Si la migración falla (red, upload o verificación), no redirige: la app sigue usable en Netlify y reintenta en recarga/online. No hay borrados ni limpieza de IndexedDB.
- Firebase Auth es por origen: tras el redirect el usuario inicia sesión una vez en `pages.dev`; los datos ya están en Firestore y `autoRestore` los baja.
- Deploy Netlify: el build Git/CLI y la creación de sitios siguen bloqueados por créditos (`403 Account credit usage exceeded` / `This team can't create new projects`), pero el deploy por API sobre el sitio existente funciona con `POST /sites/{siteId}/deploys` (`draft:true`) + `PUT /deploys/{deployId}/files/{path}` + `POST /sites/{siteId}/deploys/{deployId}/restore`. Token local no versionado; scripts de deploy fuera del repo.
- CI: el run `49949055091` falló en el step de emuladores porque `npx firebase-tools` resolvía `16.0.0` (exige JDK ≥ 25) con Java 21; `c473796` pinea `firebase-tools@15.37.0` como ya hacía `deploy-firestore-production.yml`.

### Impacto y garantía de datos

- El bundle actualizado sube a Firestore los datos que en Netlify eran solo locales (`hydrationBottleLogs`, `hydrationBottles`, `customFoods`) y hace merge de entrenamientos, series, hidratación, macros, alimentos y rutinas (`meta/routines`) por id propio, sin colisiones por `sessionId`.
- `autoRestore` ejecuta `bootstrapUserBackup` también cuando el restore está throttled (en segundo plano) y en `new-account`; si Firestore falla, los datos locales y la cola quedan intactos.
- Los defaults de botellas usan `updatedAt` fijo antiguo para no pisar configuración remota real por LWW.
- La migración de origen es idempotente y solo redirige después de verificar contra el servidor; si falla, no hay pérdida ni redirect.

### Migración de usuarios

1. **Con cuenta:** abrir `https://altheafit.netlify.app/` con la cuenta en el dispositivo que tiene los datos locales. Al iniciar sesión la app migra, verifica y redirige sola a `https://altheafit.pages.dev/`. Iniciar sesión una vez allí (auth por origen) y verificar los datos. No usar reinicio de fábrica ni borrar datos.
2. **Anónimo:** exportar JSON en Perfil → Tus datos → Respaldo JSON desde Netlify e importar/combinar en `https://altheafit.pages.dev/`.

### Pendiente / riesgo residual

- `PENDING_SYNC_TABLES` (`sessionOverrides`, `exerciseState`, `onboardingDrafts`, `notifConfigs`, `unifiedNotifConfigs`, `requiredActionStates`, `sessionChanges`, `sessionObservations`) no se sincronizan ni migran.
- Los datos local-only solo migran desde el dispositivo que abre Netlify con la cuenta; si nunca lo hace, quedan intactos en ese dispositivo pero no en `pages.dev`.
- Tras el redirect hace falta un login en `pages.dev` (Firebase Auth persiste por origen).
- El deploy de Netlify sigue siendo manual por API (token local no versionado) mientras el build Git esté bloqueado por créditos.
- La migración E2E tardó ~71 s por múltiples `getDocsFromServer`/`syncAll`; funcional pero optimizable.
- E2E de producción cubre una cuenta de prueba con datos sembrados (no usuarios reales ni el flujo anónimo export/import); los anónimos dependen de exportar/importar JSON.
- Rollback: revertir commits de código; los documentos nuevos en Firestore son aditivos y el manifiesto 31 solo provoca un bootstrap extra en el build viejo, sin borrar datos. Deploy Netlify: `POST /sites/{siteId}/deploys/{deployId}/restore` al deploy anterior o republicar el `dist` previo por API.

---

## 8. Release 022 — Rutinas por UID, copia local y completitud de respaldo (2026-12-18)

**Estado: publicado en Netlify (deploy manual por API) y Cloudflare Pages (CI); verificado por `verify:deploy`, E2E de restore en Pages y manifiesto real en Firestore (schema 32 con rutinas verificadas).**

| Artefacto          | Valor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Commits            | `e1bb96a` feat(022): rutinas por UID, copia local y verificación de completitud (base `d8e83df` docs(021))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Cloudflare Pages   | CI run `50383196123` success (`build-and-test` + `deploy-production`); sirve `assets/index-BCVs1YxD.js`; chunks con marcadores 022 (`accountSnapshot-Dhn6SUto.js`, `backupManifest-CcWpmXos.js`, `auth-BWLq1w-c.js`); `verify:deploy` (assets) OK                                                                                                                                                                                                                                                                                                                                                                                                              |
| Netlify            | Deploy manual por API `6b259c9346a92260e07152d6` (draft + `restore`) sobre el sitio `42c60f79-a4b4-4161-a194-79c79192ca83`; sirve `assets/index-C0XD5CFL.js` (build local desde `e1bb96a`); el build automático de Git `6b25991c4cb11b62296b63cc` falló por créditos como estaba previsto; `verify:deploy` (assets) OK                                                                                                                                                                                                                                                                                                                                         |
| E2E producción     | Cuenta de prueba `althea.migration.e2e.1797470628201@example.com` (uid `pCLGQoBGVcSgXXnNeWnlF0mREwJ3`): login por UI en Pages con bundle 022 → restore completo de las 10 tablas + rutina (`e2e-routine-1`, `activeId` correcto) en 16217 ms, 0 errores de consola/página; el primer login no throttled completó restore + bootstrap en ~50 s y salió al home (`¡HOLA, E2E MIGRACIÓN!`). Verificación REST en Firestore: `backupManifest` schema 32, `status=complete`, `dirty=false`, `routinesStatus=uploaded`, `routinesCount=1`, `routinesActiveId=e2e-routine-1`, `routinesIds=["e2e-routine-1"]`; `meta/routines` con `e2e-routine-1` y mismo `activeId` |
| Verificación local | `tsc` OK · lint OK · suite completa 258 archivos/2119 tests OK · build OK · `check:release` OK (150 archivos, 0 claves)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Cambio de datos    | Aditivo y merge-only. Dexie v32 añade `accountSnapshots`; `SCHEMA_VERSION` 31→32 fuerza un bootstrap/reconciliación único por usuario en el próximo inicio. Sin borrados remotos ni reinicios de cuenta                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

Nota de verificación: `verify:deploy --compare` exacto no aplica en Netlify porque el plan gratuito inyecta un comentario HTML propio en el index servido (el bundle y los assets coinciden); en Pages el hash difiere solo por el entorno de build Windows vs CI con el mismo commit. El chequeo de assets y de marcadores 022 pasó en ambos dominios.

### Qué cambia

- **Copia local antes del cambio de cuenta** (`src/services/storage/accountSnapshot.ts`, Dexie v32): guarda rutinas (incluidas archivadas), perfil, cola pendiente, tombstones y claves de usuario del UID anterior. `clearUserDataOnAccountDelete` preserva snapshots en el cambio de cuenta y los elimina al borrar cuenta (solo el UID afectado) o en factory reset. `App.tsx` crea la copia antes del wipe; si la copia o el wipe de Dexie fallan, cierra sesión y no mezcla cuentas.
- **Recuperación solo para el mismo UID** (`autoRestore`): antes de `processQueue`/bootstrap recupera el snapshot del UID actual (rutinas + `activeId`, perfil si falta, cola y tombstones). Un snapshot de otro UID nunca se aplica; una cuenta que era `new-account` pasa a `restored` si recuperó datos locales.
- **Rutinas en el manifiesto**: campos `routinesCount`, `routinesIds`, `routinesActiveId`, `routinesStatus`, `routinesUpdatedAt`. `bootstrapUserBackup` verifica contra el servidor que todos los ids locales (visibles y archivados) están en `meta/routines`; `verifyBackupComplete` exige estado `uploaded`, todos los ids presentes y `activeId` válido.
- **Sync sin pisar remoto**: `syncAll` lee `meta/routines` con `getDocsFromServer`; si la lectura falla no sube rutinas. El merge incluye versiones archivadas, respeta tombstones y conserva el `activeId` válido.
- **Restore honesto**: `restoreUserData` reutiliza la lectura del servidor, reporta `routinesError` y deja `backupComplete=false` si falla la aplicación local; no devuelve `new-account` con error de rutinas. `localUserDataEmpty` cuenta rutinas reales.
- **Login**: `auth/account-exists-with-different-credential` y `credential-already-in-use` muestran un mensaje que indica usar el método original.
- **Migración legacy**: `rutinas:list` ya no pisa una rutina existente en `routineStore`.

### Impacto y garantía de datos

- Todo es add-only/merge-only: no se borran documentos remotos, no se recrean cuentas y no se toca ningún UID distinto al de la sesión.
- El snapshot es local (IndexedDB) y solo se aplica al mismo UID; no se sube a Firestore ni se comparte entre cuentas.
- El bump a schema 32 provoca una reconciliación única por usuario (lectura servidor + unión por id), idempotente; un build viejo ignora los campos nuevos del manifiesto.
- Tests nuevos/actualizados cubren: crear/preservar/recuperar snapshot, no cruzar UID, tombstone, rutinas archivadas en manifiesto, falta de rutina → incompleto, recuperación end-to-end tras cambio de cuenta, `toMessage` y wipe selectivo.

### Pendiente / riesgo residual

- No se ejecutó E2E de producción del cambio de cuenta/retorno con dos UIDs reales; esa senda está cubierta por tests unitarios/integración (`accountSnapshot.test.ts`, `sync.parity.test.ts`). La recuperación desde snapshot con la nube vacía solo se verificó en tests.
- El primer login tras el deploy puede tardar ~50 s por la reconciliación única de schema 31→32 (restore + bootstrap + verificación); luego entra normal, sin errores.
- El panel de diagnóstico UI y el merge manual entre UIDs históricos (mismo correo, distinto UID) no se implementaron; la identidad sigue siendo el UID y el email no se usa para heredar datos.
- El snapshot puede ocupar espacio local adicional; se limpia al borrar cuenta o factory reset.
- El deploy de Netlify sigue siendo manual por API (el build Git está bloqueado por créditos); el script/token local no está versionado.
- Rollback: revertir el commit y volver a publicar el `dist` anterior; la tabla `accountSnapshots` y los campos nuevos del manifiesto son ignorados por versiones previas sin borrar datos.
