import { db } from '@/services/storage/db';
import { dayKeyOffset, todayKey } from '@/utils/dates';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadDaysActive, loadProgressIndex } from './progressData';

function cycleFrom(startDate: string) {
  return {
    startDate,
    trainingDays: [{ n: 1, name: 'Full body' }],
    weekMap: [null, null, null, null, null, null, null],
  };
}

async function seedSession(id: string, date: string) {
  await db.trainingSessions.put({
    id,
    sessionId: id,
    calendarDate: date,
    sessionStatus: 'COMPLETED',
  } as never);
}

async function seedSet(sessionId: string, exerciseId: string, reps: number, weight: number) {
  await db.setRecords.put({
    setRecordId: `${sessionId}-${exerciseId}`,
    sessionId,
    sessionExerciseId: `${sessionId}-ex`,
    exerciseId,
    order: 1,
    setType: 'NORMAL',
    plannedReps: reps,
    plannedWeight: weight,
    actualReps: reps,
    actualWeight: weight,
    measurementMode: 'WEIGHT_REPS',
    status: 'COMPLETED',
  } as never);
}

describe('loadProgressIndex', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('sin perfil devuelve un IP vacío', async () => {
    const result = await loadProgressIndex();
    expect(result.ip).toBeNull();
    expect(result.calibrated).toBe(false);
    expect(result.sessionsBase).toBe(0);
  });

  it('arma base, ventana actual, peso y agua sin escribir nada', async () => {
    const today = todayKey();
    await db.userProfile.put({
      id: 'me',
      displayName: 'Nico',
      weightKg: 80,
      cycle: cycleFrom(dayKeyOffset(today, -60)),
    } as never);
    for (let offset = -60; offset <= -55; offset += 1) {
      const id = `base-${offset}`;
      await seedSession(id, dayKeyOffset(today, offset));
      await seedSet(id, 'bench', 10, 100);
    }
    await seedSession('now', dayKeyOffset(today, -5));
    await seedSet('now', 'bench', 10, 100);
    await db.bodyMeasurements.put({
      id: 'm1',
      localDate: dayKeyOffset(today, -60),
      weightKg: 80,
      createdAt: new Date().toISOString(),
    } as never);
    await db.bodyMeasurements.put({
      id: 'm2',
      localDate: dayKeyOffset(today, -5),
      weightKg: 80,
      createdAt: new Date().toISOString(),
    } as never);
    await db.hydrationLogs.put({
      id: 'h1',
      localDate: dayKeyOffset(today, -2),
      amountMl: 1500,
      createdAt: new Date().toISOString(),
    } as never);

    const before = await db.userProfile.get('me');
    const result = await loadProgressIndex();

    expect(result.calibrated).toBe(true);
    expect(result.sessionsBase).toBe(1);
    expect(result.sessionsCurrent).toBe(1);
    expect(result.weightMode).toBe('relative');
    expect(result.pillars.strength).toBe(50);
    expect(result.hydrationDays).toBe(27);
    expect(result.ip).not.toBeNull();
    expect(await db.userProfile.get('me')).toEqual(before);
  });

  it('sin peso usa valores absolutos y no puntúa hidratación', async () => {
    const today = todayKey();
    await db.userProfile.put({ id: 'me', cycle: cycleFrom(dayKeyOffset(today, -60)) } as never);
    for (let offset = -60; offset <= -55; offset += 1) {
      const id = `base-${offset}`;
      await seedSession(id, dayKeyOffset(today, offset));
      await seedSet(id, 'bench', 10, 100);
    }
    await seedSession('now', dayKeyOffset(today, -5));
    await seedSet('now', 'bench', 10, 100);

    const result = await loadProgressIndex();
    expect(result.weightMode).toBe('absolute');
    expect(result.weightBaseKg).toBeNull();
    expect(result.hydrationDays).toBe(0);
    expect(result.pillars.hydration).toBeNull();
    expect(result.ip).toBe(50);
  });
});

describe('loadDaysActive', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('sin sesiones entrenadas devuelve nulo', async () => {
    expect(await loadDaysActive()).toBeNull();
    await seedSession('planned', todayKey());
    await db.trainingSessions.update('planned', { sessionStatus: 'PLANNED' } as never);
    expect(await loadDaysActive()).toBeNull();
  });

  it('cuenta desde la primera sesión entrenada hasta hoy inclusive', async () => {
    const today = todayKey();
    await seedSession('old', dayKeyOffset(today, -9));
    await seedSession('mid', dayKeyOffset(today, -3));
    await seedSession('now', today);

    expect(await loadDaysActive()).toBe(10);
  });

  it('ignora sesiones futuras', async () => {
    const today = todayKey();
    await seedSession('now', today);
    await seedSession('future', dayKeyOffset(today, 5));

    expect(await loadDaysActive()).toBe(1);
  });
});
