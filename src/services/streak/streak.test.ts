import { dayKeyOffset, weekStartKey } from '@/utils/dates';
import { describe, expect, it } from 'vitest';
import {
  computeStreak,
  computeStreakV2,
  CONSECUTIVE_MISS_PENALTY,
  MAX_CHIPS,
  MISS_PENALTY,
  type StreakDay,
} from './streak';

const TODAY = '2026-12-10';

function day(date: string, overrides: Partial<StreakDay> = {}): StreakDay {
  return {
    date,
    plannedTraining: true,
    plannedRest: false,
    trained: false,
    paused: false,
    ...overrides,
  };
}

/** Días consecutivos anteriores a hoy (el último es ayer). */
function past(count: number, make: (i: number) => Partial<StreakDay> = () => ({})): StreakDay[] {
  return Array.from({ length: count }, (_, i) => day(dayKeyOffset(TODAY, i - count), make(i)));
}

describe('computeStreak', () => {
  it('suma días entrenados y días de descanso planificado', () => {
    const days = [
      ...past(8, i => (i < 6 ? { trained: true } : { plannedTraining: false, plannedRest: true })),
      day(TODAY, { trained: true }),
    ];
    const state = computeStreak(days, TODAY);
    expect(state.days).toBe(9);
    expect(state.maxDays).toBe(9);
    expect(state.chips).toBe(1);
    expect(state.validRun).toBe(2);
    expect(state.todayStatus).toBe('trained');
  });

  it('un día de descanso cuenta aunque no haya entreno', () => {
    const state = computeStreak([day(TODAY, { plannedTraining: false, plannedRest: true })], TODAY);
    expect(state.days).toBe(1);
    expect(state.todayStatus).toBe('rest');
  });

  it('hoy pendiente no resta ni suma', () => {
    const state = computeStreak([...past(5, () => ({ trained: true })), day(TODAY)], TODAY);
    expect(state.days).toBe(5);
    expect(state.todayStatus).toBe('pending');
  });

  it('un día fallado resta 5', () => {
    const state = computeStreak(
      [...past(7, i => (i < 6 ? { trained: true } : {})), day(TODAY, { trained: true })],
      TODAY
    );
    // 6 + 1 = 7 días válidos; la falta de ayer resta 5 y hoy suma 1.
    expect(state.days).toBe(2);
    expect(state.maxDays).toBe(6);
  });

  it('faltas consecutivas restan 10 y nunca bajan de 0', () => {
    const dosFaltas = computeStreak(
      past(8, i => (i < 6 ? { trained: true } : {})),
      TODAY
    );
    // 6 − 5 = 1; la segunda falta resta 10 → piso 0.
    expect(dosFaltas.days).toBe(0);
    expect(dosFaltas.maxDays).toBe(6);
    expect(dosFaltas.lastFailed).toBe(true);

    const sinHistorial = computeStreak(past(2), TODAY);
    expect(sinHistorial.days).toBe(0);
  });

  it('una ficha cubre la falta y no baja la racha', () => {
    const state = computeStreak(
      [...past(8, i => (i < 7 ? { trained: true } : {})), day(TODAY, { trained: true })],
      TODAY
    );
    expect(state.days).toBe(8);
    expect(state.chips).toBe(0);
    expect(state.lastFailed).toBe(false);
  });

  it('la ficha usada se recarga con otros 7 días válidos', () => {
    const state = computeStreak(
      past(22, i => (i < 14 ? { trained: true } : i === 14 ? {} : { trained: true })),
      TODAY
    );
    expect(state.chips).toBe(2);
    expect(state.days).toBe(21);
  });

  it('nunca acumula más de 5 fichas', () => {
    const state = computeStreak(
      past(40, () => ({ trained: true })),
      TODAY
    );
    expect(state.chips).toBe(MAX_CHIPS);
    expect(state.days).toBe(40);
  });

  it('la pausa congela la racha aunque haya entreno', () => {
    const state = computeStreak(
      [
        ...past(8, i =>
          i < 5 ? { trained: true } : { trained: true, paused: true, plannedTraining: false }
        ),
        day(TODAY),
      ],
      TODAY
    );
    expect(state.days).toBe(5);
    expect(state.todayStatus).toBe('pending');
  });

  it('el máximo histórico no baja cuando la racha cae', () => {
    const state = computeStreak(
      past(7, i => (i < 6 ? { trained: true } : {})),
      TODAY
    );
    expect(state.days).toBe(1);
    expect(state.maxDays).toBe(6);
  });

  it('un día sin plan ni entreno es neutral', () => {
    const state = computeStreak(
      past(4, i => (i < 3 ? { trained: true } : { plannedTraining: false, plannedRest: false })),
      TODAY
    );
    expect(state.days).toBe(3);
    expect(state.validRun).toBe(0);
  });
});

describe('computeStreakV2', () => {
  const WEEK_MONDAY = '2026-12-07';

  function v2day(date: string, overrides: Partial<StreakDay> = {}): StreakDay {
    return {
      date,
      plannedTraining: true,
      plannedRest: false,
      trained: false,
      paused: false,
      restMarked: false,
      ...overrides,
    };
  }

  it('la primera falta sin ficha no resta y deja la racha en riesgo', () => {
    const days = [
      ...past(4, i =>
        i < 3 ? { trained: true } : { trained: false, plannedTraining: true, plannedRest: false }
      ),
      v2day(TODAY),
    ];
    const v1 = computeStreak(days, TODAY);
    const v2 = computeStreakV2(days, TODAY);
    expect(v1.days).toBe(0);
    expect(v2.days).toBe(3);
    expect(v2.atRisk).toBe(true);
    expect(v2.consecutiveMisses).toBe(1);
    expect(v2.lastFailed).toBe(true);
    expect(v2.todayStatus).toBe('pending');
  });

  it('la segunda falta consecutiva resta MISS_PENALTY y la tercera o más CONSECUTIVE_MISS_PENALTY con piso 0', () => {
    const dos = computeStreakV2(
      past(8, i => (i < 6 ? { trained: true } : {})),
      TODAY
    );
    // 6 entrenados; 1ª falta 0 (queda 6); 2ª falta −5 → 1.
    expect(dos.days).toBe(6 - MISS_PENALTY);
    expect(dos.atRisk).toBe(true);
    expect(dos.consecutiveMisses).toBe(2);

    const tres = computeStreakV2(
      past(9, i => (i < 6 ? { trained: true } : {})),
      TODAY
    );
    // 6 − 5 = 1; tercera falta −10 con piso 0.
    expect(tres.days).toBe(Math.max(0, 6 - MISS_PENALTY - CONSECUTIVE_MISS_PENALTY));
    expect(tres.consecutiveMisses).toBe(3);

    const cuatro = computeStreakV2(
      past(12, i => (i < 6 ? { trained: true } : {})),
      TODAY
    );
    expect(cuatro.days).toBe(0);
    expect(cuatro.consecutiveMisses).toBe(6);
  });

  it('un día válido corta las faltas consecutivas y vuelve a penalizar como primera', () => {
    const days = [
      ...past(8, i =>
        i < 5
          ? { trained: true }
          : i === 5
            ? { trained: false }
            : i === 6
              ? { trained: true }
              : { trained: false }
      ),
      v2day(TODAY),
    ];
    const state = computeStreakV2(days, TODAY);
    // 5 + 0 (1ª) + 1 entrenado + 0 (1ª de la nueva racha) = 6; hoy pendiente.
    expect(state.days).toBe(6);
    expect(state.consecutiveMisses).toBe(1);
    expect(state.atRisk).toBe(true);
    expect(state.todayStatus).toBe('pending');
  });

  it('la cuota semanal acepta descansos en orden cronológico y el excedente en día de entreno es falta', () => {
    const sunday = '2026-12-13';
    const days = [
      v2day('2026-12-04', { trained: true }),
      v2day('2026-12-05', { trained: true }),
      v2day('2026-12-06', { trained: true }),
      v2day(WEEK_MONDAY, { trained: true }),
      v2day('2026-12-08', { restMarked: true }),
      v2day('2026-12-09', { plannedTraining: false, plannedRest: true }),
      v2day('2026-12-10', { restMarked: true }),
      v2day('2026-12-11', { restMarked: true }),
      v2day(sunday),
    ];
    const state = computeStreakV2(days, sunday, {
      weekRestQuota: { [WEEK_MONDAY]: 2 },
    });
    // 3 previos + lunes entrenado + martes marcado + miércoles plan rest = 6;
    // jueves (excedente 1, primera falta) = 6; viernes (excedente 2, −5) = 1.
    expect(state.days).toBe(1);
    expect(state.restUsedThisWeek).toBe(2);
    expect(state.restLimitThisWeek).toBe(2);
    expect(state.consecutiveMisses).toBe(2);
    expect(state.atRisk).toBe(true);
    expect(state.todayStatus).toBe('pending');
  });

  it('un descanso planificado excedente es neutral y un día entrenado siempre suma', () => {
    const days = [
      v2day(WEEK_MONDAY, { plannedTraining: false, plannedRest: true, trained: true }),
      v2day('2026-12-08', { restMarked: true }),
      v2day('2026-12-09', { plannedTraining: false, plannedRest: true }),
      v2day('2026-12-10', { plannedTraining: false, plannedRest: true }),
    ];
    const state = computeStreakV2(days, '2026-12-10', {
      weekRestQuota: { [WEEK_MONDAY]: 2 },
    });
    // Lunes entrenado (+1, no gasta cupo), martes marcado (+1, cupo 1),
    // miércoles plan rest (+1, cupo 2), jueves plan rest excedente neutral.
    expect(state.days).toBe(3);
    expect(state.restUsedThisWeek).toBe(2);
    expect(state.todayStatus).toBe('none');
    expect(state.atRisk).toBe(false);
  });

  it('sin weekRestQuota infiere R contando los descansos planificados de la semana', () => {
    const days = [
      v2day(WEEK_MONDAY, { plannedTraining: false, plannedRest: true }),
      v2day('2026-12-08', { restMarked: true }),
      v2day('2026-12-09', { plannedTraining: false, plannedRest: true }),
    ];
    const state = computeStreakV2(days, '2026-12-09');
    // La semana tiene 2 descansos planificados → cupo 2: valen lunes y martes; miércoles neutral.
    expect(state.days).toBe(2);
    expect(state.restUsedThisWeek).toBe(2);
    expect(state.restLimitThisWeek).toBe(2);
  });

  it('la pausa gana, no consume cupo ni resta aunque haya marca', () => {
    const days = [
      v2day(WEEK_MONDAY, { trained: true }),
      v2day('2026-12-08', { restMarked: true, paused: true }),
      v2day('2026-12-09', { plannedRest: true, paused: true }),
      v2day('2026-12-10', { restMarked: true }),
      v2day('2026-12-11', { restMarked: true }),
    ];
    const state = computeStreakV2(days, '2026-12-11', {
      weekRestQuota: { [WEEK_MONDAY]: 2 },
    });
    // Lunes +1; martes/miércoles pausados (no gastan cupo); jueves y viernes marcados usan cupo.
    expect(state.days).toBe(3);
    expect(state.restUsedThisWeek).toBe(2);
    expect(state.todayStatus).toBe('rest');
  });

  it('respeta fichas y el límite de 5 igual que v1', () => {
    const days = [...past(40, () => ({ trained: true })), v2day(TODAY, { trained: true })];
    const v1 = computeStreak(days, TODAY);
    const v2 = computeStreakV2(days, TODAY);
    expect(v2.days).toBe(v1.days);
    expect(v2.chips).toBe(v1.chips);
    expect(v2.chips).toBe(MAX_CHIPS);
  });

  it('propiedad: racha v2 nunca es menor que racha v1', () => {
    const rand = mulberry32(20261220);
    for (let seed = 0; seed < 1200; seed += 1) {
      const length = 35 + Math.floor(rand() * 50);
      const days: StreakDay[] = [];
      const quota: Record<string, number> = {};
      for (let i = 0; i < length; i += 1) {
        const date = dayKeyOffset(TODAY, i - length + 1);
        const plannedRest = rand() < 0.2;
        const noPlan = !plannedRest && rand() < 0.12;
        const plannedTraining = !plannedRest && !noPlan;
        const trainChance = plannedTraining ? 0.62 : plannedRest ? 0.12 : 0.35;
        const trained = rand() < trainChance;
        const paused = rand() < 0.05;
        const restMarked = !plannedRest && rand() < 0.15;
        days.push({
          date,
          plannedTraining,
          plannedRest,
          trained,
          paused,
          restMarked,
        });
        if (plannedRest) {
          const week = weekStartKey(date);
          quota[week] = (quota[week] ?? 0) + 1;
        }
      }
      const v1 = computeStreak(days, TODAY);
      const v2 = computeStreakV2(days, TODAY, { weekRestQuota: quota });
      expect(v2.days, `semilla ${seed}: v1=${v1.days}, v2=${v2.days}`).toBeGreaterThanOrEqual(
        v1.days
      );
    }
  });
});

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
