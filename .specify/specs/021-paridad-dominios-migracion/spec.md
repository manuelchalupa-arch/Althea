# Feature Specification: Paridad de dominios y migración sin pérdida (021)

**Feature Branch**: `021-paridad-dominios-migracion`

**Created**: 2026-12-15

**Status**: Aprobada e implementada

**Input**: "Que todos los dominios contienen la misma información... la app actualizada" y garantizar que ningún usuario pierda datos al migrar/abrir `https://altheafit.pages.dev/`: cargas diarias de ejercicios y entrenamientos, líquidos consumidos, consumo de macros y rutinas redactadas.

## Contexto

Estado final:

- `https://altheafit.pages.dev/` es el dominio definitivo y sirve el bundle actual.
- `https://altheafit.netlify.app/` sirve el mismo bundle actualizado. El build Git y la creación de sitios siguen bloqueados por créditos de la cuenta `Candiote` (`403 Account credit usage exceeded`), pero el deploy por API con draft + restore sí funciona.
- Ambos usan el mismo proyecto Firebase (`althea-4b1d0`).
- IndexedDB está separado por origen: abrir `pages.dev` no lee los datos locales de `netlify.app`. Por eso el bundle en Netlify, al iniciar sesión, reconcilia/sube todo lo local con merge por id propio y lo verifica contra el servidor antes de redirigir a `pages.dev`; si falla, no redirige y la app sigue usable en Netlify (reintenta en recarga/online).
- La sincronización incluye `hydrationBottleLogs` (append-only), `hydrationBottles` y `customFoods` (LWW por `updatedAt`), con cola en sus escrituras.
- Firebase Auth persiste por origen: tras el redirect el usuario debe iniciar sesión una vez en `pages.dev`; los datos ya están en Firestore y se restauran al entrar.
- `PENDING_SYNC_TABLES` permanece fuera de la sincronización y de la migración (riesgo residual documentado).

## User Scenarios & Testing

### User Story 1 - Misma app actualizada en ambos dominios (P1)

Una persona abre `altheafit.pages.dev` o `altheafit.netlify.app` y recibe el mismo bundle actualizado. En Netlify la app migra sus datos y la lleva a `pages.dev`; en `pages.dev` la app es el destino definitivo.

**Independent Test**: comparar `index.html`, entry y assets de ambos dominios; ejecutar `npm run verify:deploy -- <url>` en ambos; abrir ambos con la misma cuenta y verificar los mismos datos.

### User Story 2 - Migración automática sin pérdida desde Netlify (P1)

Una persona con datos locales en `netlify.app` (entrenamientos, series/cargas, líquidos, macros, rutinas, alimentos personalizados, configuración de botellas) abre el Netlify actualizado con su cuenta. El service worker nuevo toma control, la app reconcilia y sube todo con merge/append-only por id propio (sin borrar ni pisar lo remoto), verifica desde Firestore que cada id local existe remotamente (incluidas rutinas en `meta/routines`) y recién entonces redirige a `https://altheafit.pages.dev/` en la misma ruta. Allí inicia sesión una vez y ve todo restaurado.

**Independent Test**: E2E en producción: sembrar IndexedDB del origen Netlify con las tablas y una rutina activa, login por UI, verificar redirect a `pages.dev` y cada documento contra Firestore REST; luego login en `pages.dev` en un contexto limpio y verificar la restauración completa en IndexedDB.

### User Story 3 - Nuevas escrituras se sincronizan solas (P1)

Al registrar agua (botón de botella o ml manuales), guardar configuración de botellas o crear/editar un alimento personalizado, la operación entra a la cola de sincronización y sobrevive a recargas/offline.

**Independent Test**: crear cada dato, inspeccionar `syncQueue` y procesar la cola contra un remoto falso.

### Edge Cases

- Cuenta creada en Netlify sin manifiesto remoto: el bootstrap sube sus tablas locales.
- Manifiesto remoto con esquema anterior: se refresca una vez aunque el throttle de `autoRestore` esté activo.
- Dispositivo nuevo con base local vacía: primero baja/mergea lo remoto; los defaults de botellas no pisan una configuración real.
- Falla de red/lectura remota o verificación remota: no se borra nada local, no se redirige; la cola y el manifiesto quedan reintentables y la app sigue usable en Netlify.
- Sin sesión en Netlify: no migra ni redirige hasta iniciar sesión.
- Migración ya en curso o ya redirigida en la pestaña: no se repite.
- Tras el redirect a `pages.dev`: el login es una vez por origen; `autoRestore` baja todo de Firestore.
- Datos que solo existen en el IndexedDB de un dispositivo Netlify solo se migran cuando ese dispositivo abre `altheafit.netlify.app` con su cuenta.
- Usuario anónimo: sin cuenta no hay subida automática; la vía es exportar JSON en Netlify e importar/combinar en `pages.dev`.
- Rutinas: se conservan todas (locales + remotas), `activeId`, versiones y días; nunca se reemplaza la lista por una vacía.
- Historial de hidratación: append-only; un doc remoto existente con el mismo id no pisa el local.
- `PENDING_SYNC_TABLES` (`sessionOverrides`, `exerciseState`, `onboardingDrafts`, `notifConfigs`, `unifiedNotifConfigs`, `requiredActionStates`, `sessionChanges`, `sessionObservations`): no se sincronizan ni migran; quedan solo en el dispositivo de origen.

## Requirements

### Functional Requirements

- **FR-001**: `SYNC_TABLES` DEBE incluir `hydrationBottleLogs`, `hydrationBottles` y `customFoods`.
- **FR-002**: `hydrationBottleLogs` DEBE ser append-only en descarga (no pisa ids locales).
- **FR-003**: `hydrationBottles` y `customFoods` DEBEN usar LWW por `updatedAt` entre mismo id.
- **FR-004**: Registrar hidratación DEBE encolar `hydrationBottleLogs` y `hydrationLogs` con el mismo id.
- **FR-005**: Guardar configuración de botellas DEBE encolar `hydrationBottles` por cada id.
- **FR-006**: Crear/editar alimentos personalizados DEBE encolar `customFoods`; borrar sigue registrando tombstone explícito.
- **FR-007**: `autoRestore` DEBE ejecutar `bootstrapUserBackup` de forma idempotente e independiente del throttle para subir datos locales preexistentes cuando falte/esté incompleto/sea de esquema anterior el manifiesto.
- **FR-008**: El manifiesto DEBE bumpear `SCHEMA_VERSION` (30 → 31) para forzar una reconciliación segura única.
- **FR-009**: Los defaults de botellas DEBEN sellarse con una fecha antigua fija para que una configuración real remota gane por LWW.
- **FR-010**: No se DEBE borrar, reiniciar ni sobrescribir datos existentes; todo cambio es aditivo/merge-only.
- **FR-011**: Netlify DEBE servir el mismo bundle actualizado que `pages.dev` (deploy por API con draft + restore mientras el build Git esté bloqueado) y su service worker, solo en el host Netlify, DEBE hacer `skipWaiting` + `clients.claim()` + navegación para aplicar la versión nueva sin intervención del usuario.
- **FR-012**: Al iniciar sesión en Netlify, la app DEBE ejecutar `syncAll`, subir todo lo local con `writeBatch` + `merge: true` usando el id propio de cada tabla, verificar desde el servidor que cada id local existe remotamente (incluidas rutinas en `meta/routines`) y solo entonces redirigir a `https://altheafit.pages.dev/` con la misma ruta, query y hash.
- **FR-013**: La migración automática NO DEBE ejecutarse fuera de `altheafit.netlify.app`, sin usuario autenticado coincidente, offline ni con una migración en curso; si cualquier paso falla no redirige y queda reintentable. En `pages.dev` el service worker conserva el modo prompt.
- **FR-014**: La migración DEBE excluir filas `isDemo`, no modificar documentos remotos existentes de forma destructiva y no borrar datos locales ni remotos.

### Key Entities

- **Datos locales del usuario**: rutinas (`routineStore`, `meta/routines`), entrenamientos (`trainingSessions`, `sessionExercises`, `setRecords`), hidratación (`hydrationBottleLogs`, `hydrationLogs`), configuración de botellas (`hydrationBottles`), nutrición (`nutritionDiary`, `customFoods`).
- **Manifiesto de respaldo**: `users/{uid}/meta/backupManifest` + `users/{uid}/backupManifests/{tabla}`.
- **Cola**: `syncQueue` por UID con operaciones idempotentes.

## Fuera de alcance

- Sincronizar/migrar `PENDING_SYNC_TABLES`: requiere verificar reglas, `idField` y tests propios en otra feature.
- Sincronizar datos anónimos sin cuenta: no hay identidad; se documenta exportar/importar JSON.
- Redirigir Netlify a `pages.dev` sin verificación remota o borrar el IndexedDB del origen.
- Automatizar el deploy de Netlify en CI (requiere configurar `NETLIFY_AUTH_TOKEN` y el flujo API).
- Reactivar Blaze o desplegar la Function del percentil (pendiente de 020).
