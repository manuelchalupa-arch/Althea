import { describe, expect, it } from 'vitest';
import {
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

/** Seis sesiones dentro de los primeros 14 días: calibración completa. */
function baseline(weightKg = 100, month = '11', firstDay = 20): ProgressSessionInput[] {
  return [0, 1, 2, 3, 4, 5].map(index =>
    session(`base-${index}`, `2026-${month}-${String(firstDay + index).padStart(2, '0')}`, [
      set(10, weightKg),
    ])
  );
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
  it('la base son las primeras 6 sesiones de los primeros 14 días', () => {
    const sessions = Array.from({ length: 9 }, (_, index) =>
      session(`s${index}`, `2026-11-${String(10 + index).padStart(2, '0')}`)
    );
    const selection = selectProgressSessions(sessions, TODAY);
    expect(selection.baseline).toHaveLength(6);
    expect(selection.calibrated).toBe(true);
  });

  it('sin 6 sesiones ni 14 días no calibra', () => {
    const selection = selectProgressSessions(
      [session('a', '2026-12-08'), session('b', '2026-12-10')],
      TODAY
    );
    expect(selection.calibrated).toBe(false);
  });
});

describe('computeProgressIndex', () => {
  it('sin calibración devuelve IP nulo aunque haya pilares', () => {
    const result = computeProgressIndex({
      today: TODAY,
      sessions: [session('s1', '2026-12-08'), session('s2', '2026-12-10')],
      measurements: [],
      plannedDates: [],
      trainedDates: ['2026-12-08', '2026-12-10'],
      hydrationDays: [],
    });
    expect(result.calibrated).toBe(false);
    expect(result.ip).toBeNull();
  });

  it('solo con fuerza activa el IP es ese pilar, sin pesos inventados', () => {
    const result = computeProgressIndex({
      today: TODAY,
      sessions: [...baseline(), session('now', '2026-12-10', [set(10, 130)])],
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
      sessions: [...baseline(), session('now', '2026-12-10', [set(10, 100)])],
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
      sessions: [...baseline(100, '10', 1), session('now', '2026-12-10', [set(10, 100)])],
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
      sessions: [...baseline(100, '10', 1), session('now', '2026-12-10', [set(10, 110)])],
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
      sessions: [...baseline(), session('now', '2026-12-10', [set(10, 300)])],
      measurements: [],
      plannedDates: [],
      trainedDates: [],
      hydrationDays: [],
    });
    expect(up.pillars.strength).toBe(100);

    const down = computeProgressIndex({
      today: TODAY,
      sessions: [...baseline(), session('now', '2026-12-10', [set(10, 40)])],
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
      sessions: baseline(),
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
      sessions: baseline(),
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
      sessions: baseline(),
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
