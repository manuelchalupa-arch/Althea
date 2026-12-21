# Feature Specification: Racha de entrenamiento v2 (026 · prompt SPEC 025)

**Feature Branch**: `main` (entrega directa, sin commit)

**Created**: 2026-12-20

**Status**: Implementado y verificado localmente

**Input**: "Racha de entrenamiento v2: la racha cuenta solo entrenamiento (cualquier sesión). Descanso por cuota semanal igual a los días de descanso de la rutina, con marca 'Hoy descanso'. Penalidades suaves. Tabla aditiva streakRestMarks (Dexie v35, sync y backup). Garantía: ninguna racha actual baja. Interruptor VITE_FEATURE_STREAK_V2 encendido por defecto."

> Nota de numeración: el repo ya tenía `.specify/specs/025-restore-segundo-plano`, por lo que esta fase usa el directorio `026-racha-v2`.

## Contexto

- Motor puro: `src/services/streak/streak.ts` (`computeStreak`, `MAX_CHIPS=5`, `VALID_DAYS_PER_CHIP=7`, `MISS_PENALTY=5`, `CONSECUTIVE_MISS_PENALTY=10`).
- Datos: `src/services/streak/streakData.ts` reconstruye 400 días con `resolveDisplayCycle`, `getTrainingDayForDate`, `loadTrainedDates` y `userProfile.streakPauses`.
- Base local `trainPWA` en Dexie v34; la racha no se persiste, se recalcula.
- Sincronización/backup: solo lo registrado en `SYNC_TABLES` se sincroniza y respalda.

## Requisitos

- **FR-001**: La racha usa solo entrenamiento; cualquier sesión (gimnasio, CrossFit, actividad) cuenta vía `loadTrainedDates`.
- **FR-002**: Cuota semanal (semana lunes–domingo, `weekStartKey`): `R` = cantidad de días de descanso de la rutina esa semana (`getTrainingDayForDate`, `plan.isRest`). Día entrenado siempre válido. Día sin entreno es descanso válido si es descanso del plan o está marcado "Hoy descanso" ese mismo día, y mientras los descansos válidos de la semana ≤ `R`; candidatos en orden cronológico, primeros `R` valen. Excedente en día de entreno planificado = falta. Día sin plan y sin entreno = neutral. Pausas ganan siempre. Hoy conserva gracia de 24 h.
- **FR-003**: Penales suaves v2 sin ficha: 1ª falta = 0 días (marca "racha en riesgo"); 2ª consecutiva = −`MISS_PENALTY`; 3ª+ = −`CONSECUTIVE_MISS_PENALTY` cada una; piso 0. Fichas, `validRun` y gracia iguales. Valores en constantes editables en `streak.ts`.
- **FR-004**: Garantía: para todo historial, racha v2 ≥ racha v1 (test de propiedad).
- **FR-005**: Tabla Dexie `streakRestMarks` en versión 35 solo aditiva (sin tocar v1–v34 ni upgrades): `{ id: fecha, date, markedAt, canceledAt? }`. Nunca se borra: cancelar completa `canceledAt`.
- **FR-006**: `streakRestMarks` registrada en `SYNC_TABLES` como personal, `appendOnly`, `deletions: 'none'`, `idField: 'id'`, reglas Firestore solo dueño (regla genérica `users/{uid}/{document=**}`), backup/sync/export/import compatibles con copias anteriores.
- **FR-007**: UI Racha: botón "Hoy descanso" con confirmación (solo hoy), contador "Descansos esta semana: x de R", estado "racha en riesgo", copy rioplatense, paleta Althea, accesibilidad. Con cuota agotada el botón se deshabilita y explica "Ya usaste tus N descansos de esta semana".
- **FR-008**: Interruptor `VITE_FEATURE_STREAK_V2`: encendido por defecto, `"0"` vuelve al comportamiento v1 sin mutar datos. Documentado en `.env*.example`; `verify-build-env.mjs` no falla.

## Escenarios de borde

- Semana incompleta (rutina empieza a mitad de semana): `R` cuenta solo los días con plan de esa semana.
- Cambio de rutina a mitad de semana: `R` se calcula con la rutina vigente (misma fuente que el historial de racha).
- Pausa: no consume cuota, no resta, congela; una pausa sobre día de descanso no gasta cupo.
- Marca para hoy con cuota agotada: botón deshabilitado y función de datos rechaza la escritura.
- Cancelación: `canceledAt` completa el registro; la marca cancelada deja de contar; nunca se borra la fila.
- `VITE_FEATURE_STREAK_V2=0`: `loadStreak` usa `computeStreak` v1; no se muestran controles nuevos ni se escriben marcas.

## Fuera de alcance

- Nutrición y monedas.
- Cambios en versiones previas de Dexie o upgrades existentes.
- Migraciones sobre datos reales, deploy o commit.
