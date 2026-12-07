import { db } from '@/services/storage/db';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./groqConfig', () => ({
  getProxyUrl: () => '',
  getGroqHeaders: () => ({ 'Content-Type': 'application/json' }),
}));

// Fallback local sin IA externa; catálogo inyectado por test (con modalidad canónica).
let catalogModes: string[] = ['WEIGHT_REPS'];
vi.mock('@/services/exerciseGym', () => ({
  fetchByMuscle: async (muscle: string) => ({
    muscle,
    count: 1,
    exercises: [
      {
        id: `mock-${muscle}`,
        name: 'Ejercicio mock',
        muscle,
        bodyPart: 'chest',
        equipment: 'barbell',
        category: 'strength',
        movementPattern: 'push',
        secondaryMuscles: [],
        instructions: [],
        file: '',
        gifUrl: '',
        measurementModes: catalogModes,
        defaultMeasurementMode: catalogModes[0],
        // DURATION con duración inválida (0): el fallback debe rechazarse.
        targetDurationSec: catalogModes[0] === 'DURATION' ? 0 : undefined,
      },
    ],
  }),
}));

import {
  assertRoutineModesValid,
  generateRoutineWithAI,
  type GeneratedRoutine,
} from './routineBuilderIA';

const wants = { goal: 'hipertrofia', daysPerWeek: 3, focus: 'general', injuryNote: '' } as never;

function makeExercise(over: Record<string, unknown> = {}) {
  return {
    id: 'e1',
    exId: 'mock-pectorals',
    name: 'Ejercicio mock',
    sets: 3,
    reps: 10,
    weight: 0,
    measurementMode: 'WEIGHT_REPS',
    measurementModes: ['WEIGHT_REPS'],
    defaultMeasurementMode: 'WEIGHT_REPS',
    ...over,
  };
}

function makeRoutine(exercises: unknown[]): GeneratedRoutine {
  return {
    name: 'Rutina test',
    cycle: {
      startDate: '2026-03-10',
      trainingDays: [{ n: 1, name: 'Día 1' }],
      weekMap: [1, null, null, null, null, null, null],
      methodId: 'hypertrophy',
      methodJustification: '',
    },
    dayExercises: { 1: exercises as never },
    explanation: {
      goal: '',
      method: '',
      distribution: '',
      intensity: '',
      progression: '',
      keyFeatures: [],
    },
  };
}

describe('Etapa 4 - validación final de modalidades', () => {
  beforeEach(async () => {
    catalogModes = ['WEIGHT_REPS'];
    await db.delete();
    await db.open();
  });

  it('validación final con una rutina válida', () => {
    expect(() => assertRoutineModesValid(makeRoutine([makeExercise()]))).not.toThrow();
  });

  it('rechaza una rutina incompatible', () => {
    // Serie incompatible con la modalidad canónica WEIGHT_REPS: incluye duración.
    const bad = makeExercise({ targetDurationSec: 30 });
    expect(() => assertRoutineModesValid(makeRoutine([bad]))).toThrow();
    // Ejercicio sin modalidad válida.
    const noMode = makeExercise({ measurementModes: [] });
    expect(() => assertRoutineModesValid(makeRoutine([noMode]))).toThrow();
  });

  it('fallback válido pasa la misma validación final', async () => {
    catalogModes = ['WEIGHT_REPS'];
    const res = await generateRoutineWithAI(wants);
    expect(Object.values(res.dayExercises).flat().length).toBeGreaterThan(0);
    expect(() => assertRoutineModesValid(res)).not.toThrow();
  });

  it('rechaza fallback incompatible', async () => {
    // Catálogo DURATION con duración objetivo inválida (0) → no se genera.
    catalogModes = ['DURATION'];
    await expect(generateRoutineWithAI(wants)).rejects.toThrow();
  });
});
