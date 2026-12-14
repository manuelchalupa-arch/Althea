import { db } from '@/services/storage/db';
import { dayKeyOffset, todayKey } from '@/utils/dates';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadStreak, normalizePauses } from './streakData';

function cycleFrom(startDate: string) {
  return {
    startDate,
    trainingDays: [{ n: 1, name: 'Full body' }],
    weekMap: [1, 1, 1, 1, 1, 1, 1],
  };
}

async function seedSession(date: string) {
  await db.trainingSessions.put({
    id: `s-${date}`,
    sessionId: `s-${date}`,
    calendarDate: date,
    sessionStatus: 'COMPLETED',
  } as never);
}

describe('loadStreak', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('sin perfil o sin rutina activa no hay racha', async () => {
    expect(await loadStreak()).toEqual({ kind: 'no-routine' });

    await db.userProfile.put({ id: 'me' } as never);
    expect(await loadStreak()).toEqual({ kind: 'no-routine' });

    await db.userProfile.update('me', {
      cycle: {
        startDate: todayKey(),
        trainingDays: [],
        weekMap: [null, null, null, null, null, null, null],
      },
    } as never);
    expect(await loadStreak()).toEqual({ kind: 'no-routine' });
  });

  it('los días anteriores al ciclo solo suman si hubo entrenamiento', async () => {
    const today = todayKey();
    await db.userProfile.put({ id: 'me', cycle: cycleFrom(today) } as never);
    await seedSession(dayKeyOffset(today, -1));

    const view = await loadStreak();
    expect(view.kind).toBe('active');
    if (view.kind !== 'active') return;
    expect(view.state.days).toBe(1);
    expect(view.state.todayStatus).toBe('pending');
  });

  it('la pausa congela los días y no consume fichas', async () => {
    const today = todayKey();
    await db.userProfile.put({
      id: 'me',
      cycle: cycleFrom(dayKeyOffset(today, -6)),
      streakPauses: [
        { start: dayKeyOffset(today, -2), end: dayKeyOffset(today, 2), createdAt: 'x' },
      ],
    } as never);
    for (const offset of [-6, -5, -4, -3]) {
      await seedSession(dayKeyOffset(today, offset));
    }

    const view = await loadStreak();
    expect(view.kind).toBe('active');
    if (view.kind !== 'active') return;
    expect(view.state.days).toBe(4);
    expect(view.state.todayStatus).toBe('paused');
    expect(view.pausedUntil).toBe(dayKeyOffset(today, 2));
  });

  it('normalizePauses descarta datos malformados y ordena', () => {
    const pauses = normalizePauses([
      { start: '2026-02-01', end: '2026-02-03' },
      { start: '2026-01-01', end: '2026-01-02', createdAt: 'a' },
      { start: 'mal', end: '2026-01-02' },
      { start: '2026-03-05', end: '2026-03-01' },
      null,
    ]);
    expect(pauses.map(pause => pause.start)).toEqual(['2026-01-01', '2026-02-01']);
  });
});
