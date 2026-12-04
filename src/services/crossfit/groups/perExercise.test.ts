import { describe, expect, it } from 'vitest';
import { perExerciseCountsForMuscle, plannedPerExercise } from './perExercise';
import type { CfGroupProgramDay } from './programmingTypes';
import type { CfGroupPerExercise } from './resultTypes';

const day: CfGroupProgramDay = {
  dayIndex: 0,
  date: '2026-12-07',
  kind: 'session',
  session: {
    title: 'WOD',
    objective: '',
    estimatedDurationMin: 60,
    equipment: [],
    instructions: [],
    blocks: [],
    exercises: [{ id: 'e1', name: 'Sentadilla', order: 0, targetSets: 3, targetReps: 5 }],
  },
};

describe('perExercise', () => {
  it('crea plan real sin inventar actuals no prescritos', () => {
    const planned = plannedPerExercise(day, null);
    expect(planned).toHaveLength(1);
    expect(planned[0]?.name).toBe('Sentadilla');
    expect(planned[0]?.plannedSets).toBe(3);
    expect(planned[0]?.actualSets).toBe(3);
    expect(planned[0]?.ok).toBe(false);
  });

  it('no contar no hecho ni skipped para mapa muscular', () => {
    const base: CfGroupPerExercise = {
      blockId: 'session',
      name: 'X',
      ok: true,
      status: 'completed',
    };
    expect(perExerciseCountsForMuscle(base)).toBe(true);
    expect(perExerciseCountsForMuscle({ ...base, ok: false })).toBe(false);
    expect(perExerciseCountsForMuscle({ ...base, status: 'skipped' })).toBe(false);
  });
});
