import { db } from '@/services/storage/db';
import { dayKeyOffset, todayKey } from '@/utils/dates';
import { beforeEach, describe, expect, it } from 'vitest';
import { cancelPause, loadStreak, savePause } from './streakData';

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

describe('savePause', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    const today = todayKey();
    await db.userProfile.put({
      id: 'me',
      displayName: 'Nico',
      cycle: cycleFrom(dayKeyOffset(today, -20)),
      hydrationGoalMl: 2500,
    } as never);
  });

  it('rechaza un inicio hoy o en el pasado', async () => {
    const today = todayKey();
    await expect(savePause(today, dayKeyOffset(today, 5))).rejects.toThrow(/mañana/);
    await expect(savePause(dayKeyOffset(today, -3), today)).rejects.toThrow(/mañana/);
  });

  it('rechaza un fin anterior al inicio', async () => {
    const today = todayKey();
    await expect(savePause(dayKeyOffset(today, 3), dayKeyOffset(today, 2))).rejects.toThrow(
      /anterior/
    );
  });

  it('guarda la pausa y preserva el resto del perfil', async () => {
    const today = todayKey();
    await savePause(dayKeyOffset(today, 1), dayKeyOffset(today, 10));

    const profile = await db.userProfile.get('me');
    expect(profile?.displayName).toBe('Nico');
    expect(profile?.hydrationGoalMl).toBe(2500);
    expect(profile?.cycle?.startDate).toBe(dayKeyOffset(today, -20));
    expect(profile?.streakPauses).toHaveLength(1);
    expect(profile?.streakPauses?.[0]).toMatchObject({
      start: dayKeyOffset(today, 1),
      end: dayKeyOffset(today, 10),
    });
  });

  it('rechaza superposiciones y permite una pausa contigua posterior', async () => {
    const today = todayKey();
    await savePause(dayKeyOffset(today, 1), dayKeyOffset(today, 5));

    await expect(savePause(dayKeyOffset(today, 4), dayKeyOffset(today, 8))).rejects.toThrow(
      /superpone/
    );

    await savePause(dayKeyOffset(today, 6), dayKeyOffset(today, 8));
    const profile = await db.userProfile.get('me');
    expect(profile?.streakPauses).toHaveLength(2);
  });
});

describe('cancelPause', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    const today = todayKey();
    await db.userProfile.put({
      id: 'me',
      cycle: cycleFrom(dayKeyOffset(today, -20)),
    } as never);
  });

  it('quita una pausa que todavía no empezó', async () => {
    const today = todayKey();
    await db.userProfile.update('me', {
      streakPauses: [
        { start: dayKeyOffset(today, 1), end: dayKeyOffset(today, 5), createdAt: 'futura' },
      ],
    } as never);

    await cancelPause('futura');
    const profile = await db.userProfile.get('me');
    expect(profile?.streakPauses).toEqual([]);
  });

  it('recorta solo los días futuros de una pausa activa', async () => {
    const today = todayKey();
    await db.userProfile.update('me', {
      streakPauses: [
        { start: dayKeyOffset(today, -3), end: dayKeyOffset(today, 5), createdAt: 'activa' },
      ],
    } as never);

    await cancelPause('activa');
    const profile = await db.userProfile.get('me');
    expect(profile?.streakPauses?.[0]).toMatchObject({
      start: dayKeyOffset(today, -3),
      end: today,
      createdAt: 'activa',
    });
  });

  it('una pausa terminada no se toca', async () => {
    const today = todayKey();
    const original = {
      start: dayKeyOffset(today, -9),
      end: dayKeyOffset(today, -2),
      createdAt: 'vieja',
    };
    await db.userProfile.update('me', { streakPauses: [original] } as never);

    await cancelPause('vieja');
    const profile = await db.userProfile.get('me');
    expect(profile?.streakPauses?.[0]).toEqual(original);
  });
});

describe('pausa y racha', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    const today = todayKey();
    await db.userProfile.put({
      id: 'me',
      cycle: cycleFrom(dayKeyOffset(today, -20)),
      streakPauses: [{ start: dayKeyOffset(today, -9), end: today, createdAt: 'pausa' }],
    } as never);
    for (let offset = -20; offset <= -10; offset += 1) {
      await seedSession(dayKeyOffset(today, offset));
    }
  });

  it('entrenar durante la pausa no altera el número congelado', async () => {
    const before = await loadStreak();
    expect(before.kind).toBe('active');
    if (before.kind !== 'active') return;
    expect(before.state.days).toBe(11);
    expect(before.state.todayStatus).toBe('paused');

    for (let offset = -9; offset <= 0; offset += 1) {
      await seedSession(dayKeyOffset(todayKey(), offset));
    }
    const during = await loadStreak();
    expect(during.kind).toBe('active');
    if (during.kind !== 'active') return;
    expect(during.state.days).toBe(11);
    expect(during.state.maxDays).toBe(11);
    expect(during.state.todayStatus).toBe('paused');
  });
});
