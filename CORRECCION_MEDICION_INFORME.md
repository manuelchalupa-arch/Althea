# Informe final — Corrección integral del sistema de medición de ejercicios (ALTHEA)

Rama `main`, repo `train-pwa`. Sin ramas, sin commits, sin push, sin tocar datos históricos.
Se preservan los cambios previos sin commitear del usuario (p. ej. `Rutina.tsx`, `Perfil.tsx`, PNGs).

---

## 1. Problemas encontrados

1. **Catálogo externo sin modalidades**: ExerciseGymGifsDB v1.1.0 (1.323 ejercicios) no trae `measurementModes`/`defaultMeasurementMode`. `modeFieldsOf` no aportaba nada, `modeContextFor` lanzaba `'El ejercicio no tiene modalidad canónica.'` / `modeContext` lanzaba `'El ejercicio no tiene modalidades de medición configuradas.'` → ejercicios omitidos o generación fallida. `fetchByMuscle` en producción siempre producía pools sin modalidad.
2. **Semillas locales con modos incorrectos** (`src/data/exercises.json`, 62 ejercicios): 59 `WEIGHT_REPS`; calistenia (`ex-004` Dominadas, `ex-019`, `ex-021`, `ex-026`), Burpee `ex-030` y `ex-jumping-jacks`, estiramientos `ex-031…ex-061`, calentamiento `ex-041`, etc. con modo erróneo; `ex-030`/`ex-jumping-jacks` con `["DURATION","REPS"]` (doble modalidad). `ex-029` Caminata del granjero con `WEIGHT_REPS`.
3. **Semillas tradicionales** (`traditionalCatalog.ts`): estiramientos/movilidad con `['REPS']`; `buildTraditionalList` no propagaba `measurementModes`/`defaultMeasurementMode`/`targetDurationSec` al `exercise`; `traditionalItems` los perdía.
4. **Customs/shared** sin soporte de modalidad (`CustomInput`, `createCustomExercise`, `updateCustomExercise`, `CustomExercise`, `sharedExercises`).
5. **Entrenamiento**: `confirmSetRecord` no validaba `validateSetRecord`, no aceptaba `actualDurationSec`/`finishReason`, exigía `actualReps` siempre, no había entrada de duración en `ExerciseSeriesTable`/`Entrenar`.
6. **Propagación**: `routine.ts DayEx` sin `measurementMode`/`targetDurationSec`; `useTrainingSession.startSession`/`Inicio.startTraining` no los pasaban; `exercisesOf` no los proyectaba; sesiones históricas sin modalidad no tratadas como `WEIGHT_REPS`.
7. **Métricas**: `volumeOf`/`metrics`, `reportService`, `prs`, `history`, contexto IA no separaban tiempo de reps/volumen kg; sugerencia de peso desde historial se aplicaba sin considerar modalidad.
8. **Formularios**: Rutina simplificada, picker, editor inline y preview IA no eran conscientes de modalidad; `fromGeneratedDayExercises` escribía `reps: 0` para DURATION; sin bloqueo de guardado incompleto.
9. **Tipos**: `actualReps` no podía ausentarse; `MeasurementMode` duplicado (aditivo, sin limpieza destructiva).

## 2. Arquitectura — clasificación canónica única

Nuevo módulo `src/services/training/measurementCatalog.ts`:

- `measurementModeFor(ex) => 'WEIGHT_REPS' | 'REPS' | 'DURATION' | null`
- `measurementModesFor(ex)`, `MEASUREMENT_EXCEPTION_IDS`, `DEFAULT_TARGET_DURATION_SEC = 45`.
- **Precedencia**: (1) excepciones documentadas → `null`; (2) mapa propio por id estable; (3) reglas por metadatos/nombre; (4) carga externa; (5) sin kilogramos → `REPS`; sin metadatos → `null` (fallback compatible **sin inventar kilogramos**).
- **Fuente propia**: `src/data/exerciseGymGifsDB-v1.1.0.measurement.json` — mapa id→modalidad para **1.321** ids + excepciones, generado offline contra el dump fijado `@v1.1.0` (no se descarga nada en runtime). Fixture de test `src/data/exerciseGymGifsDB-v1.1.0.fixture.json` (1.323 ids+equipo+categoría) verifica cobertura total.
- **Catálogo fijado ExerciseGymGifsDB v1.1.0** (1.323): **79 `DURATION`** (12 isométricos estáticos + estiramientos + cardio continuo) + **452 `REPS`** + **790 `WEIGHT_REPS`** + **2 excepciones**.
- **Isométricos estáticos → `DURATION`**: `abs/bodyweight-incline-side-plank`, `abs/frog-planche`, `abs/front-lever`, `abs/full-planche`, `abs/l-sit-on-floor`, `abs/lean-planche`, `abs/straddle-planche`, `abs/v-sit-on-floor`, `abs/weighted-front-plank` (plancha con peso: sin kg ni reps), `pectorals/isometric-chest-squeeze`, `pectorals/isometric-wipers`, `upper-back/back-lever`. **Variantes dinámicas de plancha NO** (`front-plank-with-twist`, `kneeling-plank-tap-shoulder*`, `push-up-to-side-plank`, `reverse-plank-with-leg-lift`, `side-plank-hip-adduction`, `full-planche-push-up`, `dumbbell-side-plank-with-rear-fly`, `front-lever-reps`, …) → `REPS`; `upper-back/front-lever-reps` `REPS`.
- **Burpees / Jumping Jacks exclusivamente `REPS`** (`cardio/burpee`, `cardio/jack-burpee`, `cardio/dumbbell-burpee`, `cardio/jack-jump-male`, local `ex-030`, `ex-jumping-jacks`); **sin doble modalidad**; `abs/sledge-hammer` `REPS` (sin kg inventados); `upper-back/front-lever-reps` `REPS`.
- **Bandas (`band`) → `REPS`** sin inventar kilogramos; `bodyweight`/`other` sin carga → `REPS`.
- **Carga externa → `WEIGHT_REPS`**: barra, mancuernas, máquinas, poleas, kettlebell, smith, ez-bar, sled, lever (excepto isométricos front/back-lever→DURATION y sledge-hammer→REPS; cardio en máquina con `machine`→DURATION/REPS según regla; `barra fija`/dominadas→REPS). Semillas `trad/*`, ids locales `ex-*`, `custom/*`, `custom/...`, legacy sin prefijo resuelven por id en mapa, nombre y equipo; lo no resoluble no inventa carga.
- **Estiramientos estáticos (`category: 'stretching'`, nombre con «estiramiento/movilidad») → `DURATION`**; **cardio continuo** (correr, cinta inclinada, escaladora, bicicleta estática, elíptica, `wheel-run`, `push-to-run`, `short-stride-run`, `run-equipment`…) → `DURATION`; **cardio dinámico conteable → `REPS`**.
- **Excepciones documentadas (fuera del generador)**: `quads/farmers-walk`, `delts/dumbbell-single-arm-overhead-carry` (carga + distancia/tiempo) + `ex-029` (Caminata del granjero local); **no se les asigna modalidad**; el generador IA los **filtra** de los pools; no entran en `assertRoutineModesValid`.
- `verify ambiguos category 'other'`: `hamstrings/standing-single-leg-curl`, `upper-back/elevator`, `upper-back/standing-archer` (equipo `other`, sin carga) → `REPS`. `sled` = leg-press variants + `abs/sledge-hammer` (→`WEIGHT_REPS`/`REPS` según regla). Variantes dinámicas de plancha verificadas → no DURATION.

## 3. Correcciones de datos (aditivas, no destructivas)

- `src/data/exercises.json` (62): `ex-004/019/021/026/041`→`REPS`, `ex-025`→`DURATION`, estiramientos `ex-031…040`,`ex-042…061`→`DURATION`, `ex-030`/`ex-jumping-jacks`→`["REPS"]`, `ex-029` sin modalidad + excepción; resto conserva.
- `traditionalCatalog.ts`: estiramiento/movilidad `['REPS']`→`['DURATION']` (20); `trad/plank`→`DURATION`; propagación de medición en `buildTraditionalList.exercise`.
- **Semillas locales Dexie stale**: **no se reescribe ninguna fila**; la corrección se aplica en carga vía `measurementModeFor`. **Sin cambio de versión Dexie**, sin tocar sync/Firestore; campos nuevos opcionales; **no se borran rutinas/ejercicios/sesiones/series**.
- Customs/shared: `measurementMode` opcional → `measurementModes`/`defaultMeasurementMode` (aditivo).

## 4. Funcionamiento de las 3 modalidades

### Generador IA (`routineBuilderIA.ts`)

- `modeFieldsOf` + `modeContextFor` hacen **fallback al clasificador central** cuando falta `measurementModes` (nunca inventa modalidad).
- Excepciones filtradas de pools; `assertRoutineModesValid` rechaza sin modalidad; `validateSetForMode` por serie.
- `DURATION` **no inventa reps ni kg**: sin `reps`, `weight` ausente, `targetDurationSec` (catálogo o 45 s por defecto); preparaciones `durationMin` 3/5. `REPS` sin peso; `WEIGHT_REPS` `weight ?? 0`.
- **Preview IA editable**: `RoutineAIPreview` editable `sets` + `targetDurationSec` (DURATION) por ejercicio; **bloqueo de guardado incompleto** (series ≥1; DURATION segundos >0; reps válidas); preserva modo/históricos. `fromGeneratedDayExercises` **sin `reps:0` para DURATION**; `weight ?? null`.
- **Pregunta tras generar (minutos totales)**: el generador mantiene `sessionMinutes`/`durationMin` de la rutina (pregunta existente); la estimación `estimateRoutineMinutes` separa `targetDurationSec`.

### Formularios (`Rutina.tsx`, `BibliotecaCustomForm.tsx`)

1. **Simplificada** (`SimplifiedForm` + `addManualExercise`): selector de **modalidad**; campos por modo (Series + Peso+Reps / solo Reps / **Segundos**); DURATION sin peso ni reps; **bloqueo de guardado incompleto**; modo sugerido por nombre (canónico); persiste modo + `targetDurationSec`; custom reutilizada actualizada.
2. **Biblioteca/asistida** (`IntelligentPicker`): canónico vía `measurementModeFor(ex)` (+ declarado en custom/shared); `onAdd`/`onAddMany` propagan `measurementMode`/`targetDurationSec`; estiramientos DURATION; series por modo.
3. **Editor inline**: consciente de modalidad (Series; **Duración (s)** vs Reps + Peso según modo; peso oculto en REPS/DURATION).
4. **Ejercicio custom**: selector **Modalidad de medición** en `BibliotecaCustomForm`.
5. **Históricos**: items sin `measurementMode` → canónico del ejercicio → `WEIGHT_REPS`; no se reescriben; no se inventan valores.

## 5. Entrenamiento (`Entrenar.tsx`, `sessionStore.ts`, `measurement.ts`, `ExerciseSeriesTable.tsx`, `routine.ts`, `useTrainingSession`, `Inicio`, `useExerciseState`)

- `measurementMode` + `targetDurationSec` propagados `DayEx → startTraining/startSession → createReadySession/createSession → SessionExercise → exercisesOf → Entrenar`; **sobreviven recarga/reanudación** (persistidos en Dexie; `tableInitial` restaura segundos).
- `targetDurationSec` por serie (`PlannedSetSnapshot`, `plannedSets`, `exercisesOf`).
- **`validateSetRecord` obligatorio** en `confirmSetRecord` (mode canónica; sesión histórica sin modalidad → `WEIGHT_REPS`; DURATION legacy inference sólo con `actualDurationSec`); serie inválida **rechazada**.
- **`actualDurationSec` + `finishReason`** (`'target_reached' | 'finished_early'`, calculado vs objetivo) persistidos; **sin valores ficticios de peso/reps**; `actualReps` opcional; `actualWeight` `null`; `WEIGHT_REPS` sin peso informado → `null` (validación 0, persistencia null; nunca `""`→0 ni `null`→0 guardado).
- **`ExerciseSeriesTable`**: DURATION sin columna peso + **Duración (s)** editable (prefill objetivo; restaura confirmado); REPS sin kg; WEIGHT_REPS histórico intacto; `onComplete` 8º arg `durSec` solo en DURATION.
- `plannedSets`/`PlannedSetSnapshot`: reps no inventadas para DURATION (snapshot plan 0 interno no cuenta como actual; UI ramifica por modo); segundos nunca convertidos a reps.
- **Sin progresiones automáticas de tiempo**.

## 6. Historial / estadísticas (`metrics.ts`, `reportService`, `prs`, `history`, `contextBuilder`, `routineBuilderIA`, `activityMuscleMap`)

- **Segundos nunca sumados como reps ni volumen kg**: `actualReps` ausente→no aporta; volumen `weight*reps` no incluye DURATION; PR/1RM exige peso+reps; "cargas/reps reales" IA excluye DURATION.
- **Métricas temporales separadas sin alterar indicadores históricos**: nuevo `durationSecOf(sets)`; `volumeOf` intacto; series DURATION aportan 0 reps/0 volumen; campo `durationSec` en historial; **no progresiones automáticas de tiempo**.
- **Datos históricos**: sin `measurementMode` → `WEIGHT_REPS`; no se reescriben ni pierden registros; `completedAt` real; `validateSetRecord` no aplicado retroactivamente.

## 7. Archivos modificados

**Nuevos**: `src/services/training/measurementCatalog.ts`, `src/services/training/measurementCatalog.test.ts`, `src/data/exerciseGymGifsDB-v1.1.0.measurement.json`, `src/data/exerciseGymGifsDB-v1.1.0.fixture.json`, `CORRECCION_MEDICION_INFORME.md`.
**Core**: `src/services/training/measurement.ts` (reutilizado), `sessionStore.ts`, `domain.ts`, `metrics.ts`, `prs.ts`, `customExercises.ts`, `sharedExercises` (vía spread), `src/services/exerciseGym.ts`, `src/data/exercises.json`, `src/data/traditionalCatalog.ts`, `src/services/storage/routineStore.ts`, `src/utils/routine.ts`, `src/hooks/useTrainingSession.ts`, `src/hooks/useExerciseState.ts`.
**IA**: `src/services/ai/routineBuilderIA.ts`.
**UI**: `src/pages/Rutina.tsx`, `src/pages/Entrenar.tsx`, `src/pages/Inicio.tsx`, `src/pages/BibliotecaCustomForm.tsx`, `src/components/entrenar/ExerciseSeriesTable.tsx`.
**Reportes**: `src/services/report/reportService.ts`.
**Tests (aditivos/ajuste de fixture)**: `measurementModes.session.test.ts`, `routineBuilderIA.p1.test.ts`, `routineBuilderIA.etapa4.test.ts`, `src/test/fixtures/demoData.ts`. **No se desactiva/omite/reduce ninguna prueba**; los 2 ajustes cambian fixtures/setup a la nueva semántica conservando la aserción de rechazo (`req 8`, `rechaza fallback incompatible`).

## 8. Pruebas ejecutadas

- `npx tsc --noEmit` → **0 errores**; `tsc` dentro de `npm run build`.
- `npm run lint` (`eslint --max-warnings 0`) → **limpio**.
- `npm test` (vitest) → **236 archivos / 1.984 tests verdes**; **nota**: en esta máquina (FS sincronizada OneDrive + 236 workers en paralelo) aparecen **flakes esporádicos** (tests que pasan aislados y en `npm test` anterior); `npm run test:ci` (`vitest run --maxWorkers=4`, **script existente**) → **236/1.984 verde reproducible**. No se omite ninguna prueba.
- Cobertura nueva: `measurementCatalog.test.ts` (1.323+62+56; excepciones; isométricos; cardio; bandas; carga; dinámicas; customs/stale), `measurementModes.session.test.ts` (DURATION `actualDurationSec`+`finishReason`; validación obligatoria; persistencia recarga; REPS sin peso; WEIGHT_REPS).
- `npm run build` → `tsc && vite build` **✓**; presupuesto de bundle (`bundleBudget.test.ts`) verde (mapa en chunk async, no en arranque). Playwright e2e (`npm run playwright`) se ejecuta aparte (ver resultado adjunto en la ejecución; requiere browsers instalados).

## 9. Confirmación de conservación de datos históricos

- **Nada se borra ni reescribe**: no `clear`/migración destructiva; **no se incrementa versión Dexie**; no se tocan estructuras de sincronización; campos nuevos **opcionales aditivos**; semillas stale se **corregen en carga** sin modificar filas.
- Rutinas, ejercicios, sesiones y series previas siguen funcionando; históricos sin `measurementMode` → `WEIGHT_REPS`; `actualReps`/`actualWeight`/`actualDurationSec`/`finishReason` antiguos intactos; métricas históricas **no cambian**; no se inventan peso/reps/duración; `completedAt` real; upsert idempotente por `setRecordId` (recarga no duplica).

## 10. Pendientes / verificación no realizada

- **Excepciones `quads/farmers-walk`, `delts/dumbbell-single-arm-overhead-carry`, `ex-029`**: reconocidas y **fuera del generador**; **no se les asigna modalidad**; si se agregan **manualmente**, el usuario elige (legado→`WEIGHT_REPS`); su medición correcta (carga + distancia/tiempo) **queda pendiente** como en la especificación. Se decidió no inventar reps/kg.
- **Farmers-walk `quads/farmers-walk`** cubierto por la excepción externa; verificar que su categoría `other` no sea anomalía del remoto (fixture local confirma id).
- **Playwright e2e**: no verificado de forma reproducible en este entorno si faltan browsers; `npm test`/`test:ci` (vitest integración) verdes. No se ejecutó despliegue ni `worker` staging.
- **Dexie stale rows**: la corrección es en carga; no se migró DB; no se persistió el modo canónico en filas existentes.
- **Modo REPS forzado vs clasificador para customs legacy sin equipo**: histórico→`WEIGHT_REPS`; canónico clasificable→aplicado; no se inventa kg.
- **`sled`**: según regla→`WEIGHT_REPS` salvo `abs/sledge-hammer`→`REPS`. **`lever`**: `abs/front-lever`/`upper-back/back-lever`→`DURATION`; `upper-back/front-lever-reps`→`REPS`; resto→`WEIGHT_REPS`.
- Sin verificación visual/manual del navegador real; sin test de carga con usuario; flakiness e2e/parallel anotado.

---

**Ponytail**: cambios mínimos y aditivos; sin nuevas dependencias, sin Dexie, sin reestructuración; módulo central reutilizado. Omitido: catálogo `category 'other'` exhaustivo manual, migración de datos, modos duales para las 2 excepciones, timer cronometrado (entrada de segundos + `finishReason`), curación visual UI. Riesgo: flakiness de tests en 236 workers en FS synced (verde con `test:ci`); excepciones pendientes; clasificación de nombres libres manuales sin equipo; no e2e Playwright ni revisión visual real.
