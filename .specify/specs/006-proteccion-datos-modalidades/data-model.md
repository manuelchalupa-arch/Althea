# Data model 006 — modalidades, duración, datos físicos, sync

Todo **aditivo**; nada destructivo; versiones Dexie `N+1`; campos nuevos **opcionales**; compatibilidad hacia atrás.

## 1. MeasurementMode (NUEVO — Prioridad 1)

```ts
export type MeasurementMode = 'WEIGHT_REPS' | 'REPS' | 'DURATION'

// En Exercise (seed), CustomExercise, RoutineExercise, SessionExercise:
measurement?: MeasurementMode          // modalidad fija
allowedModes?: MeasurementMode[]       // conjunto permitido (si no hay measurement fija)
// selección hecha por el usuario al incorporar el ejercicio a una rutina:
chosenMode?: MeasurementMode           // default measurement ?? allowedModes[0] ?? inferLegacy()
```

- **No deducir por equipamiento.** Peso corporal ≠ REPS-only: puede ser `REPS` o `DURATION`.
- **Compatibilidad legacy**: sin campos → `inferLegacyMode(exercise)`:
  - si hay `targetWeight`/`actualWeight` históricos → `WEIGHT_REPS`
  - si hay reps pero sin peso → `REPS`
  - si solo duración explícita → `DURATION`
  - **no inventar** tiempos/cargas/reps; `weight` ausente sigue `null`; reps ausente no se rellena con 0 como dato real.
- `WEIGHT_REPS`: reps+peso por serie. `REPS`: cantidad por serie, **peso no exigido**. `DURATION`: duración objetivo por serie.
- Pregunta de modalidad **solo** si `!measurement && allowedModes.length > 1`. Plancha (`DURATION` fija) no pregunta. Press banca/militar `WEIGHT_REPS`. Burpees/Jumping Jacks `allowedModes=[REPS,DURATION]` → el usuario elige al incorporar a rutina.
- **Jumping Jacks** añadir al catálogo (`src/data/exercises.json` o `customExercises`), `allowedModes=[REPS,DURATION]`.
- **Plancha abdominal** ya existe; fijar `measurement='DURATION'` sin tocar datos previos.

## 2. Per-set duration + finish reason (NUEVO — Prioridad 2, sin reutilizar `durationMin`)

```ts
// PlannedSetSnapshot:
targetDurationSec?: number            // duración objetivo por serie (DURATION)

// SetRecord (aditivo):
mode?: MeasurementMode                // copia de la modalidad efectiva de la serie
targetDurationSec?: number | null     // objetivo (conservado aunque termine antes)
actualDurationSec?: number | null     // tiempo EFECTIVO transcurrido
finishReason?: 'target_reached' | 'finished_early' | null
// status sigue PENDING|COMPLETED|SKIPPED; una serie temporizada que termina => COMPLETED
```

- `durationMin` (Sesión legacy) y `durationMinutes` (`activitySessions`) **no se reutilizan** para duración de serie.
- Parámetros por serie cuando la arquitectura lo admite (`PlannedSetSnapshot[]`). `SetType` no es modalidad; coexiste.
- `plannedReps` para `DURATION`-only: no exigir reps; no fabricar valores; mantener compat con lectores actuales (campos opcionales).

## 3. Exercise timing state (RUNTIME, no sync de "done"; persistencia local; Prioridad 2)

```ts
interface SetTimerState {
  // similar a restTimerState; propio, no CrossFit, no descanso
  sessionId: string;
  setRecordId: string;
  startedAtEpochMs: number; // Date.now al iniciar
  targetDurationSec: number; // editable antes de iniciar
  accumulatedPauseMs: number;
  pausedAtEpochMs?: number | null;
  status: 'IDLE' | 'RUNNING' | 'PAUSED';
}
// tiempo efectivo = (now - startedAt - accumulatedPause) recalcular SIEMPRE; NUNCA contador++
// persistir local (Dexie); sobrevivir cierre/recarga; recalcular en visibilitychange
```

**No confundir** con `restTimerState` (descanso) ni `cfTimerState` (CrossFit).

## 4. Onboarding / físicos (Prioridad 5)

```ts
// UserProfile (aditivo; NO eliminar age ni nada):
birthDate?: string                   // ISO yyyy-mm-dd. age NO se guarda fija si hay birthDate.
age?: number                         // legacy; si no hay birthDate se respeta; NO se inventa birthDate desde age.
weightKg?: number                    // peso actual
heightCm?: number
targetWeightKg?: number              // opcional
// validaciones: peso/altura rangos; nombre no vacío; birthDate no futura; edad calculada >=0
```

```ts
// edad dinámica (pure fn): calcularAge(birthDateISO, hoyISO): number
//   = años completos; considerar si el cumpleaños del año actual ya ocurrió (mes/día).
```

- **Peso actual inicial → medición corporal inicial**: al terminar onboarding, crear `bodyMeasurements` (`{localDate, weightKg, heightCm?}`) sin pisar mediciones existentes. No confundir con `targetWeightKg`.
- **IA** recibe `age` calculada + `weightKg/heightCm/targetWeightKg` válidos. Sin inventar.
- Onboarding **obliga** Nombre, Fecha nacimiento, Peso, Altura; **Peso objetivo opcional**. Existentes respetados. `onboardingDrafts` ya persiste borrador; `onboardingDone`/gate. **Restaurar** estos campos (hoy Prioridad-5 dice "restaurar e incorporar"; hoy no todos están).

## 5. Sync table classification (Prioridad 0-A; objetivo completo)

| Clase                                                      | Ejemplos (tabla)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Dato usuario (debe ir a nube)**                          | userProfile, routineStore(meta/routines)+routineDays+routineExercises, routines, sessions, setLogs(legacy ro), trainingSessions, sessionExercises, setRecords, sessionEvents, postWorkoutSurveys, negativeSets, exerciseObservations, bodyMeasurements, recoveryChecks, hydrationLogs, hydrationBottles, hydrationBottleLogs, nutritionDiary, nutritionAdherence, customFoods, painLogs, customExercises, weeklySequences, cycleVersions, chatMessages, chatConversations, coachMemory, decisionLog, exerciseRecords, exerciseState?, activitySessions, cfWods, cfSchedule, cfResults, cfMarks, sessionOverrides?, sessionChanges?, sessionObservations?, onboardingDrafts?, notifConfigs?, unifiedNotifConfigs?, requiredActionStates? |
| **Dato derivado (regenerable; no crítico; sync opcional)** | scoreSnapshots, muscle metrics, progress, progression, prs, summaries                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Caché (local-only; seguro perder)**                      | exerciseGymCache, exerciseKnowledge?, knowledgeDocuments?, sharedExercises(local cache), restTimerState, cfTimerState, notifLog, feedbackOutbox/ feedback local mirrors, migrationStatus                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Catálogo estático**                                      | exercises (semilla `exercises.json`), muscle atlas, exercise gym remoto                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

**GAP P0-A:** hoy la tabla `TABLES` de sync **no incluye** todas las de "Dato usuario" (p. ej. `hydrationBottles`, `hydrationBottleLogs`, `nutritionAdherence`(sí), `customFoods`, `sessionOverrides`, `onboardingDrafts`, `restTimerState`(no es crítico), `painLogs`(sí), `notif*`, `sessionChanges`, `sessionObservations`, `exerciseState`, `scoreSnapshots`, `exerciseKnowledge`, `sharedExercises`, `feedback`, `weeklySequences`(sí)...). Requisito P0-A: **ninguna tabla propia del usuario queda fuera**; lo demás clasificado. Las que son caché/estáticas se justifican local-only, no por olvido. **No implementado en este paso.**

## 6. Migration plan (aditivo, sin perder datos)

1. Dexie `version(30).stores({...})` sin borrar tablas; nuevas tablas (`setTimerState`) vacías. No migrar datos destructivo.
2. Nuevos campos opcionales; no reescribir registros existentes.
3. `inferLegacyMode` para leer registros sin `mode`. `targetDurationSec`/`actualDurationSec` ausentes = null, no 0 fabricado.
4. `birthDate` opcional; si solo `age`, respetar; no inventar `birthDate`.
5. Sync `downloadFailed`/`routinesUploadFailed` aditivos (no rompen consumidores).
6. **No** borrar `syncQueue`/`syncDeletes` pendientes en migración. `clearUserDataOnAccountDelete` solo tras verificar remoto (ya).

## Constitución

Principio II vs P0 → emendar; Principio I ("nunca re-envío total") vs `syncAll` full + cola → reconciliar. Ver `plan.md`.
