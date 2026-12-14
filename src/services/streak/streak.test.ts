import { dayKeyOffset } from '@/utils/dates';
import { describe, expect, it } from 'vitest';
import { computeStreak, MAX_CHIPS, type StreakDay } from './streak';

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
