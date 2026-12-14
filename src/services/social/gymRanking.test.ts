import { describe, expect, it } from 'vitest';
import { parseGymEntry, sortGymEntries } from './gymRanking';

function entry(overrides: Record<string, unknown>) {
  return {
    uid: 'u',
    name: 'Atleta',
    initials: 'AL',
    weekStart: '2026-12-07',
    sessions: 0,
    weekVolumeKg: 0,
    avgDensity: 0,
    energyPoints: 0,
    perfectDays: 0,
    e1rmBest: 0,
    updatedAt: '2026-12-12T00:00:00.000Z',
    ...overrides,
  };
}

describe('parseGymEntry', () => {
  it('una entrada vieja sin IP se lee como null y conserva sus números', () => {
    const parsed = parseGymEntry(entry({ uid: 'old', weekVolumeKg: 9000 }));
    expect(parsed.progressIndex).toBeNull();
    expect(parsed.weekVolumeKg).toBe(9000);
    expect(parsed.name).toBe('Atleta');
  });

  it('limita el IP al rango 0-100 y descarta valores no numéricos', () => {
    expect(parseGymEntry(entry({ progressIndex: 140 })).progressIndex).toBe(100);
    expect(parseGymEntry(entry({ progressIndex: -3 })).progressIndex).toBe(0);
    expect(parseGymEntry(entry({ progressIndex: Number.NaN })).progressIndex).toBeNull();
  });
});

describe('sortGymEntries', () => {
  it('ordena por IP y deja las entradas sin IP al final', () => {
    const rows = [
      parseGymEntry(entry({ uid: 'sin', name: 'Sin IP' })),
      parseGymEntry(entry({ uid: 'alto', name: 'Alto', progressIndex: 76 })),
      parseGymEntry(entry({ uid: 'bajo', name: 'Bajo', progressIndex: 54 })),
    ];
    expect(sortGymEntries(rows).map(row => row.uid)).toEqual(['alto', 'bajo', 'sin']);
  });

  it('desempata por sesiones y luego por nombre', () => {
    const rows = [
      parseGymEntry(entry({ uid: 'b', name: 'Bruno', progressIndex: 60 })),
      parseGymEntry(entry({ uid: 'c', name: 'Carla', progressIndex: 60 })),
      parseGymEntry(entry({ uid: 'a', name: 'Ana', progressIndex: 60, sessions: 5 })),
    ];
    expect(sortGymEntries(rows).map(row => row.uid)).toEqual(['a', 'b', 'c']);
  });

  it('no muta el arreglo original', () => {
    const rows = [
      parseGymEntry(entry({ uid: 'x', progressIndex: 10 })),
      parseGymEntry(entry({ uid: 'y', progressIndex: 90 })),
    ];
    sortGymEntries(rows);
    expect(rows[0].uid).toBe('x');
  });
});
