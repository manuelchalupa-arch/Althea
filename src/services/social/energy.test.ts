import { dayKeyOffset } from '@/utils/dates';
import { describe, expect, it } from 'vitest';
import { computeEnergy, type EnergyDayInput } from './energy';

const TODAY = '2026-12-09';

function day(date: string, overrides: Partial<EnergyDayInput> = {}): EnergyDayInput {
  return {
    date,
    plannedTraining: true,
    plannedRest: false,
    trained: true,
    restChecked: true,
    hydration: 'met',
    weighedWeek: true,
    weekComplete: true,
    ...overrides,
  };
}

const at = (offset: number, overrides: Partial<EnergyDayInput> = {}) =>
  day(dayKeyOffset(TODAY, offset), overrides);

describe('computeEnergy', () => {
  it('mantiene el máximo con días perfectos', () => {
    const state = computeEnergy([at(-3), at(-2), at(-1)], TODAY);
    expect(state.points).toBe(3);
    expect(state.perfectDays).toBe(3);
    expect(state.days.every(d => d.status === 'perfect')).toBe(true);
  });

  it('el congelamiento absorbe el primer fallo de la semana', () => {
    const state = computeEnergy([at(-1, { trained: false })], TODAY);
    expect(state.points).toBe(3);
    expect(state.freezesUsed).toBe(1);
    expect(state.days[0].status).toBe('frozen');
  });

  it('un segundo fallo en la misma semana resta 1 punto', () => {
    const state = computeEnergy([at(-2, { trained: false }), at(-1, { trained: false })], TODAY);
    expect(state.points).toBe(2);
    expect(state.days[0].status).toBe('frozen');
    expect(state.days[1].status).toBe('failed');
  });

  it('cada semana tiene su propio congelamiento', () => {
    const state = computeEnergy([at(-9, { trained: false }), at(-2, { trained: false })], TODAY);
    expect(state.points).toBe(3);
    expect(state.days.map(d => d.status)).toEqual(['frozen', 'frozen']);
  });

  it('el día de hoy queda pendiente y no resta', () => {
    const state = computeEnergy([at(0, { trained: false })], TODAY);
    expect(state.points).toBe(3);
    expect(state.today?.status).toBe('pending');
    expect(state.today?.pillars.training).toBe('missed');
  });

  it('el descanso planificado protege y suma a la racha', () => {
    const state = computeEnergy(
      [at(-3, { plannedRest: true, plannedTraining: false, trained: false })],
      TODAY
    );
    expect(state.points).toBe(3);
    expect(state.days[0].status).toBe('protected');
    expect(state.perfectDays).toBe(1);
  });

  it('el descanso planificado no resta aunque falten pilares, pero no es perfecto', () => {
    const state = computeEnergy(
      [
        at(-2),
        at(-1, {
          plannedRest: true,
          plannedTraining: false,
          trained: false,
          hydration: 'missed',
        }),
      ],
      TODAY
    );
    expect(state.points).toBe(3);
    expect(state.days[1].status).toBe('partial');
    expect(state.perfectDays).toBe(0);
  });

  it('un fallo corta la racha y 7 días perfectos recuperan el punto', () => {
    const failures = [at(-16, { trained: false }), at(-15, { trained: false })];
    const perfectRun = [-13, -12, -11, -10, -9, -8, -7].map(offset => at(offset));
    const state = computeEnergy([...failures, ...perfectRun], TODAY);
    expect(state.points).toBe(3);
    expect(state.perfectDays).toBe(0);
  });

  it('los días sin plan ni sesión son neutrales y no rompen la racha', () => {
    const state = computeEnergy(
      [at(-3), at(-2, { plannedTraining: false, trained: false }), at(-1)],
      TODAY
    );
    expect(state.days[1].status).toBe('neutral');
    expect(state.perfectDays).toBe(2);
  });

  it('una sesión sin descanso ni hidratación es parcial y corta la racha', () => {
    const state = computeEnergy(
      [at(-2), at(-1, { restChecked: false, hydration: 'missed' })],
      TODAY
    );
    expect(state.days[1].status).toBe('partial');
    expect(state.perfectDays).toBe(0);
    expect(state.points).toBe(3);
  });

  it('sin objetivo de hidratación no penaliza', () => {
    const state = computeEnergy([at(-1, { hydration: 'no-goal' })], TODAY);
    expect(state.days[0].status).toBe('perfect');
  });

  it('la semana en curso no exige pesaje todavía', () => {
    const state = computeEnergy([at(-1, { weighedWeek: false, weekComplete: false })], TODAY);
    expect(state.days[0].status).toBe('perfect');
  });

  it('una semana cerrada sin pesaje deja el día en parcial', () => {
    const state = computeEnergy([at(-9, { weighedWeek: false, weekComplete: true })], TODAY);
    expect(state.days[0].status).toBe('partial');
  });
});
