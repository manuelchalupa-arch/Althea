import type { StreakDay } from '@/services/streak/streak';
import { describe, expect, it } from 'vitest';
import {
  clampStreakDays,
  computeRankingEligibility,
  isTopReserved,
  positionForAbove,
  RANKING_DAYS_CAP,
  rankingPosition,
  rankingScore,
  RESERVED_TOP_COUNT,
} from './rankingPolicy';

// Hoy: viernes 2026-12-11. Ventana de 28 días: 2026-11-14 .. 2026-12-11.
// Semanas calendario ya cerradas dentro de la ventana: 11-09, 11-16, 11-23, 11-30.
const TODAY = '2026-12-11';

function day(date: string, overrides: Partial<StreakDay> = {}): StreakDay {
  return {
    date,
    plannedTraining: false,
    plannedRest: false,
    trained: false,
    paused: false,
    ...overrides,
  };
}

/** Sesiones que cumplen la cuota mínima por semana cerrada + hoy. */
function weeksSatisfiedDays(): StreakDay[] {
  return [
    day('2026-11-14', { trained: true }), // semana 11-09
    day('2026-11-18', { trained: true }), // semana 11-16
    day('2026-11-25', { trained: true }), // semana 11-23
    day('2026-12-02', { trained: true }), // semana 11-30
    day(TODAY, { trained: true }),
  ];
}

describe('puntaje del ranking (IP + días de uso)', () => {
  it('suma los días de uso a la IP', () => {
    expect(rankingScore(60, 300)).toBe(160);
    expect(rankingScore(80, 2)).toBe(82);
    expect(rankingScore(50, 1)).toBe(51);
  });

  it('acota los días a 100 para que el puntaje no se dispare', () => {
    expect(RANKING_DAYS_CAP).toBe(100);
    expect(rankingScore(60, 100)).toBe(160);
    expect(rankingScore(60, 9999)).toBe(160);
  });

  it('sin días conocidos el puntaje es la IP sola', () => {
    expect(rankingScore(72, null)).toBe(72);
    expect(rankingScore(72, undefined)).toBe(72);
    expect(rankingScore(72, Number.NaN)).toBe(72);
    expect(rankingScore(72, -5)).toBe(72);
  });

  it('acota la IP a 0-100 y tolera valores inválidos', () => {
    expect(rankingScore(140, 10)).toBe(110);
    expect(rankingScore(-3, 10)).toBe(10);
    expect(rankingScore(Number.NaN, 10)).toBe(10);
    expect(rankingScore(60.4, 10.9)).toBe(70);
  });
});

describe('reserva de puestos', () => {
  it('mantiene la reserva hasta 99 participantes y la libera recién en 100', () => {
    expect(isTopReserved(0)).toBe(true);
    expect(isTopReserved(99)).toBe(true);
    expect(isTopReserved(100)).toBe(false);
    expect(isTopReserved(250)).toBe(false);
  });

  it('un conteo inválido o desconocido nunca desbloquea la reserva', () => {
    expect(isTopReserved(Number.NaN)).toBe(true);
    expect(isTopReserved(-1)).toBe(true);
  });

  it('desplaza 20 puestos mientras la reserva está activa', () => {
    expect(positionForAbove(0, true)).toBe(1 + RESERVED_TOP_COUNT);
    expect(positionForAbove(5, true)).toBe(6 + RESERVED_TOP_COUNT);
    expect(positionForAbove(0, false)).toBe(1);
    expect(positionForAbove(5, false)).toBe(6);
    expect(positionForAbove(-3, false)).toBe(1);
    expect(positionForAbove(Number.NaN, false)).toBe(1);
  });

  it('combina conteo y reserva en rankingPosition', () => {
    expect(rankingPosition(0, 30)).toBe(21);
    expect(rankingPosition(0, 150)).toBe(1);
  });
});

describe('clampStreakDays', () => {
  it('acota a 0..999 y redondea hacia abajo', () => {
    expect(clampStreakDays(42)).toBe(42);
    expect(clampStreakDays(1000)).toBe(999);
    expect(clampStreakDays(-5)).toBe(0);
    expect(clampStreakDays(12.7)).toBe(12);
    expect(clampStreakDays(Number.NaN)).toBe(0);
    expect(clampStreakDays(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('computeRankingEligibility', () => {
  it('sin rutina activa queda no elegible con motivo no-routine', () => {
    expect(computeRankingEligibility({ hasActiveRoutine: false, today: TODAY, days: [] })).toEqual({
      eligible: false,
      reasons: ['no-routine'],
    });
  });

  it('cumple: sin faltas y con sesión en cada semana cerrada', () => {
    const result = computeRankingEligibility({
      hasActiveRoutine: true,
      today: TODAY,
      days: weeksSatisfiedDays(),
    });
    expect(result).toEqual({ eligible: true, reasons: [] });
  });

  it('una falta en día de entreno planificado descalifica', () => {
    const result = computeRankingEligibility({
      hasActiveRoutine: true,
      today: TODAY,
      days: [...weeksSatisfiedDays(), day('2026-12-08', { plannedTraining: true })],
    });
    expect(result).toEqual({ eligible: false, reasons: ['misses'] });
  });

  it('un descanso marcado con cuota disponible no es falta', () => {
    const result = computeRankingEligibility({
      hasActiveRoutine: true,
      today: TODAY,
      days: [
        ...weeksSatisfiedDays(),
        day('2026-12-08', { plannedTraining: true, restMarked: true }),
      ],
      weekRestQuota: { '2026-12-07': 2 },
    });
    expect(result).toEqual({ eligible: true, reasons: [] });
  });

  it('un descanso marcado con cuota agotada en día de entreno sí es falta', () => {
    const result = computeRankingEligibility({
      hasActiveRoutine: true,
      today: TODAY,
      days: [
        ...weeksSatisfiedDays(),
        day('2026-12-08', { plannedTraining: true, restMarked: true }),
      ],
      weekRestQuota: { '2026-12-07': 0 },
    });
    expect(result).toEqual({ eligible: false, reasons: ['misses'] });
  });

  it('una semana cerrada sin sesiones descalifica', () => {
    const result = computeRankingEligibility({
      hasActiveRoutine: true,
      today: TODAY,
      days: [day(TODAY, { trained: true })],
    });
    expect(result).toEqual({ eligible: false, reasons: ['weekly-sessions'] });
  });

  it('la semana en curso todavía se puede cumplir hoy', () => {
    // Solo hay sesión en la semana actual: las cerradas quedan sin sesiones.
    const result = computeRankingEligibility({
      hasActiveRoutine: true,
      today: TODAY,
      days: [day('2026-12-09', { trained: true })],
    });
    expect(result.reasons).toContain('weekly-sessions');
    expect(result.reasons).not.toContain('misses');
  });

  it('pausa durante toda la ventana agrega el motivo paused-all', () => {
    const allPaused: StreakDay[] = [];
    for (let offset = 0; offset < 28; offset += 1) {
      const date = new Date(Date.UTC(2026, 10, 14 + offset)).toISOString().slice(0, 10);
      allPaused.push(day(date, { paused: true }));
    }
    const withSessions = allPaused.map(d =>
      ['2026-11-14', '2026-11-18', '2026-11-25', '2026-12-02'].includes(d.date)
        ? { ...d, trained: true }
        : d
    );
    const result = computeRankingEligibility({
      hasActiveRoutine: true,
      today: TODAY,
      days: withSessions,
    });
    expect(result).toEqual({ eligible: false, reasons: ['paused-all'] });
  });

  it('la falta justo en el borde de la ventana cuenta; una día antes no', () => {
    const inWindow = computeRankingEligibility({
      hasActiveRoutine: true,
      today: TODAY,
      days: [...weeksSatisfiedDays(), day('2026-11-14', { plannedTraining: true })],
    });
    expect(inWindow.reasons).toContain('misses');

    const beforeWindow = computeRankingEligibility({
      hasActiveRoutine: true,
      today: TODAY,
      days: [...weeksSatisfiedDays(), day('2026-11-13', { plannedTraining: true })],
    });
    expect(beforeWindow.reasons).not.toContain('misses');
  });

  it('un día futuro sin entrenar no cuenta como falta', () => {
    const result = computeRankingEligibility({
      hasActiveRoutine: true,
      today: TODAY,
      days: [...weeksSatisfiedDays(), day('2026-12-12', { plannedTraining: true })],
    });
    expect(result).toEqual({ eligible: true, reasons: [] });
  });

  it('una falta del día de hoy entra por la gracia de 24 h', () => {
    const result = computeRankingEligibility({
      hasActiveRoutine: true,
      today: TODAY,
      days: [...weeksSatisfiedDays(), day(TODAY, { plannedTraining: true })],
    });
    expect(result).toEqual({ eligible: true, reasons: [] });
  });
});
