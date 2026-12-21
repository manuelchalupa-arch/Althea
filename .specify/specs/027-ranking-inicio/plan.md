# Plan de implementación — 027 Ranking general en Inicio (prompt SPEC 026)

## Enfoque

Todo aditivo: sin cambios de schema Dexie, sin tablas nuevas, sin tocar datos existentes. La elegibilidad se calcula localmente reutilizando la construcción de días de la racha v2 (`streakData`). El estado de la tarjeta usa conteos agregados de Firestore y caché local sin totales.

## Cambios

1. **Política pura (`src/services/social/rankingPolicy.ts`)**:
   - Constantes editables: `RESERVED_TOP_COUNT = 20`, `RESERVED_TOP_RELEASE_AT = 100`, `ELIGIBILITY_WINDOW_DAYS = 28`, `ELIGIBILITY_MIN_SESSIONS_PER_WEEK = 1`, `STREAK_DAYS_MAX = 999`.
   - Reserva: `isTopReserved(participants)` (true si `< 100`; ante valor inválido/desconocido true para no desbloquear por error), `positionForAbove(countAbove, reserved)` = arriba + 1 + 20 si reserva activa.
   - Elegibilidad pura `computeRankingEligibility({ hasActiveRoutine, today, days, weekRestQuota })` → `{ eligible, reasons }` con razones `no-routine`, `misses`, `weekly-sessions`, `paused-all`. Replica la clasificación de días de racha v2 (cuota semanal cronológica, pausa gana, hoy con gracia) sin fichas, de modo que una falta cubierta por ficha igual descalifica. Chequeo de sesiones por semana calendario cerrada y pausa durante los 28 días.
   - `clampStreakDays(days)` acota a 0..999.
2. **Snapshot local (`src/services/streak/streakData.ts`)**: exportar `loadStreakEligibilitySnapshot()` que devuelve `{ kind: 'no-routine' }` o `{ kind: 'ok', today, days, weekRestQuota }` reutilizando `loadActiveContext()` (sin duplicar reglas de plan/cuota).
3. **Elegibilidad local (`src/services/social/rankingEligibility.ts`)**: `loadRankingEligibility()` combina snapshot + `computeRankingEligibility` + `computeStreakV2` para `streakDays` acotado. No depende del flag `VITE_FEATURE_STREAK_V2` (es análisis de cumplimiento de 28 días).
4. **Publicación y lectura (`src/services/social/publicRanking.ts`)**:
   - `PublicRankingRow` incorpora `eligible: boolean` (documento viejo sin campo = `false`) y `streakDays?: number` acotado.
   - `publishPublicRanking(ip, stats?)` incluye `eligible` y `streakDays` si están disponibles (si no se pasan, los calcula con `loadRankingEligibility()`; si falla, publica el payload clásico de 5 campos, compatible con reglas).
   - `loadPublicRanking` filtra filas elegibles (`where eligible == true`), calcula `myPosition` contando elegibles con IP mayor + desplazamiento de reserva, y mantiene `total` solo en la API/caché existente por compatibilidad (la UI deja de mostrarlo).
5. **Estado de tarjeta (`src/services/social/rankingStatus.ts`)**:
   - `loadRankingCardStatus(myIp)` calcula elegibilidad local, cuenta participantes con `getCountFromServer(collection(publicRanking))` (solo para decidir reserva, nunca se guarda ni expone el total), calcula puesto con `getCountFromServer` sobre `eligible == true && progressIndex > ip`, y arma podio: reservado si reserva activa; si no, hasta 3 filas elegibles (`getDocs` limitado a 3); con menos de 3 → `building`.
   - Caché `althea:rankingCard:<uid>` guarda solo `{ eligible, reasons, position, reserved, podium, podiumEntries, updatedAt }` (sin totales). Si falla la red o no hay configuración, devuelve el último estado cacheado con `offline: true` y `hasCache`; sin caché usa reserva activa por defecto y no inventa puesto.
6. **Reglas e índices**:
   - `firestore.rules` `publicRanking`: `hasOnly` suma `eligible`/`streakDays`; valida `eligible is bool` y `streakDays is int` 0..999 cuando están presentes; el payload viejo de 5 campos sigue válido.
   - `firestore.indexes.json` nuevo con índice compuesto `publicRanking (eligible ASC, progressIndex ASC)`; `firebase.json` referencia `indexes`.
7. **UI**:
   - `src/components/home/RankingCard.tsx`: tarjeta accesible (título, estados con `role="status"`/textos claros, sin totales) montada en `Inicio.tsx` debajo de la racha. Estados: cargando, sin conexión con/sin caché, no elegible con motivos, elegible con puesto (#), reserva visible, podio reservado ("Reservado"), podio en construcción y podio listo con hasta 3 elegibles reales.
   - `PublicRankingCard` (Social): deja de mostrar `de {total}`, muestra solo elegibles y el mensaje de reserva; `Podium` del Social sigue mostrando solo filas elegibles filtradas.
8. **Tests**:
   - `rankingPolicy.test.ts`: reserva activa hasta 100 (incluye 99/100), desplazamiento 20, posiciones, nunca expone totales, elegibilidad (sin rutina, falta reciente, falta cubierta por ficha, falta fuera de ventana, semana sin sesiones, semana en curso, pausa parcial/total, descanso por cuota/marca, borde de ventana).
   - `rankingEligibility.test.ts`: integración con Dexie (rutina activa, sesiones, marcas, pausa, `streakDays` acotado).
   - `rankingStatus.test.ts`: mocks de Firestore; reserva activa/inactiva, conteo agregado (no descarga todos), puesto con offset, caché offline no desbloquea, sin caché no inventa puesto, nunca expone total.
   - `publicRanking.test.ts`: parseo de campos viejos/nuevos, filtro de elegibles, publicación con campos aditivos, caché existente.
   - `rules.emulator.test.ts`: payload viejo válido, payload nuevo válido, inválidos rechazados (tipos, rango, campo extra), dueño-only.
   - `RankingCard.test.tsx`: todos los estados, accesibilidad y assert de que ningún texto/aria contiene el total.

## Impacto y rollback

- **Datos/cuentas/rutinas**: sin migración de schema ni borrados; no se toca Dexie. Solo se agregan campos opcionales a documentos `publicRanking` al publicar y un índice/rules aditivos.
- **Rollback**: quitar el componente de Inicio y las llamadas nuevas deja todo funcionando; los documentos con campos extra siguen siendo leídos por clientes viejos (las reglas viejas los rechazarían al publicar hasta revertir reglas, pero leer sí). El índice es inocuo.
- **Riesgo residual**: elegibilidad e IP autodeclarados por el cliente; inclusión en ranking no es opt-in (se reporta, no se cambia); la reserva depende del conteo de `publicRanking` (si un cliente viejo no actualiza, cuenta como participante válido pero no elegible).
