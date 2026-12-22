# Feature Specification: Tarjeta de ranking general en Inicio (027 · prompt SPEC 026)

**Feature Branch**: `main` (entrega directa, sin commit)

**Created**: 2026-12-21

**Status**: Implementado; **modificado por la spec 031** (FR-004: la reserva sigue calculándose igual pero ya no se menciona ni se marca en la UI — solo "Tu puesto"; el campo `progressIndex` ahora guarda el puntaje IP + días de uso, ver031)

**Input**: "Tarjeta propia en Inicio con el puesto del usuario en el ranking general, sin mostrar nunca la cantidad total de usuarios. Elegibilidad por cumplimiento de rutina en los últimos 28 días. Puestos 1 a 20 reservados (sin usuarios falsos) hasta 100 participantes. Campos aditivos `eligible` y `streakDays` en `publicRanking` con reglas retrocompatibles."

> Nota de numeración: el repo ya tenía `.specify/specs/025-restore-segundo-plano`, por lo que esta fase usa el directorio `027-ranking-inicio` (el prompt la llama SPEC 026).

## Requisitos

- **FR-001**: Tarjeta nueva en Inicio (`RankingCard`) con el puesto del usuario en el ranking general. **Nunca** muestra la cantidad total de usuarios/participantes (ni en texto visible, ni en `aria-label`, ni en caché/estado expuesto).
- **FR-002**: Elegibilidad ("cumple con su rutina"): rutina activa y, en los últimos 28 días:
  - ninguna falta, ni siquiera cubierta por ficha;
  - al menos 1 sesión por semana (semanas calendario lunes–domingo ya cerradas dentro de la ventana; la semana en curso se puede cumplir hoy);
  - la racha no está pausada todo el período.
    Todos los parámetros editables viven en `src/services/social/rankingPolicy.ts` (`ELIGIBILITY_WINDOW_DAYS = 28`, `ELIGIBILITY_MIN_SESSIONS_PER_WEEK = 1`, `RESERVED_TOP_COUNT = 20`, `RESERVED_TOP_RELEASE_AT = 100`, `STREAK_DAYS_MAX = 999`).
- **FR-003**: Un usuario no elegible no ve puesto: ve un mensaje motivador que explica qué le falta, sin humillar ni mostrar cifras de otras personas. No recibe podio por ser "el menos malo".
- **FR-004**: Puestos reservados: mientras haya menos de `RESERVED_TOP_RELEASE_AT = 100` participantes, los puestos 1 a `RESERVED_TOP_COUNT = 20` están reservados e inalcanzables. El primer elegible real se muestra en el puesto 21; el resto sigue en orden. La tarjeta muestra "Los puestos 1 a 20 están reservados por ahora" y los puestos reservados se muestran como "Reservado", nunca como personas ni perfiles falsos. Al llegar a 100 participantes la reserva se desactiva sola y el puesto pasa a ser el real entre elegibles.
- **FR-005**: El conteo de participantes se hace con una consulta de conteo agregada sobre `publicRanking` (`getCountFromServer`), nunca descargando todos los documentos ni mostrando el número. Si no se puede contar (sin conexión), se mantiene el último estado en caché y no se desbloquea la reserva por error (sin caché, la reserva queda activa por defecto).
- **FR-006**: Datos y reglas aditivos:
  - `publicRanking` acepta campos opcionales `eligible` (boolean) y `streakDays` (número entero acotado 0..999).
  - `firestore.rules` amplía `hasOnly` y valida los opcionales; un documento con los 5 campos actuales sigue siendo válido y cuenta como no elegible.
  - El puesto se calcula con conteo agregado sobre documentos `eligible == true` con `progressIndex > mi IP` (+ desplazamiento de reserva si corresponde). Se agrega el índice compuesto aditivo en `firestore.indexes.json` y se referencia en `firebase.json`.
- **FR-007**: La elegibilidad se calcula en el cliente (autodeclarada); riesgo residual documentado en el informe.
- **FR-008**: Se revisa si la inclusión en el ranking ya es opt-in. No lo es: publicar `publicRanking` ocurre siempre que exista IP; no se cambia y se reporta.
- **FR-009**: UI accesible con estados: cargando, sin conexión (usa caché), no elegible, elegible con puesto y podio en construcción. Español rioplatense, paleta Althea, sin totales. El podio muestra puestos reservados como "Reservado" y, con la reserva desactivada, solo personas elegibles reales; si no hay al menos 3 elegibles queda "en construcción".

## Fuera de alcance

- Backend/Cloud Functions de validación de elegibilidad o IP.
- Cambiar la inclusión opt-in del ranking (se reporta que no es opt-in).
- Migraciones de datos reales, deploy o commit.
