import type { MeasurementMode } from '@/types';
import { describe, expect, it } from 'vitest';
import { estimateRoutineMinutes, type GeneratedRoutine } from './routineBuilderIA';

const cycle: GeneratedRoutine['cycle'] = {
  startDate: '2026-12-06',
  trainingDays: [{ n: 1, name: 'Día 1' }],
  weekMap: [null, 1, null, null, null, null, null],
  methodId: 'hypertrophy',
  methodJustification: 'test',
};

const explanation: GeneratedRoutine['explanation'] = {
  goal: '',
  method: '',
  distribution: '',
  intensity: '',
  progression: '',
  keyFeatures: [],
};

function routineWith(ex: GeneratedRoutine['dayExercises'][number][number]): GeneratedRoutine {
  return { name: 't', cycle, dayExercises: { 1: [ex] }, explanation };
}

const base = { id: 'e1', exId: 'x/ex', sets: 2, restSec: 60, transitionRestSec: 15 };

// Las tres modalidades son representables sin campos universales inventados.
const WEIGHT_REPS: MeasurementMode = 'WEIGHT_REPS';
const REPS: MeasurementMode = 'REPS';
const DURATION: MeasurementMode = 'DURATION';

describe('GeneratedRoutine — tres modalidades', () => {
  it('WEIGHT_REPS representa peso y repeticiones', () => {
    const r = routineWith({ ...base, measurementMode: WEIGHT_REPS, reps: 8, weight: 60 });
    expect(estimateRoutineMinutes(r)[0]).toBe(Math.round(8 + (2 * (8 * 3 + 60) + 15) / 60));
  });

  it('REPS representa repeticiones sin peso', () => {
    const r = routineWith({ ...base, measurementMode: REPS, reps: 12 });
    expect(estimateRoutineMinutes(r)[0]).toBe(Math.round(8 + (2 * (12 * 3 + 60) + 15) / 60));
  });

  it('DURATION representa segundos sin exigir peso ni repeticiones', () => {
    const r = routineWith({ ...base, measurementMode: DURATION, targetDurationSec: 45 });
    // compila sin reps/weight y cuenta la duración real de la serie
    expect(estimateRoutineMinutes(r)[0]).toBe(Math.round(8 + (2 * (45 + 60) + 15) / 60));
  });

  it('DURATION acepta duración vía normalizedSet', () => {
    const r = routineWith({
      ...base,
      measurementMode: DURATION,
      normalizedSet: { measurementMode: DURATION, targetDurationSec: 30 },
    });
    expect(estimateRoutineMinutes(r)[0]).toBe(Math.round(8 + (2 * (30 + 60) + 15) / 60));
  });

  it('DURATION sin duración válida no inventa tiempo de trabajo', () => {
    const conRest = estimateRoutineMinutes(
      routineWith({ ...base, measurementMode: DURATION, targetDurationSec: 60 })
    )[0];
    const sinDato = estimateRoutineMinutes(routineWith({ ...base, measurementMode: DURATION }))[0];
    expect(sinDato).toBe(Math.round(8 + (2 * 60 + 15) / 60));
    expect(sinDato).toBeLessThan(conRest);
    // duración inválida (negativa / NaN) tampoco se cuenta
    expect(
      estimateRoutineMinutes(
        routineWith({ ...base, measurementMode: DURATION, targetDurationSec: -5 })
      )[0]
    ).toBe(sinDato);
  });

  it('DURATION no convierte minutos a segundos', () => {
    const r = routineWith({ ...base, measurementMode: DURATION, durationMin: 5 });
    expect(estimateRoutineMinutes(r)[0]).toBe(Math.round(8 + (2 * 60 + 15) / 60));
  });

  it('rutinas históricas sin measurementMode mantienen el comportamiento anterior', () => {
    const r = routineWith({ ...base, reps: 10, weight: 50 });
    expect(estimateRoutineMinutes(r)[0]).toBe(Math.round(8 + (2 * (10 * 3 + 60) + 15) / 60));
  });
});
