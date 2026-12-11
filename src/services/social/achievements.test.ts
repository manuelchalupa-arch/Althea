import { describe, expect, it } from 'vitest';
import { buildAchievements, type AchievementStats } from './achievements';

const empty: AchievementStats = {
  sessions: 0,
  perfectDays: 0,
  energyPoints: 0,
  weighIns: 0,
  bestSessionVolumeKg: 0,
  e1rmBest: 0,
};

describe('buildAchievements', () => {
  it('desbloquea el primer paso con una sesión', () => {
    const list = buildAchievements({ ...empty, sessions: 1 });
    const first = list.find(item => item.id === 'first-step');
    expect(first?.unlocked).toBe(true);
    expect(first?.progress).toBe(1);
  });

  it('mantiene el progreso acotado entre 0 y 1', () => {
    const list = buildAchievements({ ...empty, sessions: 4 });
    const constancy = list.find(item => item.id === 'constancy-10');
    expect(constancy?.progress).toBeCloseTo(0.4);
    expect(constancy?.unlocked).toBe(false);
  });

  it('desbloquea impulso pleno con 3 puntos', () => {
    const list = buildAchievements({ ...empty, energyPoints: 3 });
    expect(list.find(item => item.id === 'full-impulse')?.unlocked).toBe(true);
  });

  it('no desbloquea carga sólida por debajo de 5.000 kg', () => {
    const list = buildAchievements({ ...empty, bestSessionVolumeKg: 4999 });
    expect(list.find(item => item.id === 'solid-load')?.unlocked).toBe(false);
  });
});
