# Tasks: Racha individual con pausa y ranking por IP

**Input**: `spec.md` + `plan.md` de `.specify/specs/018-racha-ranking-progreso/`

**Tests**: obligatorios para los motores puros y para la preservación de datos (regla del repo). No se implementa nada sin tests que prueben datos previos.

## Phase 1: Fundacional

- [x] T001 Extraer `loadTrainedDates(from)` e `isTrainedStatus(status)` en `src/services/training/programDays.ts` y usarlos en `src/services/social/energyData.ts`. Correr `energy.test.ts` y los tests de `energyData` sin cambios.
- [x] T002 Agregar campos opcionales: `SocialEntry.progressIndex?: number | null` en `src/services/social/types.ts`; `streakPauses?: Array<{start:string;end:string;createdAt:string}>` y `percentileOptIn?: boolean` en el tipo `UserProfile` (`src/types.ts`).
- [x] T003 Ampliar `firestore.rules` (`socialGroups/{groupId}/entries/{uid}`) con `'progressIndex'` en `hasOnly`. Sin otros cambios de reglas.

**Checkpoint**: `tsc` y tests de energía pasan; nada existente se modifica ni se borra.

## Phase 2: US1 — Racha individual (P1, MVP)

**Goal**: la tarjeta de Inicio muestra la racha real.

- [x] T004 Implementar `src/services/streak/streak.ts`: tipos `StreakDay`/`StreakState`, replay determinístico (entreno +1, descanso +1, falta −5/−10, piso 0, ficha cubre, pausa neutral aunque entrene, 7 válidos = 1 ficha máx. 5, máximo histórico).
- [x] T005 [P] Tests `src/services/streak/streak.test.ts`: descanso suma; falta simple y consecutiva; piso 0; ficha consumida; ficha ganada a los 7; tope 5; pausa congela entrenando o no; máximo histórico no baja.
- [x] T006 Implementar `src/services/streak/streakData.ts`: lee sesiones/CF/actividad, arma días desde el inicio del historial (máx. 400 días), aplica `cycle.startDate` (antes: entrenado suma, no entrenado neutral), pausas del perfil y devuelve `no-routine` sin ciclo.
- [x] T007 Crear `src/components/home/Racha.tsx`: estados `no-routine`/`active`/`paused`, número real, anillo de rango, estado de hoy, fichas, máximo histórico, enlace a `/social` solo si hay grupo.
- [x] T008 Reemplazar `RachaGrupo` por `Racha` en `src/pages/Inicio.tsx` (misma posición, debajo de `WaterBottle`) y borrar el componente simulado.

**Checkpoint**: con datos locales, la racha visible coincide con el historial; sin rutina muestra el estado vacío.

## Phase 3: US4 — Pausa (P4)

- [x] T009 Agregar en `streakData.ts`: `savePause(start, end)` con validación de `start >= mañana`, fin posterior al inicio y rechazo de superposiciones; `cancelPause(createdAt)` que solo recorta el futuro. Sin cupo ni tope.
- [x] T010 Agregar el diálogo de pausa en `Racha.tsx`: fecha de inicio (mínimo mañana) y fecha de fin libres; estado "Pausa hasta {fecha}"; cancelar. Con `useDialogA11y`.
- [x] T011 [P] Tests de pausa: congelar 10 días; entrenar en pausa no cambia nada; inicio hoy se rechaza; superposición se rechaza; cancelar termina la pausa.

**Checkpoint**: pausar 10 días no cambia el número, entrene o no; el IP no se altera.

## Phase 4: US2 — IP, peso y ranking (P2)

- [x] T012 Implementar `src/services/social/progressIndex.ts`: base (6 sesiones/14 días), ventana 28 días, peso por ventana (promedio → medición anterior → absoluto), e1RM ÷ peso, reps × peso, segundos × peso, mapeo ±50 %, constancia, hidratación proporcional, renormalización 45/15/15/15/10, `ip` nulo sin calibración.
- [x] T013 [P] Tests `progressIndex.test.ts`: pesos suman 100; pilar ausente se excluye; sin peso usa absoluto y lo marca; bajar de peso manteniendo e1RM sube; subir peso y e1RM en la misma proporción queda neutro; tope +50/−50; nutrición no puntúa; sin calibración = null.
- [x] T014 Implementar `src/services/social/progressData.ts`: primera sesión, ventana base, ventana actual, sets por `sessionId`, agua por día, `bodyMeasurements` y perfil.
- [x] T015 Actualizar `src/services/social/groups.ts`: `entryFromDoc` con default `null`; orden por `progressIndex ?? -1`, luego `sessions`, luego nombre.
- [x] T016 Actualizar `src/pages/Social.tsx`: calcular el IP al abrir el grupo, incluirlo en `publishEntry` y mostrar "IP 76" o "Calibrando" (volumen como dato secundario).
- [x] T017 [P] Tests de ranking: orden por IP; entrada vieja sin `progressIndex` se lee `null` y queda al final; desempate por sesiones y nombre.
- [x] T018 Mostrar el desglose del IP en `Social.tsx` o `Racha.tsx`: peso usado, pilares activos y si fue relativo o absoluto.

**Checkpoint**: dos entradas sintéticas (volumen alto estancado vs volumen bajo +30 %) ordenan por mejora; el desglose explica el peso.

## Phase 5: US3 — Percentil global (P3)

- [x] T019 Implementar `functions/src/progress.ts`: callable `publishProgress`, validación de auth e `ip` 0-100, doc privado `progressPrivate/{uid}` (fuera de `users/{uid}` para que el cliente no pueda manipular su banda), histograma `stats/progressIndex` (20 bandas), transacción y retorno de percentile.
- [x] T020 [P] Test de la Function: validación de rango, auth obligatoria, movimiento de banda, cálculo del percentile, sin datos personales en `stats`.
- [x] T021 Implementar `src/services/social/percentile.ts`: callable, caché `althea:percentile`, fallback a caché sin red.
- [x] T022 Agregar en `Racha.tsx` el aviso único de consentimiento y el flag `percentileOptIn`; mostrar "Mejor que el X %" solo si está activo.
- [x] T023 [P] Test de percentil: sin conexión usa caché; sin caché devuelve null; opt-in apagado no llama.

**Checkpoint**: usuario sin grupo ve percentil o el aviso; con opt-in apagado no se envía nada.

## Phase 6: Cierre

- [x] T024 Actualizar `docs/` con la regla de racha, pausa y pesos del IP (una página breve).
- [x] T025 `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`, `npm run check:release`. Verificado: tsc/lint/build/check:release OK; suite completa 2092/2092 en 254 archivos y 11/11 tests de Functions. Los 7 fallos de `Biblioteca.*` y `ExerciseSeriesTable.*` vistos antes no reaparecieron con red disponible; dependen de la API externa de ejercicios. `npm test` con workers ilimitados puede dar timeouts por carga (preexistente, también en HEAD).
- [x] T026 QA: descanso, falta, ficha, pausa con y sin entrenamiento, ranking con y sin IP, cambio de peso y percentil offline cubiertos por tests automáticos (racha, IP, ranking, percentil, Functions); estados vacíos y layout de Inicio verificados en la app. Límite: el percentil real necesita `publishProgress` desplegada y no se sembraron datos personales en el navegador de revisión.

## Dependencias

- T001 bloquea T006 y T012.
- T002 bloquea T006, T009, T015 y T022.
- T004 → T005 → T006 → T007 → T008.
- T012 → T013 → T014 → T015 → T016 → T017 → T018.
- T019 → T020 → T021 → T022 → T023.
- T025 y T026 al final.

## Notas

- No se agregan dependencias ni se cambia la versión de Dexie.
- No se borran documentos ni se reescriben entradas sociales existentes.
- `bodyMeasurements` es solo lectura; no se crea almacenamiento nuevo para el peso.
- Inicio no muestra Energía/Puntos de Impulso: la tarjeta de racha es la única de constancia. Energía sigue en Social, con su motor y umbrales sin cambios.
- Si Cloud Functions no está desplegado, T019-T023 se pueden posponer sin frenar US1/US2.
