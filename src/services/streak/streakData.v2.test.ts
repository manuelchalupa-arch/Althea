import { db } from '@/services/storage/db';
import { enqueueForCurrentUser } from '@/services/sync/opQueue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cancelRestToday, loadStreak, markRestToday } from './streakData';

vi.mock('@/services/sync/opQueue', () => ({
  enqueueForCurrentUser: vi.fn().mockResolvedValue(undefined),
}));

const TODAY = '2026-12-11'; // viernes
const WEEK_MONDAY = '2026-12-07';

function cycleWithRests(restsDow: number[], startDate = WEEK_MONDAY) {
  // weekMap: 0=Dom, 1=Lun, ... 6=Sáb. null = descanso.
  const weekMap = [1, 1, 1, 1, 1, 1, 1].map((n, dow) => (restsDow.includes(dow) ? null : n));
  return {
    startDate,
    trainingDays: [{ n: 1, name: 'Full body' }],
    weekMap,
  };
}

async function seedProfile(extra: Record<string, unknown> = {}) {
  await db.userProfile.put({
    id: 'me',
    cycle: cycleWithRests([3, 0]), // miércoles y domingo
    ...extra,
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

async function activeView() {
  const view = await loadStreak();
  expect(view.kind).toBe('active');
  if (view.kind !== 'active') {
    throw new Error('sin rutina activa');
  }
  return view;
}

describe('racha v2 · datos y cuota semanal', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 11, 12, 0, 0));
    vi.stubEnv('VITE_FEATURE_STREAK_V2', '1');
    vi.clearAllMocks();
    await db.delete();
    await db.open();
    await seedProfile();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('muestra el cupo semanal, marca hoy con confirmación lógica y cancela con canceledAt sin borrar la fila', async () => {
    await seedSession('2026-12-07');
    await seedSession('2026-12-08');
    await seedSession('2026-12-10');

    const before = await activeView();
    expect(before.restQuota).toMatchObject({
      weekStart: WEEK_MONDAY,
      limit: 2,
      used: 1, // miércoles descanso planificado
      todayMarked: false,
      todayPlannedRest: false,
      todayTrained: false,
      canMarkToday: true,
    });
    expect(before.state.days).toBe(4);
    expect(before.state.todayStatus).toBe('pending');

    await markRestToday();
    await vi.waitFor(() => {
      expect(vi.mocked(enqueueForCurrentUser)).toHaveBeenCalledWith('streakRestMarks', TODAY);
    });

    const marked = await db.streakRestMarks.get(TODAY);
    expect(marked).toMatchObject({ id: TODAY, date: TODAY });
    expect(marked?.markedAt).toBeTruthy();
    expect(marked?.canceledAt).toBeUndefined();

    const afterMark = await activeView();
    expect(afterMark.restQuota).toMatchObject({
      used: 2,
      todayMarked: true,
      canMarkToday: false,
    });
    expect(afterMark.state.days).toBe(5);
    expect(afterMark.state.todayStatus).toBe('rest');

    vi.mocked(enqueueForCurrentUser).mockClear();
    await cancelRestToday();
    await vi.waitFor(() => {
      expect(vi.mocked(enqueueForCurrentUser)).toHaveBeenCalledWith('streakRestMarks', TODAY);
    });

    const canceled = await db.streakRestMarks.get(TODAY);
    expect(canceled).toBeTruthy();
    expect(canceled?.canceledAt).toBeTruthy();
    expect(await db.streakRestMarks.count()).toBe(1);

    const afterCancel = await activeView();
    expect(afterCancel.restQuota).toMatchObject({
      used: 1,
      todayMarked: false,
      canMarkToday: true,
    });
    expect(afterCancel.state.todayStatus).toBe('pending');

    // Volver a marcar reactiva la misma fila sin duplicarla.
    await markRestToday();
    expect(await db.streakRestMarks.count()).toBe(1);
    const reactivated = await db.streakRestMarks.get(TODAY);
    expect(reactivated?.canceledAt ?? null).toBeNull();
  });

  it('rechaza marcar hoy cuando la cuota semanal está agotada', async () => {
    await db.streakRestMarks.put({
      id: '2026-12-10',
      date: '2026-12-10',
      markedAt: '2026-12-10T09:00:00.000Z',
    });

    const view = await activeView();
    expect(view.restQuota).toMatchObject({
      limit: 2,
      used: 2,
      canMarkToday: false,
      todayMarked: false,
    });

    await expect(markRestToday()).rejects.toThrow('Ya usaste tus 2 descansos de esta semana.');
    expect(await db.streakRestMarks.get(TODAY)).toBeUndefined();
  });

  it('rechaza marcar si hoy ya entrenó', async () => {
    await seedSession(TODAY);
    const view = await activeView();
    expect(view.restQuota?.todayTrained).toBe(true);
    expect(view.restQuota?.canMarkToday).toBe(false);
    await expect(markRestToday()).rejects.toThrow('Hoy ya registraste un entrenamiento.');
  });

  it('semana incompleta: R cuenta solo los descansos desde el inicio del ciclo', async () => {
    // El ciclo empieza el jueves; el miércoles anterior no suma cupo.
    await db.userProfile.update('me', {
      cycle: cycleWithRests([3, 0], '2026-12-10'),
    } as never);
    await seedSession('2026-12-10');

    const view = await activeView();
    // De jueves a domingo solo el domingo es descanso → R = 1.
    expect(view.restQuota).toMatchObject({ limit: 1, used: 0, canMarkToday: true });

    await markRestToday();
    const marked = await activeView();
    expect(marked.restQuota).toMatchObject({ limit: 1, used: 1, todayMarked: true });
    expect(marked.state.todayStatus).toBe('rest');
  });

  it('cambio de rutina a mitad de semana: R sale de la rutina vigente', async () => {
    await seedSession('2026-12-07');
    await seedSession('2026-12-08');
    await seedSession('2026-12-10');

    // La rutina activa ahora solo descansa el domingo (R = 1).
    await db.routineStore.put({
      id: 'r1',
      name: 'Rutina nueva',
      updatedAt: '2026-12-09T12:00:00.000Z',
      dayExercises: {
        1: [{ exId: 'press', name: 'Press', sets: 3, reps: 8, weight: 40 }],
      },
      cycle: cycleWithRests([0]),
    } as never);
    await db.routineStore.put({
      id: 'meta:activeId',
      activeId: 'r1',
      createdAt: '2026-12-09T12:00:00.000Z',
      updatedAt: '2026-12-09T12:00:00.000Z',
    } as never);

    const view = await activeView();
    // Con la rutina vigente, el miércoles dejó de ser descanso (y cuenta como falta),
    // y el cupo semanal es 1 (solo el domingo).
    expect(view.restQuota).toMatchObject({ limit: 1, used: 0, canMarkToday: true });
    expect(view.state.days).toBe(3);
    expect(view.state.atRisk).toBe(false);

    await markRestToday();
    const marked = await activeView();
    expect(marked.restQuota).toMatchObject({ limit: 1, used: 1, todayMarked: true });
    expect(marked.state.todayStatus).toBe('rest');
  });

  it('una pausa no consume cupo, no resta y no bloquea la marca de hoy', async () => {
    await seedProfile({
      streakPauses: [{ start: '2026-12-09', end: '2026-12-09', createdAt: 'pausa-miércoles' }],
    });
    await seedSession('2026-12-07');
    await seedSession('2026-12-08');
    await seedSession('2026-12-10');

    const view = await activeView();
    // El miércoles pausado no gasta cupo: quedan 2 descansos disponibles.
    expect(view.restQuota).toMatchObject({ limit: 2, used: 0, canMarkToday: true });
    expect(view.state.days).toBe(3);

    await markRestToday();
    const marked = await activeView();
    expect(marked.restQuota).toMatchObject({ limit: 2, used: 1, todayMarked: true });
    expect(marked.state.days).toBe(4);
    expect(marked.state.todayStatus).toBe('rest');
  });

  it('con VITE_FEATURE_STREAK_V2=0 vuelve al cálculo v1 sin escribir ni mutar marcas', async () => {
    await db.streakRestMarks.put({
      id: '2026-12-09',
      date: '2026-12-09',
      markedAt: '2026-12-09T09:00:00.000Z',
    });
    await seedSession('2026-12-07');
    await seedSession('2026-12-08');

    const v2 = await activeView();
    expect(v2.restQuota).toBeDefined();
    // v2: lunes, martes y miércoles = 3 días válidos; la falta del jueves no resta.
    expect(v2.state.days).toBe(3);
    expect(v2.state.atRisk).toBe(true);

    vi.stubEnv('VITE_FEATURE_STREAK_V2', '0');
    const v1 = await activeView();
    expect(v1.restQuota).toBeUndefined();
    // v1: la falta del jueves resta 5 con piso 0.
    expect(v1.state.days).toBe(0);
    expect(v1.state.atRisk).toBeUndefined();

    // La marca preexistente sigue intacta y no se agregaron filas.
    const rows = await db.streakRestMarks.toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: '2026-12-09', date: '2026-12-09' });
  });
});
