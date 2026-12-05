# Auditoría de datos — Prioridad 0-A (verificada en código; no asumida)

Dexie `TrainDB` **trainPWA v29** (`src/services/storage/db.ts`). Fuente local. Sync Firestore `users/{uid}/{table}/{docId}` + `users/{uid}/meta/routines`. Tabla `TABLES` de sync en `src/services/firebase/sync.ts`.

## Mecanismos de almacenamiento local (inventario)

- **IndexedDB (Dexie)** tablas abajo.
- **localStorage**: `althea:splash-shown`, `althea:offlineMode`, `althea:lastSync`, `althea:autoSync:{uid}`, `althea:activeRoutineId`, `althea:activeSessionId`, `althea:accountUid`, `nutri:*`, `session:*`, `rutinas:list`, notif/tema/prefs, **misc**. (Migraciones mueven muchas a Dexie.) Datos propios que vivan SOLO en localStorage → **riesgo P0** (no sincronizados) hasta auditoría completa.
- **service worker / caches** (`vite-plugin-pwa` Workbox + `caches`). No son datos; en borrado de cuenta se limpian.
- **memoria** (estado React). No persistente; la persistencia durable es Dexie.

## Tablas Dexie — clasificación

Leyenda: U=dato usuario · D=derivado · C=caché · S=estático · L=local-only(deliberado). **SYNC?** = está en `TABLES`.

| Tabla                                                                | Clase   | SYNC?                             | Notas                                                                      |
| -------------------------------------------------------------------- | ------- | --------------------------------- | -------------------------------------------------------------------------- |
| exercises                                                            | S       | no                                | semilla `exercises.json`; estático                                         |
| userProfile                                                          | U       | sí                                | perfil; ver P5 `birthDate` pendiente                                       |
| routines / routineDays / routineExercises                            | U       | sí (routines sí; days/ex no? ver) | rutina propia                                                              |
| routineStore + meta/routines                                         | U       | sí aparte                         | `getAllRoutines`/`activeId`; download solo si local vacío                  |
| sessions (legacy)                                                    | U       | sí (ADD_ONLY)                     | solo-lectura                                                               |
| setLogs (legacy)                                                     | U       | sí (ADD_ONLY)                     | solo-lectura                                                               |
| trainingSessions                                                     | U       | sí                                | arrastra hijos en engine                                                   |
| sessionExercises                                                     | U       | sí                                |                                                                            |
| setRecords                                                           | U       | sí                                | historial real de series                                                   |
| sessionEvents                                                        | U       | sí                                | append-only                                                                |
| postWorkoutSurveys                                                   | U       | sí                                | append-only                                                                |
| negativeSets                                                         | U       | sí                                | append-only                                                                |
| exerciseObservations                                                 | U       | sí                                | append-only                                                                |
| exerciseRecords                                                      | U/D     | sí                                |                                                                            |
| exerciseState                                                        | U/D     | **no**                            | derivado/estado; ver P0-A cerrar                                           |
| recoveryChecks                                                       | U       | sí                                |                                                                            |
| hydrationLogs                                                        | U       | sí                                |                                                                            |
| hydrationBottles                                                     | U       | **no**                            | **config del usuario no sincronizada**                                     |
| hydrationBottleLogs                                                  | U       | **no**                            | **logs no sincronizados**                                                  |
| nutritionDiary                                                       | U       | sí                                | append-only                                                                |
| nutritionAdherence                                                   | U       | sí                                | append-only                                                                |
| customFoods                                                          | U       | **no**                            | alimentos propios no sincronizados                                         |
| painLogs                                                             | U       | sí                                | (constitución vs P0)                                                       |
| bodyMeasurements                                                     | U       | sí                                |                                                                            |
| customExercises                                                      | U       | sí                                |                                                                            |
| sharedExercises                                                      | C       | no                                | biblioteca local cache                                                     |
| weeklySequences                                                      | U       | sí                                |                                                                            |
| cycleVersions                                                        | U       | sí                                |                                                                            |
| sessionOverrides                                                     | U       | **no**                            | ver P0-A                                                                   |
| sessionChanges                                                       | U/D     | **no**                            |                                                                            |
| sessionObservations                                                  | U       | **no**                            |                                                                            |
| chatMessages                                                         | U       | sí                                |                                                                            |
| chatConversations                                                    | U       | sí                                |                                                                            |
| coachMemory                                                          | U       | sí                                |                                                                            |
| decisionLog                                                          | U       | sí                                |                                                                            |
| activitySessions                                                     | U       | sí                                |                                                                            |
| cfWods                                                               | U       | sí                                |                                                                            |
| cfSchedule                                                           | U       | sí                                |                                                                            |
| cfResults                                                            | U       | sí                                | append-only                                                                |
| cfMarks                                                              | U       | sí                                | append-only                                                                |
| cfTimerState                                                         | L       | no                                | cronómetro local                                                           |
| restTimerState                                                       | L       | no                                | cronómetro descanso local (sync no necesario; no prometer)                 |
| onboardingDrafts                                                     | U       | **no**                            | borrador onboarding local; ver P5                                          |
| notifConfigs / unifiedNotifConfigs / notifLog / requiredActionStates | U/L     | **no**                            | preferencias notif; ver P0-A                                               |
| feedbackThreads / feedbackMessages / feedbackOutbox                  | U       | **no**                            | canal propio Firestore separado (`feedback*`, no `users/{uid}`); verificar |
| syncQueue                                                            | C(meta) | no                                | cola propia; no se sincroniza; no borrar en migración                      |
| syncDeletes                                                          | C(meta) | no                                | rastro borrados; no se sincroniza                                          |
| migrationStatus                                                      | C       | no                                |                                                                            |
| exerciseGymCache                                                     | C       | no                                | caché remota                                                               |
| exerciseKnowledge / knowledgeDocuments                               | C/D     | no                                | conocimiento; verificar                                                    |
| scoreSnapshots                                                       | D       | no                                |                                                                            |
| sessionOverrideStore                                                 | U       | no                                | (`sessionOverrides`)                                                       |

## Sincronización "independiente" de rutinas

`routineStore` ↔ `users/{uid}/meta/routines`; `syncAll` sube lista+activeId, baja solo si local vacío. Separado de `TABLES`. `routines/routineDays/routineExercises` tablas aparte también en `TABLES`. **Auditar duplicidad** para no perder.

## Append-only vs LWW (ya)

`ADD_ONLY` historial nunca pisado; editables LWW estricto `revision`+`stampOf`+tie-keep-local+conflict; descarga+subida; `syncDeletes`→`deleteDoc`. **Verificar cada U contra requisito; ninguna U propia fuera.**

## Lagunas P0 identificadas (→ tasks)

- `downloadFailed` no reportado. subida rutinas tragada. (corrigiendo.)
- Tablas U no sincronizadas (ver SYNC?=no).
- Sync tras modificación no siempre dispara drenado; 60s no drena; throttle.
- Restauración fallida tragada + gate liberado.
- P0-D protected logout (corrigiendo).
- `navigator.storage.persist()`, `pagehide`.
- Firestore ack no verificable 100% (doc).
