import { getLastExecutionByExercise } from '@/services/history';
import { db } from '@/services/storage/db';
import { getActiveRoutineId, getAllRoutines } from '@/services/storage/routineStore';
import { measurementModeFor } from '@/services/training/measurementCatalog';
import type { Exercise } from '@/types';
import type { CycleConfig } from '@/utils/cycle';
import { todayKey, weekdayOfKey } from '@/utils/dates';

export type DayEx = {
  id: string;
  name: string;
  sets: number;
  /** Opcional: las series DURATION no tienen repeticiones (no se inventan). */
  reps?: number;
  /** null = sin peso informado en el plan. Nunca se rellena con 0. */
  weight: number | null;
  /** P1: modalidad canónica del ejercicio. Ausente en rutinas históricas. */
  measurementMode?: 'WEIGHT_REPS' | 'REPS' | 'DURATION';
  /** P1 DURATION: duración objetivo por serie (segundos). */
  targetDurationSec?: number;
  /** Plan por serie (reps/weight/segundos propios de cada serie), si la rutina lo define. */
  series?: { reps: number; weight: number | null; targetDurationSec?: number }[];
  muscle?: string;
  gifUrl?: string;
  imageDataUrl?: string;
  exId: string;
  restSec?: number;
  restBetweenExercisesSec?: number;
  transitionRestSec?: number;
  seriesType?: string;
  tempo?: string;
  rir?: number;
  rpe?: number;
  notes?: string;
  routineExerciseId?: string;
  /** Superserie (aditivo): bloque y orden dentro del bloque. */
  supersetId?: string | null;
  supersetOrder?: number | null;
};

export async function getDayExercises(dayN: number | null, _cycle: CycleConfig): Promise<DayEx[]> {
  if (!dayN) {
    return [];
  }
  // intenta desde routineStore (Dexie)
  try {
    const rawList = await getAllRoutines();
    const activeId = await getActiveRoutineId();
    const active = rawList.find(r => r.id === activeId) || rawList[0];
    const candidates = [active, ...rawList.filter(r => r?.id !== active?.id)].filter(
      Boolean
    ) as typeof rawList;
    const hasRoutineDays = candidates.some(
      r =>
        !!r && Object.values(r.dayExercises || {}).some(arr => Array.isArray(arr) && arr.length > 0)
    );
    for (const r of candidates) {
      const arr = r?.dayExercises?.[dayN];
      if (Array.isArray(arr) && arr.length > 0) {
        const exs = await db.exercises.bulkGet(arr.map(x => x.exId)).catch(() => []);
        const results: DayEx[] = [];
        for (let i = 0; i < arr.length; i++) {
          const it = arr[i];
          let ex = exs[i] as Exercise | undefined;
          // Customs viven en db.customExercises (no en db.exercises).
          if (!ex && it.exId?.startsWith('custom/')) {
            ex =
              ((await db.customExercises.get(it.exId).catch(() => null)) as Exercise | null) ??
              undefined;
          }
          let weight = it.weight ?? null;
          // Sugerencia desde el historial SOLO para el valor de nivel ejercicio y
          // únicamente cuando el plan no informó peso. Nunca escribe 0.
          // Sólo aplica a la modalidad WEIGHT_REPS: en REPS/DURATION el peso
          // no forma parte de la medición y no se arrastra desde el historial.
          // P1: modalidad explícita del item; si no la trae (rutina histórica),
          // se resuelve la canónica del ejercicio vía catálogo central sin
          // reescribir nada; irresoluble → legado WEIGHT_REPS.
          const mode: 'WEIGHT_REPS' | 'REPS' | 'DURATION' =
            it.measurementMode ??
            // Sólo los customs pueden declarar modalidad propia; nunca los
            // `ex-*`/remotos con datos históricos stale en Dexie.
            (it.exId?.startsWith('custom/')
              ? ((ex as { measurementModes?: ('WEIGHT_REPS' | 'REPS' | 'DURATION')[] } | undefined)
                  ?.measurementModes?.[0] ?? undefined)
              : undefined) ??
            measurementModeFor({
              id: it.exId,
              name: ex?.name || it.name || '',
              equipment: (ex as { equipment?: string } | undefined)?.equipment,
              category: (ex as { category?: string } | undefined)?.category,
            }) ??
            'WEIGHT_REPS';
          if (
            mode === 'WEIGHT_REPS' &&
            (!weight || weight === 0) &&
            it.exId &&
            !it.series?.length
          ) {
            const last = await getLastExecutionByExercise(it.exId).catch(() => null);
            if (last && last.sets.length > 0) {
              weight = Math.max(...last.sets.map(s => s.weight || 0)) || null;
            }
          }
          results.push({
            id: it.exId,
            exId: it.exId,
            name: ex?.name || it.name || it.exId,
            sets: it.series?.length || it.sets,
            reps: it.reps,
            weight,
            measurementMode: mode,
            targetDurationSec: it.targetDurationSec,
            series: it.series?.length ? it.series : undefined,
            muscle: ex?.groupMain || it.muscle,
            gifUrl: it.gifUrl,
            imageDataUrl: undefined,
            restSec: it.restSec,
            restBetweenExercisesSec: it.restBetweenExercisesSec,
            transitionRestSec: it.transitionRestSec,
            seriesType: it.seriesType,
            tempo: it.tempo,
            rir: it.rir,
            rpe: it.rpe,
            notes: it.notes,
            routineExerciseId: it.routineExerciseId ?? it.id,
            supersetId: it.supersetId ?? null,
            supersetOrder: it.supersetOrder ?? null,
          });
        }
        return results;
      }
    }
    if (hasRoutineDays) {
      return [];
    }
  } catch {}
  // fallback a routineDays (legacy)
  try {
    const days = await db.routineDays.toArray();
    const day = days.find(d => d.weekday === weekdayOfKey(todayKey()));
    if (day) {
      const items = await db.routineExercises.where('routineDayId').equals(day.id).toArray();
      if (items.length) {
        const exs = await db.exercises.bulkGet(items.map(i => i.exerciseId));
        return items.map((it, i) => ({
          id: it.exerciseId,
          exId: it.exerciseId,
          name: (exs[i] as Exercise | undefined)?.name ?? it.exerciseId,
          sets: it.targetSets,
          reps: it.targetReps,
          weight: it.targetWeight ?? null,
          muscle: (exs[i] as Exercise | undefined)?.groupMain,
          restSec: it.restSec,
        }));
      }
    }
  } catch {}
  return [];
}
