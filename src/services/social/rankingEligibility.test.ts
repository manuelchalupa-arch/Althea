import { db } from '@/services/storage/db';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadRankingEligibility } from './rankingEligibility';

const TODAY = '2026-12-11'; // viernes

function cycleWithRests(restsDow: number[]) {
  return {
    startDate: '2026-12-07',
    trainingDays: [{ n: 1, name: 'Full body' }],
    weekMap: [1, 1, 1, 1, 1, 1, 1].map((n, dow) => (restsDow.includes(dow) ? null : n)),
  };
}

async function seedProfile(restsDow: number[] = []) {
  await db.userProfile.put({
    id: 'me',
    cycle: cycleWithRests(restsDow),
  } as never);
}

async function seedSession(date: string) {
  await db.trainingSessions.put({
    id: `s-${date}`,
    sessionId: `s-${date}`,
    calendarDate: date,
    sessionStatus: 'COMPLETED',
  } as never);
}

/** Entrena todos los días de la ventana que no sean descanso del plan (mié/dom). */
async function seedWindowSessions() {
  for (let offset = 0; offset < 28; offset += 1) {
    const date = new Date(Date.UTC(2026, 10, 14 + offset)).toISOString().slice(0, 10);
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (dow !== 0 && dow !== 3) {
      await seedSession(date);
    }
  }
}

describe('loadRankingEligibility — integración con Dexie', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 11, 12, 0, 0));
    await db.delete();
    await db.open();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sin perfil no hay rutina: no elegible con motivo no-routine', async () => {
    const result = await loadRankingEligibility();
    expect(result).toEqual({
      eligible: false,
      reasons: ['no-routine'],
      streakDays: 0,
      hasActiveRoutine: false,
    });
  });

  it('con rutina, sesiones en cada semana y sin faltas queda elegible', async () => {
    await seedProfile([3, 0]); // descanso miércoles y domingo
    await seedWindowSessions();

    const result = await loadRankingEligibility();
    expect(result.eligible).toBe(true);
    expect(result.reasons).toEqual([]);
    expect(result.hasActiveRoutine).toBe(true);
    expect(result.streakDays).toBeGreaterThanOrEqual(0);
    expect(result.streakDays).toBeLessThanOrEqual(999);
  });

  it('una falta reciente sin sesión descalifica con motivo misses', async () => {
    await seedProfile(); // sin descansos: todos los días son de entreno
    await seedSession('2026-11-16');
    await seedSession('2026-11-24');
    await seedSession('2026-12-01');
    // Falta: martes 2026-12-08 sin sesión (la semana actual aún no cierra).

    const result = await loadRankingEligibility();
    expect(result.eligible).toBe(false);
    expect(result.reasons).toContain('misses');
    expect(result.hasActiveRoutine).toBe(true);
  });

  it('streakDays queda acotado al rango 0..999', async () => {
    await seedProfile();
    await seedSession('2026-11-16');
    await seedSession('2026-11-24');
    await seedSession('2026-12-01');
    await seedSession('2026-12-08');
    await seedSession(TODAY);

    const result = await loadRankingEligibility();
    expect(Number.isInteger(result.streakDays)).toBe(true);
    expect(result.streakDays).toBeGreaterThanOrEqual(0);
    expect(result.streakDays).toBeLessThanOrEqual(999);
  });
});
