import { describe, expect, it } from 'vitest';
import {
  BASE_IP,
  computeProgressIndex,
  PILLAR_WEIGHTS,
  selectProgressSessions,
  type ProgressSessionInput,
} from './progressIndex';

const TODAY = '2026-12-12';

function set(reps: number, weightKg: number | null, extra: Record<string, unknown> = {}) {
  return {
    exerciseId: 'bench',
    mode: 'WEIGHT_REPS' as const,
    reps,
    weightKg,
    status: 'COMPLETED',
    ...extra,
  };
}

function session(id: string, date: string, sets = [set(10, 100)]): ProgressSessionInput {
  return { sessionId: id, date, sets };
}

function emptySession(id: string, date: string): ProgressSessionInput {
  return { sessionId: id, date, sets: [] };
}

/** La primera sesión es la base; la segunda ya mueve el IP. */
function twoSessions(baseWeightKg = 100, nowWeightKg = 100): ProgressSessionInput[] {
  return [
    session('base', '2026-11-20', [set(10, baseWeightKg)]),
    session('now', '2026-12-10', [set(10, nowWeightKg)]),
  ];
}

function weight(date: string, weightKg: number) {
  return { date, weightKg };
}

describe('PILLAR_WEIGHTS', () => {
  it('los pesos suman 100', () => {
    const total = Object.values(PILLAR_WEIGHTS).reduce((sum, value) => sum + value, 0);
    expect(total).toBe(100);
  });
});

describe('selectProgressSessions', () => {
  it('la base es la primera sesión y el resto forma la ventana actual', () => {
    const selection = selectProgressSessions(
      [session('b', '2026-12-10'), session('a', '2026-12-08')],
      TODAY
    );
    expect(selection.baseline.map(item => item.sessionId)).toEqual(['a']);
    expect(selection.current.map(item => item.sessionId)).toEqual(['b']);
    expect(selection.calibrated).toBe(true);
  });

  it('sin sesiones no hay base ni IP', () => {
    const selection = selectProgressSessions([], TODAY);
    expect(selection.baseline).toHaveLength(0);
    expect(selection.calibrated).toBe(false);
  });

  it('las sesiones futuras no cuentan', () => {
    const selection = selectProgressSessions([session('future', '2026-12-20')], TODAY);
    expect(selection.baseline).toHaveLength(0);
    expect(selection.calibrated).toBe(false);
  });

  it('la primera sesión fuera de la ventana sigue siendo la base', () => {
    const selection = selectProgressSessions(
      [session('old', '2026-10-01'), session('new', '2026-12-10')],
      TODAY
    );
    expect(selection.baseline.map(item => item.sessionId)).toEqual(['old']);
    expect(selection.current.map(item => item.sessionId)).toEqual(['new']);
  });
});

describe('computeProgressIndex', () => {
  it('sin sesiones el IP es nulo aunque haya constancia', () => {
    const result = computeProgressIndex({
      today: TODAY,
      sessions: [],
      measurements: [],
      plannedDates: ['2026-12-08', '2026-12-09', '2026-12-10'],
      trainedDates: ['2026-12-10'],
      hydrationDays: [],
    });
    expect(result.calibrated).toBe(false);
    expect(result.ip).toBeNull();
    expect(result.pillars.consistency).toBe(33.3);
  });

  it('la primera sesión muestra el IP base 50 aunque la constancia sea 100', () => {
    const result = computeProgressIndex({
      today: TODAY,
      sessions: [session('s1', '2026-12-10')],
      measurements: [],
      plannedDates: ['2026-12-10'],
      trainedDates: ['2026-12-10'],
      hydrationDays: [],
    });
    expect(result.calibrated).toBe(true);
    expect(result.sessionsBase).toBe(1);
    expect(result.sessionsCurrent).toBe(0);
    expect(result.ip).toBe(BASE_IP);
  });

  it('la segunda sesión mueve el IP con el crecimiento', () => {
    const result = computeProgressIndex({
      today: TODAY,
      sessions: twoSessions(100, 120),
      measurements: [],
      plannedDates: [],
      trainedDates: [],
      hydrationDays: [],
    });
    expect(result.sessionsBase).toBe(1);
    expect(result.sessionsCurrent).toBe(1);
    expect(result.pillars.strength).toBe(70);
    expect(result.ip).toBe(70);
  });

  it('solo con fuerza activa el IP es ese pilar, sin pesos inventados', () => {
    const result = computeProgressIndex({
      today: TODAY,
      sessions: twoSessions(100, 130),
      measurements: [],
      plannedDates: [],
      trainedDates: [],
      hydrationDays: [],
    });
    expect(result.calibrated).toBe(true);
    expect(result.activePillars).toEqual(['strength']);
    expect(result.pillars.strength).toBe(80);
    expect(result.ip).toBe(80);
  });

  it('sin peso registrado usa valores absolutos y lo marca', () => {
    const result = computeProgressIndex({
      today: TODAY,
      sessions: twoSessions(),
      measurements: [],
      plannedDates: [],
      trainedDates: [],
      hydrationDays: [],
    });
    expect(result.weightMode).toBe('absolute');
    expect(result.weightBaseKg).toBeNull();
    expect(result.pillars.hydration).toBeNull();
    expect(result.ip).toBe(50);
  });

  it('bajar de peso manteniendo la fuerza sube la fuerza relativa', () => {
    const result = computeProgressIndex({
      today: TODAY,
      sessions: [
        session('base', '2026-10-01', [set(10, 100)]),
        session('now', '2026-12-10', [set(10, 100)]),
      ],
      measurements: [weight('2026-10-01', 80), weight('2026-12-10', 70)],
      plannedDates: [],
      trainedDates: [],
      hydrationDays: [],
    });
    expect(result.weightMode).toBe('relative');
    expect(result.pillars.strength).toBeGreaterThan(50);
  });

  it('subir peso y fuerza en la misma proporción queda neutro', () => {
    const result = computeProgressIndex({
      today: TODAY,
      sessions: [
        session('base', '2026-10-01', [set(10, 100)]),
        session('now', '2026-12-10', [set(10, 110)]),
      ],
      measurements: [weight('2026-10-01', 80), weight('2026-12-10', 88)],
      plannedDates: [],
      trainedDates: [],
      hydrationDays: [],
    });
    expect(result.pillars.strength).toBe(50);
  });

  it('aplica tope de +50 % y piso de −50 %', () => {
    const up = computeProgressIndex({
      today: TODAY,
      sessions: twoSessions(100, 300),
      measurements: [],
      plannedDates: [],
      trainedDates: [],
      hydrationDays: [],
    });
    expect(up.pillars.strength).toBe(100);

    const down = computeProgressIndex({
      today: TODAY,
      sessions: twoSessions(100, 40),
      measurements: [],
      plannedDates: [],
      trainedDates: [],
      hydrationDays: [],
    });
    expect(down.pillars.strength).toBe(0);
  });

  it('la constancia solo cuenta días planificados y renormaliza su peso', () => {
    const result = computeProgressIndex({
      today: TODAY,
      sessions: [emptySession('a', '2026-11-20'), emptySession('b', '2026-12-10')],
      measurements: [],
      plannedDates: ['2026-12-08', '2026-12-09', '2026-12-10'],
      trainedDates: ['2026-12-10'],
      hydrationDays: [],
    });
    expect(result.constancyDone).toBe(1);
    expect(result.constancyPlanned).toBe(3);
    expect(result.activePillars).toEqual(['consistency']);
    expect(result.ip).toBe(33);
  });

  it('la hidratación es proporcional a la meta y el pilar ausente se excluye', () => {
    const result = computeProgressIndex({
      today: TODAY,
      sessions: [emptySession('a', '2026-11-20'), emptySession('b', '2026-12-10')],
      measurements: [],
      plannedDates: [],
      trainedDates: [],
      hydrationDays: [
        { date: '2026-12-10', waterMl: 1500, goalMl: 3000 },
        { date: '2026-12-11', waterMl: 2000, goalMl: 2000 },
      ],
    });
    expect(result.pillars.hydration).toBe(75);
    expect(result.activePillars).toEqual(['hydration']);
    expect(result.ip).toBe(75);
  });

  it('los pilares son solo fuerza, reps, isométricos, constancia e hidratación', () => {
    const result = computeProgressIndex({
      today: TODAY,
      sessions: twoSessions(),
      measurements: [],
      plannedDates: [],
      trainedDates: [],
      hydrationDays: [],
    });
    expect(Object.keys(result.pillars)).toEqual([
      'strength',
      'reps',
      'isometrics',
      'consistency',
      'hydration',
    ]);
  });
});
