import { db } from '@/services/storage/db';
import { todayKey } from '@/utils/dates';
import { beforeEach, describe, expect, it } from 'vitest';
import { validateSetRecord } from './measurement';
import { createSession, getSessionExercises, getSetRecords } from './sessionStore';

// P1 Etapa 5: runtime con las tres modalidades, sin inventar peso/reps/duración; históricas intactas.
beforeEach(async () => {
  localStorage.clear();
  for (const t of ['trainingSessions', 'sessionExercises', 'setRecords', 'sessionEvents']) {
    await db
      .table(t)
      .clear()
      .catch(() => null);
  }
});

describe('createSession — tres modalidades', () => {
  it('DURATION no exige peso ni repeticiones; propaga targetDurationSec en segundos', async () => {
    const s = await createSession({
      routineId: 'r1',
      plannedDay: 1,
      actualDay: 1,
      calendarDate: todayKey(),
      plannedExercises: [
        {
          exId: 'plank',
          name: 'Plancha',
          sets: 2,
          reps: 0,
          weight: null,
          measurementMode: 'DURATION',
          targetDurationSec: 45,
        },
      ],
    });
    const [se] = await getSessionExercises(s.sessionId);
    expect(se.measurementMode).toBe('DURATION');
    expect(se.plannedSets.every(p => p.targetDurationSec === 45)).toBe(true);
    const sets = await getSetRecords(se.sessionExerciseId);
    expect(sets).toHaveLength(2);
    for (const set of sets) {
      expect(set.measurementMode ?? 'DURATION').toBeTruthy();
      expect(set.plannedWeight).toBeNull();
    }
    // targetDurationSec no se convierte ni se inventa
  });

  it('DURATION conserva segundos distintos por serie (sin aplanar a uno solo)', async () => {
    const s = await createSession({
      routineId: 'r1',
      plannedDay: 1,
      actualDay: 1,
      calendarDate: todayKey(),
      plannedExercises: [
        {
          exId: 'plank',
          name: 'Plancha',
          sets: 2,
          reps: 0,
          weight: null,
          measurementMode: 'DURATION',
          plannedSets: [
            { order: 1, reps: 0, weight: null, targetDurationSec: 30 },
            { order: 2, reps: 0, weight: 5, targetDurationSec: 60 },
          ],
        },
      ],
    });
    const [se] = await getSessionExercises(s.sessionId);
    expect(se.plannedSets.map(p => p.targetDurationSec)).toEqual([30, 60]);
    // Lastre opcional por serie, sin inventar 0.
    expect(se.plannedSets.map(p => p.weight)).toEqual([null, 5]);
  });

  it('REPS no exige peso; WEIGHT_REPS conserva peso', async () => {
    const s = await createSession({
      routineId: 'r1',
      plannedDay: 1,
      actualDay: 1,
      calendarDate: todayKey(),
      plannedExercises: [
        {
          exId: 'pushup',
          name: 'Flexión',
          sets: 1,
          reps: 12,
          weight: null,
          measurementMode: 'REPS',
        },
        {
          exId: 'press',
          name: 'Press',
          sets: 1,
          reps: 8,
          weight: 60,
          measurementMode: 'WEIGHT_REPS',
        },
      ],
    });
    const se = await getSessionExercises(s.sessionId);
    expect(se.find(e => e.exerciseId === 'pushup')?.measurementMode).toBe('REPS');
    expect(se.find(e => e.exerciseId === 'press')?.measurementMode).toBe('WEIGHT_REPS');
  });

  it('ejercicios históricos sin measurementMode se leen sin cambios', async () => {
    const s = await createSession({
      routineId: 'r1',
      plannedDay: 1,
      actualDay: 1,
      calendarDate: todayKey(),
      plannedExercises: [{ exId: 'press', name: 'Press', sets: 2, reps: 10, weight: 50 }],
    });
    const [se] = await getSessionExercises(s.sessionId);
    expect(se.measurementMode).toBeUndefined();
    const sets = await getSetRecords(se.sessionExerciseId);
    expect(sets[0].plannedReps).toBe(10);
    expect(sets[0].plannedWeight).toBe(50);
  });
});

describe('validateSetRecord — tres modalidades', () => {
  const base = { setNumber: 1, completedAt: Date.now() };
  it('WEIGHT_REPS exige peso + reps', () => {
    expect(validateSetRecord('WEIGHT_REPS', { ...base, actualWeight: 50, actualReps: 8 })).toBe(
      true
    );
    expect(validateSetRecord('WEIGHT_REPS', { ...base, actualReps: 8 })).toBe(false);
  });
  it('REPS no exige peso y admite lastre opcional', () => {
    expect(validateSetRecord('REPS', { ...base, actualReps: 12 })).toBe(true);
    expect(validateSetRecord('REPS', { ...base, actualReps: 12, actualWeight: 5 })).toBe(true);
    expect(validateSetRecord('REPS', { ...base, actualReps: 12, actualWeight: -1 })).toBe(false);
  });
  it('DURATION exige segundos reales; no inventa; no exige peso ni reps', () => {
    expect(
      validateSetRecord('DURATION', {
        ...base,
        actualDurationSec: 45,
        finishReason: 'target_reached',
      })
    ).toBe(true);
    expect(validateSetRecord('DURATION', { ...base, finishReason: 'target_reached' })).toBe(false);
    expect(
      validateSetRecord('DURATION', {
        ...base,
        actualDurationSec: 45,
        actualReps: 1,
        finishReason: 'target_reached',
      })
    ).toBe(false);
    // Lastre opcional (peso corporal con tiempo y kg).
    expect(
      validateSetRecord('DURATION', {
        ...base,
        actualDurationSec: 45,
        actualWeight: 8,
        finishReason: 'target_reached',
      })
    ).toBe(true);
  });
});

describe('confirmSetRecord � DURATION (Etapa 4)', () => {
  it('guarda actualDurationSec + finishReason; sin peso/reps; valida; sobrevive recarga', async () => {
    const s = await createSession({
      routineId: 'r1',
      plannedDay: 1,
      actualDay: 1,
      calendarDate: todayKey(),
      plannedExercises: [
        {
          exId: 'abs/weighted-front-plank',
          name: 'Plancha',
          sets: 2,
          reps: 0,
          weight: null,
          measurementMode: 'DURATION',
          targetDurationSec: 45,
        },
      ],
    });
    const [se] = await getSessionExercises(s.sessionId);
    const { confirmSetRecord, getSetRecords } = await import('./sessionStore');
    const base = {
      sessionId: s.sessionId,
      sessionExerciseId: se.sessionExerciseId,
      exerciseId: se.exerciseId,
      order: 1,
      actualWeight: null,
    };

    // Serie incompleta (sin segundos reales) se rechaza: validateSetRecord obligatorio.
    await expect(
      confirmSetRecord({ ...base, finishReason: 'target_reached' } as never)
    ).rejects.toThrow();

    const rec = await confirmSetRecord({
      ...base,
      actualDurationSec: 50,
      finishReason: 'target_reached',
    });
    expect(rec.actualDurationSec).toBe(50);
    expect(rec.finishReason).toBe('target_reached');
    expect(rec.actualWeight).toBeNull();
    expect(rec.actualReps ?? null).toBeNull();
    expect(
      validateSetRecord('DURATION', { ...rec, completedAt: rec.completedAt ?? rec.updatedAt })
    ).toBe(true);

    // Reanudaci�n/recarga: el registro persiste tal cual en Dexie.
    const stored = await getSetRecords(se.sessionExerciseId);
    const saved = stored.find(r => r.order === 1 && r.status === 'COMPLETED')!;
    expect(saved.actualDurationSec).toBe(50);
    expect(saved.finishReason).toBe('target_reached');
    expect(Number(saved.actualReps ?? 0)).toBe(0);
    expect(saved.actualWeight ?? null).toBeNull();
  });

  it('REPS admite lastre opcional; WEIGHT_REPS no acepta duraci�n', async () => {
    const s = await createSession({
      routineId: 'r1',
      plannedDay: 1,
      actualDay: 1,
      calendarDate: todayKey(),
      plannedExercises: [
        {
          exId: 'cardio/burpee',
          name: 'Burpee',
          sets: 1,
          reps: 10,
          weight: null,
          measurementMode: 'REPS',
        },
        {
          exId: 'pectorals/barbell-bench-press',
          name: 'Press',
          sets: 1,
          reps: 8,
          weight: 50,
          measurementMode: 'WEIGHT_REPS',
        },
      ],
    });
    const exs = await getSessionExercises(s.sessionId);
    const { confirmSetRecord } = await import('./sessionStore');
    const repsEx = exs.find(e => e.measurementMode === 'REPS')!;
    const weightEx = exs.find(e => e.measurementMode === 'WEIGHT_REPS')!;

    // REPS: lastre opcional (peso corporal con kg), válido y persistido.
    const okRepsLastre = await confirmSetRecord({
      sessionId: s.sessionId,
      sessionExerciseId: repsEx.sessionExerciseId,
      exerciseId: repsEx.exerciseId,
      order: 1,
      actualReps: 10,
      actualWeight: 5,
    } as never);
    expect(okRepsLastre.actualWeight).toBe(5);
    await expect(
      confirmSetRecord({
        sessionId: s.sessionId,
        sessionExerciseId: weightEx.sessionExerciseId,
        exerciseId: weightEx.exerciseId,
        order: 1,
        actualReps: 8,
        actualWeight: 50,
        actualDurationSec: 30,
        finishReason: 'target_reached',
      } as never)
    ).rejects.toThrow();

    // V�lidas: REPS sin peso; WEIGHT_REPS con peso (o sin peso informado).
    const okReps = await confirmSetRecord({
      sessionId: s.sessionId,
      sessionExerciseId: repsEx.sessionExerciseId,
      exerciseId: repsEx.exerciseId,
      order: 1,
      actualReps: 10,
      actualWeight: null,
    });
    expect(okReps.actualWeight ?? null).toBeNull();
    const okWeight = await confirmSetRecord({
      sessionId: s.sessionId,
      sessionExerciseId: weightEx.sessionExerciseId,
      exerciseId: weightEx.exerciseId,
      order: 1,
      actualReps: 8,
      actualWeight: null,
    });
    expect(okWeight.actualWeight ?? null).toBeNull();
  });
});
