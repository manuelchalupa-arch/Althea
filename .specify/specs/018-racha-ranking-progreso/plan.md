# Implementation Plan: Racha individual con pausa y ranking por IP

**Branch**: `018-racha-ranking-progreso` | **Date**: 2026-12-12 | **Spec**: `.specify/specs/018-racha-ranking-progreso/spec.md`

## Summary

Se separan dos motores que hoy están mezclados:

1. **Ranking**: nuevo módulo puro que calcula un IP 0-100 contra la línea base propia, normalizado por peso corporal (fuerza relativa, reps × peso, segundos × peso, constancia, hidratación). Se publica en `SocialEntry.progressIndex` y el ranking ordena por ese valor.
2. **Racha**: módulo puro que recorre los días del programa (entrenamiento cumplido o descanso planificado) y devuelve días, fichas, máximo histórico y estado de pausa. Se muestra en Inicio y es individual.

El percentil global se resuelve con una Cloud Function callable que actualiza un histograma anónimo por bandas y devuelve el percentile; el cliente cachea el último valor. Todo es aditivo: no hay migración destructiva, ni documentos borrados, ni cambios en rutinas, sesiones o perfiles existentes.

## Technical Context

**Language/Version**: TypeScript 5.x, React 18, Vite 6.

**Primary Dependencies**: Dexie (IndexedDB), Firebase Auth + Firestore, `firebase-functions` v2 (ya instalado en `functions/`), Tailwind.

**Storage**: Dexie local como fuente de verdad (sesiones, `setRecords`, hidratación, perfil). Firestore solo para grupos (`socialGroups`) y el agregado anónimo (`stats/progressIndex`).

**Testing**: Vitest (`npm test`), tests unitarios de módulos puros y tests de datos existentes.

**Target Platform**: PWA móvil primero (320-430 px), offline-first.

**Performance Goals**: cálculo de racha e IP < 30 ms con ≤ 400 días de historial; sin consultas de red para la racha.

**Constraints**: sin nuevas dependencias; sin migración Dexie; sin cambios destructivos en Firestore; el percentil degrada sin conexión.

**Scale/Scope**: 3 módulos puros nuevos, 2 loaders, 1 componente de UI reemplazado, 1 callable, 1 regla ampliada.

## Constitution Check

| Principio               | Cumplimiento                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| I. Offline-First        | Racha e IP se calculan en local; el percentil usa caché y nunca bloquea. Pasa.              |
| II. Privacy-First       | Solo se envía el número de IP, opt-in explícito, sin identidad en el agregado. Pasa.        |
| III. Mobile-First       | La tarjeta mantiene el tamaño actual; sin imágenes ni video. Pasa.                          |
| IV. Deterministic Rules | Cálculos puros en TS; sin IA. Pasa.                                                         |
| V. User Control         | Se muestra el desglose del IP y las reglas de racha; la pausa la controla el usuario. Pasa. |

## Project Structure

### Documentación

```text
.specify/specs/018-racha-ranking-progreso/
├── spec.md
├── plan.md      # este archivo
└── tasks.md
```

### Código

```text
src/services/streak/
├── streak.ts              # motor puro (días, fichas, pausa, máximo)
├── streak.test.ts
└── streakData.ts          # loader Dexie + perfil + pausas

src/services/social/
├── progressIndex.ts       # motor puro del IP
├── progressIndex.test.ts
├── progressData.ts        # loader de sesiones/sets/hidratación
└── percentile.ts          # callable + caché + opt-in

src/services/training/
└── programDays.ts         # extracción compartida con energyData

src/components/home/
└── Racha.tsx              # reemplaza RachaGrupo.tsx (simulación)

functions/src/
└── progress.ts            # callable publishProgress

firestore.rules            # + progressIndex en entries (hasOnly)
```

## Phase 0 — Extracción compartida

- `programDays.ts`: `loadTrainedDates(from)` reutiliza las consultas de `trainingSessions`, `cfResults` y `activitySessions`; `isTrainedStatus(status)`.
- `energyData.ts` pasa a usar el helper (misma semántica, tests de energía intactos).
- No se toca el cálculo de Energía ni sus umbrales.

## Phase 1 — Motor de racha

- `streak.ts` recibe `StreakDay[]` (`plannedTraining`, `plannedRest`, `trained`, `paused`) y replay determinístico:
  - día entrenado o descanso planificado: `days + 1`, `validRun + 1`;
  - día fallado: consume ficha si hay; si no, `−5` (`−10` si el día anterior falló), piso 0;
  - día pausado: neutral, no consume ficha, **aunque haya entrenado**;
  - cada 7 `validRun`: `chips = min(5, chips + 1)`;
  - `maxHistorical = max(maxHistorical, days)`.
- `streakData.ts` arma los días desde el inicio del historial (o 400 días) hasta hoy:
  - fechas ≥ `cycle.startDate`: plan del ciclo;
  - fechas anteriores: entrenado suma, no entrenado neutral (no se inventan faltas);
  - pausas desde `userProfile.streakPauses` (array opcional, append-only).
- Sin ciclo activo → `{ kind: 'no-routine' }`.

## Phase 2 — UI de racha y pausa

- `Racha.tsx` reemplaza `RachaGrupo.tsx` y se importa en `Inicio.tsx` (misma posición: debajo de `WaterBottle`).
- Estados: `no-routine`, `active`, `paused`.
- Muestra: número real, anillo de rango 1-49 / 50-99 / 100-149 / 150+, estado de hoy, fichas (5 puntos), máximo histórico y pausa.
- Diálogo de pausa: fecha de inicio (mínimo mañana) y fecha de fin libres, sin cupo ni tope; rechaza superposiciones; cancelar termina la pausa.
- El botón "Ver grupo" se reemplaza por un enlace a `/social` solo si hay grupo; no hay nada grupal en la tarjeta.
- Consentimiento del percentil: aviso compacto una sola vez ("se envía solo un número"), guarda `percentileOptIn`.

## Phase 3 — Motor del IP

- `progressIndex.ts`:
  - ventana actual: 28 días; base: primeras 6 sesiones o 14 días desde la primera sesión;
  - **peso de cada ventana**: promedio de `bodyMeasurements` dentro de la ventana; si no hay, la medición anterior más cercana; si no hay ninguna, cálculo absoluto;
  - por ejercicio: **e1RM ÷ peso** para `WEIGHT_REPS`, **reps × peso** para `REPS`, **`actualDurationSec` × peso** para `DURATION`;
  - cambio % topado a ±50, mapeado 0 %=50, +50 %=100, −50 %=0;
  - constancia = sesiones `COMPLETED`/`PARTIAL` ÷ días planificados;
  - hidratación = promedio de `min(agua/meta,1)` con `calcHydrationGoalMl`; sin peso registrado → pilar nulo (no se usa el default de 2500 ml);
  - sin datos de un pilar → se excluye y se renormalizan los pesos (45/15/15/15/10).
- `progressData.ts` consulta la primera sesión, la ventana base, la ventana actual, los sets (`setRecords` por `sessionId`) y las mediciones de peso (`bodyMeasurements`).
- `ip` nulo si no hay calibración (menos de 6 sesiones o 14 días).

## Phase 4 — Ranking

- `types.ts`: `progressIndex?: number | null` en `SocialEntry`.
- `groups.ts`: `entryFromDoc` lee el campo con default `null`; `loadGymRanking` ordena por `progressIndex ?? -1`, luego `sessions`, luego nombre.
- `Social.tsx`: calcula el IP al abrir el grupo y lo incluye en `publishEntry`.
- `firestore.rules`: agregar `'progressIndex'` a la lista `hasOnly` de `socialGroups/{groupId}/entries/{uid}`. Nada más.
- La UI muestra "IP 76" o "Calibrando"; el volumen queda como dato secundario.

## Phase 5 — Percentil

- `functions/src/progress.ts`: `publishProgress` (onCall):
  - exige auth; valida `ip` numérico 0-100; redondea;
  - doc privado `users/{uid}/social/progress` con `{ip, bucket, week}`;
  - doc agregado `stats/progressIndex` con `buckets[20]` (bandas de 5 puntos) y `total`;
  - transacción: si cambia la banda, decrementa la anterior e incrementa la nueva; una publicación por semana;
  - devuelve `{ percentile }` = (usuarios por debajo + mitad de la banda propia) / total.
- `percentile.ts`: `httpsCallable('publishProgress')`, caché en `localStorage` (`althea:percentile`), fallback a caché si falla la red.
- Reglas: `stats/{doc}` sigue denegado por el catch-all; el cliente solo recibe el número por la callable.
- La pausa no altera el IP ni el percentil.

## Phase 6 — Verificación

- `npx tsc --noEmit`
- `npm run lint`
- `npm test` (suite completa; mínimo los tests nuevos + energía + social)
- `npm run build`
- `npm run check:release`
- Prueba manual: racha con descanso, falta, ficha, pausa; ranking con 2 entradas (una sin IP); percentil con emulador o modo offline.

## Data Model

| Dato                          | Ubicación                            | Cambio                                                |
| ----------------------------- | ------------------------------------ | ----------------------------------------------------- |
| `SocialEntry.progressIndex`   | Firestore `socialGroups/.../entries` | Campo opcional nuevo; entradas viejas = `null`.       |
| `UserProfile.streakPauses`    | Dexie `userProfile` + sync existente | Array opcional append-only `{start,end,createdAt}`.   |
| `UserProfile.percentileOptIn` | Dexie `userProfile`                  | Booleano opcional.                                    |
| `bodyMeasurements`            | Dexie existente                      | Solo lectura; normaliza el IP. Sin cambios.           |
| `stats/progressIndex`         | Firestore                            | Documento nuevo, sin datos personales.                |
| `users/{uid}/social/progress` | Firestore                            | Documento nuevo privado, solo lo escribe la Function. |

Sin cambios de versión Dexie, sin borrados, sin reescritura de documentos existentes.

## Data Safety / Rollback

- No se elimina ni se reescribe ningún documento, rutina, sesión o perfil.
- Los campos nuevos son opcionales; si se revierte la UI, quedan ignorados y no rompen nada.
- El agregado `stats/progressIndex` es prescindible: si se borra, se reconstruye con las publicaciones siguientes.
- Rollback: ocultar la tarjeta y volver a ordenar por volumen es un cambio de una línea en `groups.ts`; no requiere migración.

## Risks

- **Cloud Functions no desplegadas**: el percentil muestra "se calcula al conectar"; el resto funciona.
- **Ciclos antiguos**: antes de `cycle.startDate` no hay plan histórico; se usa entrenado/neutral para no inventar faltas.
- **Perfil sincronizado**: `streakPauses` viaja en el perfil; una escritura vieja de otro dispositivo podría perder una pausa (bajo riesgo, append-only).
- **Peso faltante o irregular**: sin mediciones se usa el absoluto; con una sola medición se usa esa para ambas ventanas y la normalización queda neutra.
- **Precisión de macros**: fuera de alcance por decisión D3.
