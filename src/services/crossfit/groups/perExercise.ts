import type { CfGroupProgramBlock, CfGroupProgramDay } from './programmingTypes';
import type { CfGroupPerExercise } from './resultTypes';

const MAX_EXERCISES = 200;

export function plannedPerExercise(
  day: CfGroupProgramDay | undefined,
  block: CfGroupProgramBlock | null
): CfGroupPerExercise[] {
  const blockId = block?.id ?? 'session';
  const wodMovements = block?.wodSnapshot?.wod.movements ?? [];
  const sessionExercises = day?.session?.exercises ?? [];
  const out: CfGroupPerExercise[] = [];

  for (const mv of wodMovements) {
    out.push({
      blockId,
      ...(mv.exerciseId ? { exerciseId: mv.exerciseId, cfMovementId: mv.exerciseId } : {}),
      name: mv.name,
      ok: false,
      status: 'partial',
      ...(mv.reps !== undefined ? { plannedReps: mv.reps, actualReps: mv.reps } : {}),
      ...(mv.rounds !== undefined ? { plannedRounds: mv.rounds, actualRounds: mv.rounds } : {}),
      ...(mv.loadKg !== undefined ? { loadKg: mv.loadKg } : {}),
      ...(mv.loadText ? { loadText: mv.loadText } : {}),
      ...(mv.distanceM !== undefined ? { distanceM: mv.distanceM } : {}),
    });
  }

  for (const ex of sessionExercises) {
    out.push({
      blockId,
      ...(ex.exerciseId ? { exerciseId: ex.exerciseId } : {}),
      ...(ex.cfMovementId ? { cfMovementId: ex.cfMovementId } : {}),
      name: ex.name,
      ok: false,
      status: 'partial',
      ...(ex.targetReps !== undefined
        ? { plannedReps: ex.targetReps, actualReps: ex.targetReps }
        : {}),
      ...(ex.targetRounds !== undefined
        ? { plannedRounds: ex.targetRounds, actualRounds: ex.targetRounds }
        : {}),
      ...(ex.targetSets !== undefined
        ? { plannedSets: ex.targetSets, actualSets: ex.targetSets }
        : {}),
      ...(ex.targetLoadKg !== undefined ? { loadKg: ex.targetLoadKg } : {}),
      ...(ex.targetLoadText ? { loadText: ex.targetLoadText } : {}),
      ...(ex.targetDistanceM !== undefined ? { distanceM: ex.targetDistanceM } : {}),
      ...(ex.notes ? { scalingNotes: ex.notes } : {}),
    });
  }

  return out.slice(0, MAX_EXERCISES);
}

export function perExerciseKey(
  ex: Pick<CfGroupPerExercise, 'blockId' | 'name' | 'exerciseId' | 'cfMovementId'>
): string {
  return `${ex.blockId}__${ex.exerciseId ?? ex.cfMovementId ?? ex.name}`;
}

/** `ok` no equivale a dato cuantitativo; `skipped` no alimenta mapa muscular. */
export function perExerciseCountsForMuscle(ex: CfGroupPerExercise): boolean {
  return ex.ok && ex.status !== 'skipped';
}
