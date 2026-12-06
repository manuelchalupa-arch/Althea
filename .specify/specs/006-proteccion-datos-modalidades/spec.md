# Spec 006 — Protección integral de datos + modalidades de ejercicio + cronómetro + bloqueo de descanso + auth/onboarding/PWA

> Estado: **draft** (análisis + plan verificados contra el código; implementación parcial en este paso).
> Origen: pedido integral del usuario. **NO se hace commit, push, PR ni deploy.** Todo queda en la copia local.
> Regla dura: no declarar como terminado lo que está parcial. Prioridad absoluta (Prioridad 0): protección integral de los datos.

## Contexto verificado (no asumido)

Repositorio: **train-pwa / Althea** (React 18 + TS + Vite + Dexie/IndexedDB + vite-plugin-pwa + Firebase Auth/Firestore + Cloudflare Pages). Spec Kit ya inicializado; constitución `.specify/memory/constitution.md` (offline-first, cola de cambios Local→Queue→Server→Confirm→Conflict; **nunca re-envío total de DB**; datos sensibles sin salir sin consentimiento explícito).

**NOTA DE CONFLICTO:** Prioridad 0 de este pedido exige respaldo completo en Firebase. La constitución (Principio II) dice que datos sensibles no salen sin consentimiento y (Principio I) que no se re-envía toda la DB. **Este pedido (nivel usuario, más nuevo) prevalece**; debe emendarse la constitución. Ver `plan.md`.

## Prioridad 0 — Protección integral de datos

### Ya existe (verificado)

- Dexie `TrainDB` v29 (`src/services/storage/db.ts`): ~45 tablas; `userProfile`, `routineStore` (+ meta remoto `meta/routines`), `routines/routineDays/routineExercises`, `trainingSessions`, `sessionExercises`, `setRecords`, `sessionEvents`, `postWorkoutSurveys`, `negativeSets`, `exerciseObservations`, `sessions`, `setLogs`, `bodyMeasurements`, `recoveryChecks`, `hydrationLogs`, `hydrationBottles`, `hydrationBottleLogs`, `nutritionDiary`, `nutritionAdherence`, `customFoods`, `painLogs`, `customExercises`, `sharedExercises`, `weeklySequences`, `cycleVersions`, `chatMessages`, `chatConversations`, `coachMemory`, `decisionLog`, `exerciseRecords`, `exerciseState`, `activitySessions`, `cfWods/cfSchedule/cfResults/cfMarks`, `syncQueue`, `syncDeletes`, `onboardingDrafts`, `migrationStatus`, `exerciseGymCache`, `exerciseKnowledge`, `knowledgeDocuments`, `restTimerState`, `cfTimerState`, `notifConfigs`, `notifLog`, `unifiedNotifConfigs`, `requiredActionStates`, `feedback*`, `sessionChanges`, `sessionObservations`, `sessionOverrides`.
- **Cola persistente idempotente** `src/services/sync/opQueue.ts`: `syncQueue` Dexie; id determinista `table:key`; no se borra antes de éxito confirmado; `attempts`+`error`; `MAX_ATTEMPTS=10`; `pendingCount`, `errorCount`, `markDoneIfUnchanged`, `markSyncing`, `markError`.
- **Motor** `src/services/sync/engine.ts` `processQueue(uid, remote)`: lee fila fresca; idempotente (id estable + merge); tolera offline/cierre/recarga/errores parciales; `trainingSessions` arrastra `sessionExercises`+`setRecords`+`sessionEvents`+`postWorkoutSurveys`+`negativeSets`+`exerciseObservations`; `ProcessSummary{done,failed,pending,offline}`.
- **Transporte Firestore** `firestoreRemote(uid)`: `users/{uid}/{table}/{docId}` `setDoc merge`.
- **Sincronización completa** `src/services/firebase/sync.ts` `syncAll(uid)`: por tabla; download LWW; append-only (`ADD_ONLY`) + `revision` + `stampOf` + tie-keep-local + conflictos; upload batch 450; `meta/routines`; `syncDeletes`→`deleteDoc` (solo se limpia el rastro tras confirmar); `uploadFailed`; `lastSyncAt`. `syncQueue`-driven + `syncAll`.
- **Encolado automático** tras modificaciones: `sessionStore`, `diaryStore`, `recoveryService`, `activityService`, `cfStore`.
- **Disparadores** `src/App.tsx`: al iniciar, `online`, `visibilitychange`, auth-change; `autoRestore(uid, force)`.
- **Restauración al iniciar sesión** `autoRestore`: offline→no-op; `accountStatus` (`deleted`→wipe+signOut+redirect; `stale_tombstone`→wipe); throttle 5 min salvo `force`; `force` cuando `localUserDataEmpty()`; `processQueue`+`syncAll`; **gate de onboarding espera restore cuando `restoreFirst`**. Aislamiento por UID + `rememberAccountUid` + tests `isolation.test.ts`. Cambio de UID no mezcla (`per-uid`); `clearUserDataOnAccountDelete` (`accountWipe`) sin borrar antes de verificar remoto; safe re-link (no merge por email); **cuentas separadas con mismo correo no se fusionan** (prior trabajo). Borrado de cuenta separado del cierre; exige conexión+confirmación+reautenticación; no limpia local hasta verificar remoto.
- **Visibilidad** `SyncStatusCard` `useSyncStatus`: `offline|pending|syncing|error|synced`; `pendingCount`/`errorCount`; `lastSyncAt`; `Sincronizar ahora` (`processQueue`+`syncAll`, reporta resultados honestos). `OnlineBanner`. **No oculta errores Firebase.** Hay **noción verificable**, no un silencio.

### Requisitos P0 no cubiertos / pendientes

- **P0-B sync automático tras cada modificación**: se encola, pero el **drenado** no se dispara siempre tras cada escritura (depende de online/visibility/auth/startup + `syncAll`); el `setInterval(60000)` actual **no drena `syncQueue`**; `autoRestore` tiene **throttle 5 min**. Requisito pide sync tras modificaciones. → ver `tasks.md`.
- **P0-B no completar si falla descarga o escritura**: `syncAll` **traga errores de descarga** (`catch{}`) y la subida de rutinas (`meta/routines` `setDoc`) en `catch{}` **no** entra en `uploadFailed`. No hay flag de `downloadFailed`. `processQueue` sí reporta `failed`. → corregir.
- **P0-C restauración fallida**: `autoRestore` **traga** todo (`catch{}`), devuelve `void`; `App` **libera el gate siempre** ("Siempre liberar el gate, aunque el restore falle"). Requisito pide **no mostrar perfil vacío como cuenta nueva, no habilitar onboarding de cuenta existente si no se verificó restauración, no borrar local, no marcar completado, mostrar estado de recuperación + reintento**. Offline sí muestra `OnlineBanner`, pero no un estado de restauración dedicado + reintento. → ver `tasks.md`.
- **P0-D cierre de sesión protegido**: hoy `Perfil.handleLogout` (l.765): si `firebaseReady`, `if(u && navigator.onLine) await syncAll(u.uid)` **con `catch noop`**, luego `signOut()`, luego `window.location.href='/login'` **SIEMPRE**; **no drena `syncQueue`**, **no verifica confirmación Firebase**, **no bloquea sin conexión**, **no hay modal de pantalla completa**, no reintentar/cancelar. Requisito P0-D completo. → **implementado en este paso** (ver `Implementación en este paso`).
- **P0-A clasificación**: se listan tablas; falta **clasificación por tabla** (dato usuario / derivado / caché / estático) + lista explícita de **tablas propias fuera del sync**. Tablas no sincronizadas hoy (solo-local por diseño): `exercises`(semilla estática), `exerciseGymCache`, `restTimerState`, `cfTimerState`, `notif*`, `migrationStatus`, `exerciseState`, `sessionChanges`, `sessionObservations`, `sessionOverrides`, `sharedExercises`, `exerciseKnowledge`, `knowledgeDocuments`, `hydration`…, `feedback*`, `exerciseRecords`(parcial…), `scoreSnapshots`, `sharedExercises`, `onboardingDrafts`, `routineStore`(sync aparte), `syncQueue`, `syncDeletes`. Requisito: **ninguna tabla propia del usuario fuera**. → `data-model.md` + `tasks.md`.
- **Constitución Principio I**: `syncAll` hace **re-envío total**; la constitución dice "nunca re-envío total de DB". El pedido exige además cola. → reconciliar (mantener cola como principal; `syncAll` como verificación/recuperación) + emendar constitución.
- **Verificación real de confirmación Firestore**: `await setDoc`/`batch.commit()` con Firestore SDK (caché persistente web) **no prueba ack de servidor**; descarga puede venir de caché. Requisito pide "Firebase confirmó". Mitigación mínima: online + sin `uploadFailed`/`downloadFailed` + sin ops + (opcional) read-back `getDocFromServer`. **Documentado; no se puede probar 100% con el transporte actual.** → `plan.md`.
- **Persistencia `navigator.storage.persist()`, `visibilitychange` extra, `beforeunload`/`pagehide` best-effort**: persistencia local inmediata ya; `visibilitychange`+`online`; **no** hay `navigator.storage.persist()`, ni `pagehide`; se usa `unload`? No. Requisito P0-F: **nada crítico depende de unload/beforeunload**. Añadir persist() + `pagehide` best-effort. (No se puede impedir cerrar Chrome/detener SO — debe documentarse.)
- **Modal de cambio/eliminación de cuenta (P0-E)**: cambio de UID no borra antes de proteger pendientes (parcial); resto como "ya existe" arriba.

## Prioridad 1 — Modalidades de medición de ejercicios (PENDIENTE)

Hoy **no hay modalidad explícita**. `Exercise`(seed) sin `measurement`; `RoutineExercise` sin; `PlannedSetSnapshot{order,reps,weight,setType}` sin duración; `SetRecord{plannedReps,actualReps,plannedWeight,actualWeight,setType,status}` sin duración ni `finishReason`; `SetRecordStatus=PENDING|COMPLETED|SKIPPED`; `SetType` no es modalidad. `durationMin`(Sesión legacy)/`durationMinutes`(`activitySessions`) **no son duración por serie**; tarea prohíbe reutilizarlo. `Plancha abdominal` **existe**; **Jumping Jacks no**. Ejercicios personalizados sin modalidad.

**Requisito objetivo:** `MeasurementMode = WEIGHT_REPS | REPS | DURATION`; modalidad fija o `allowedModes`; **no deducir por equipamiento**; peso corporal puede medirse por cantidad o tiempo; `WEIGHT_REPS`→reps+peso; `REPS`→cantidad sin exigir peso; `DURATION`→duración objetivo por serie; params por serie; rutina guarda modalidad elegida; generador IA genera params compatibles; **compatibilidad con rutinas/historiales viejos** (sin modalidad→inferir de forma segura, no inventar tiempos/cargas/reps). **Jumping Jacks** añadir. Ver `data-model.md` + `tasks.md`.

## Prioridad 2 — Cronómetro para ejercicios temporizados (PENDIENTE)

Cronómetro específico de **serie temporizada** (no confundir con `restTimerState`=descanso ni `cfTimerState`=CrossFit). Requisito: reloj circular animado; números grandes; cuenta regresiva desde duración; duración configurable al crear rutina; **editar tiempo antes de iniciar cada serie**; botón central `Fin`.

- Cero→serie **completada**; tiempo real = tiempo programado; `target_reached`.
- `Fin` antes de cero→completada; **tiempo real transcurrido**; `finished_early`; no se pierde trabajo; **no** registrar duración programada como cumplida. Conservar objetivo + efectivo.
- Fiable ante pausas, `visibilitychange`, throttling: **no** depender de `setInterval++`; usar timestamps (`endsAt`, `performance.now`/`Date.now` diff) recalcular al volver. (Patrón `restTimerState` ya lo hace.)
- **3 destellos blancos de pantalla completa** al completar (cero o `Fin`); animación perceptible con pausas; **frecuencia que respeta límites de accesibilidad** (no >3 destellos/seg); **`prefers-reduced-motion`** → alternativa visual notoria **sin parpadeo**; luego volver a entrenamiento. `Fin` del cronómetro de ejercicio **≠** `Fin` de descanso.
- **Screen Wake Lock** mientras se ejecuta; reintentar en `visibilitychange` vuelta a primer plano; liberar al terminar; **no bloquear** si no soportado/denegado; informar discretamente. (`src/services/wakeLock`? verificar.)

## Prioridad 3 — Restricción de interacción durante descansos (PENDIENTE + CONFLICTO)

**CONFLICTO con trabajo previo de esta misma sesión/usuario:** el usuario pidió antes _panel inline, tabla visible/editable, no bloquear scroll_ y se commiteó (`role="region"`, sin scroll-lock, sin focus-trap, tests ajustados). **Este pedido (más nuevo) invierte eso:** durante descanso, **restringir interacciones**. Texto P3:

- Entre series: ver info siguiente set; **modificar únicamente** parámetros de la **siguiente serie del ejercicio actual**; ajustar descanso (+/-) y finalizar; **no** cambiar pestaña ni interactuar con el resto.
- Entre ejercicios: ver próximo ejercicio; **modificar únicamente** parámetros de la **primera serie del siguiente ejercicio**; ajustar/finalizar; todo lo demás bloqueado.
- Controles permitidos por modalidad: `WEIGHT_REPS`→peso+reps; `REPS`→cantidad; `DURATION`→duración.
- Bloqueo **accesible**; **sin botones anidados**; no alterar diseño innecesariamente. (Hoy `Entrenar` bloquea navegación hacia adelante durante descanso `l.962`, pero no aísla el resto; mi implementación previa hace lo contrario.)
  **Decisión pendiente del usuario** (ver `tasks.md` + preguntar) antes de tocar `RestTimerOverlay`/`Entrenar`, para no romper lo recién commiteado. **No implementado.**

## Prioridad 4 — Auth Google + dominios de correo (mayormente YA; pendientes)

- App en `https://altheafit.pages.dev/`, PWA instalada Android. `config.ts`, `auth.ts`, `signInWithRedirect`, `getRedirectResult`, `authDomain`, dominio autorizado/URI redirect. `signInWithRedirect` móvil + popup desktop + fallback redirect; `completeGoogleRedirect()` antes de tratar null como deslogueado; `authDomain` sin reapuntar a `altheafit.pages.dev` sin infra. Hay trabajo previo (prior session) + `docs/ALTHEA_APP.json`.
- Email+password **cualquier dominio** (no solo Gmail) — verificar. Google identidad válida. **Vinculación de proveedores** mismo UID Google/password; cuentas separadas mismo correo **no se fusionan** ni borran datos; recuperación explícita segura. Recuperar errores de redirect y mostrar; no ocultar fallos; no trampa Login↔selección; no `window.location.reload()` en login/register/onboarding; email/reset accesible; **onboarding permite volver a login**; usuarios borrados pueden reingresar sin trampa (stale-tombstone handling).
  **Config externa pendiente (NO verificable aquí):** Firebase Console authorized domains + `authDomain`, proveedores Email/Google, redirect URIs; Cloudflare Pages rewrites/proxy si se usa; third-party storage. Ver `plan.md`. **No afirmo configurado.**

## Prioridad 5 — Onboarding y datos físicos (PENDIENTE)

Restaurar/incorporar. **Obligatorios:** Nombre; Fecha de nacimiento; Peso actual; Altura. **Opcional:** Peso objetivo.

- **Edad dinámica** desde fecha de nacimiento, considerando si ya ocurrió el cumpleaños; **no guardar edad fija**. Hoy `UserProfile.age?:number`, **sin `birthDate`**; `weightKg?`, `heightCm?`, `targetWeightKg?`.
- Peso actual inicial persiste también como **medición corporal inicial** (`bodyMeasurements`). No confundir actual con objetivo.
- IA recibe edad calculada + datos físicos válidos. Validar; respetar perfiles existentes; migración segura (existentes con `age` siguen; si no hay `birthDate` no inventar). Ver `data-model.md` + `tasks.md`. **No implementado.**

## Prioridad 6 — Navegación de PWA (mayormente YA; pendientes)

SPA tabs/router; sin recargas completas innecesarias; conservar estado de entrenamiento al cambiar sección cuando sea seguro; no recarga automática (SW prompt + `confirmAndUpdate`, ver `App`). `OnlineBanner`.

- **Protección ante retrocesos accidentales** que saquen de la experiencia; en raíz manejar **seguro** intento de volver a página externa. (Nada crítico de `unload/beforeunload`; ver P0-F.) **Hoy no hay guardia de historial.** Requisito P6. **No bloqueos infinitos ni mecanismos engañosos; no afirmar que se impide cerrar Chrome/detener SO.** Ver `tasks.md`.

## Migraciones y compatibilidad

Sin migración destructiva. Versiones Dexie **aditivas** (`version(N+1)` sin borrar); campos nuevos **opcionales**; valores de compatibilidad sin inventar tiempos/cargas/reps; registros viejos consultables sin modalidad/duración. Cubrir: `Routine*`, `PlannedSetSnapshot`, `SetRecord`, `SessionExercise`, `Session`, persistencia Dexie, sync/restauración Firebase, perfil/mediciones. Ver `data-model.md`.

## Pruebas obligatorias

Lista 1..23 → `tasks.md` + `checklist de pruebas`. Calidad: `tsc`, `eslint`, suite completa, `build`, E2E Playwright.

## Implementación en este paso (verificable, no rompe nada)

**Prioridad 0-D — cierre de sesión protegido** (ponytail, reutiliza `processQueue`+`syncAll`, sin nuevas dependencias):

- `src/services/sync/protectedLogout.ts` (nuevo): `syncBeforeLogout(uid)`; online→drenar cola→`syncAll`→reintentar cola→**verificar** sin ops restantes + sin `failed` + sin `uploadFailed` + sin `downloadFailed`. No marca OK si falla. No oculta errores. Devuelve `LogoutSyncResult`.
- `syncAll`: **aditivo** `downloadFailed: string[]` (+ rutinas) y subida de rutinas `meta/routines` **a** `uploadFailed`; no se traga en silencio para el llamante. Sin cambiar semántica existente.
- `Perfil.handleLogout`: si `firebaseReady` + usuario → `syncBeforeLogout`; **solo `signOut` si ok**; si no → modal de pantalla completa (oculta fondo) "datos no protegidos en Firebase" + **reintentar** + **cancelar**; **sin opción de cerrar ignorando pendientes**; si cancela, permanece en cuenta con todo intacto. `signOut` se llama únicamente tras verificación. Sin conexión→bloquea. Borrado de cuenta **separado**, sin tocar.
- Cuando **no** hay Firebase configurado (`!firebaseReady`, modo offline sin nube): no hay a dónde sincronizar; comportamiento actual conservado, documentado.
- Tests `protectedLogout.test.ts` (offline→bloquea; no-UID→bloquea; sync error→bloquea; pendientes→bloquea; subida/bajada fallida→bloquea; todo limpio→ok; reintento tras fallo; no `signOut` antes de ok).

**Everything else → spec + plan + tasks; NO implementado en este paso.** Ver `plan.md`, `tasks.md`, `data-model.md`, `audit.md`.
