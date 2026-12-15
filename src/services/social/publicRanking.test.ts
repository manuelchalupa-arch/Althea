import { describe, expect, it } from 'vitest';
import {
  parsePublicRow,
  positionFor,
  readPublicRankingCache,
  savePublicRankingCache,
  sortPublicRows,
  type PublicRankingRow,
} from './publicRanking';

function row(overrides: Partial<PublicRankingRow> = {}): PublicRankingRow {
  return { uid: 'u1', name: 'Ana', initials: 'AN', progressIndex: 50, ...overrides };
}

describe('parsePublicRow', () => {
  it('lee una ficha válida', () => {
    expect(parsePublicRow({ uid: 'u1', name: 'Ana', initials: 'AN', progressIndex: 73 })).toEqual(
      row({ progressIndex: 73 })
    );
  });

  it('descarta fichas sin IP o sin uid', () => {
    expect(parsePublicRow({ uid: 'u1', name: 'Ana' })).toBeNull();
    expect(parsePublicRow({ name: 'Ana', progressIndex: 50 })).toBeNull();
    expect(parsePublicRow({ uid: 'u1', progressIndex: Number.NaN })).toBeNull();
  });

  it('acota el IP y pone valores por defecto', () => {
    expect(parsePublicRow({ uid: 'u1', progressIndex: 140 })).toEqual({
      uid: 'u1',
      name: 'Atleta',
      initials: 'AL',
      progressIndex: 100,
    });
    expect(parsePublicRow({ uid: 'u1', progressIndex: -5 })?.progressIndex).toBe(0);
  });
});

describe('sortPublicRows', () => {
  it('ordena por IP y desempata por nombre', () => {
    const rows = [
      row({ uid: 'b', name: 'Beto', progressIndex: 60 }),
      row({ uid: 'a', name: 'Ana', progressIndex: 80 }),
      row({ uid: 'c', name: 'Caro', progressIndex: 60 }),
    ];
    expect(sortPublicRows(rows).map(item => item.uid)).toEqual(['a', 'b', 'c']);
  });
});

describe('positionFor', () => {
  it('suma uno a quienes están estrictamente arriba', () => {
    expect(positionFor(0)).toBe(1);
    expect(positionFor(11)).toBe(12);
    expect(positionFor(-2)).toBe(1);
  });
});

describe('caché del ranking', () => {
  it('guarda y lee el último ranking de esa cuenta', () => {
    savePublicRankingCache('cache-1', {
      rows: [row({ progressIndex: 70 })],
      myPosition: 3,
      total: 10,
      updatedAt: '2026-12-14T00:00:00.000Z',
    });
    const cached = readPublicRankingCache('cache-1');
    expect(cached?.myPosition).toBe(3);
    expect(cached?.total).toBe(10);
    expect(cached?.rows[0].progressIndex).toBe(70);
  });

  it('no mezcla la caché de otra cuenta', () => {
    savePublicRankingCache('cache-2', {
      rows: [],
      myPosition: 1,
      total: 1,
      updatedAt: '',
    });
    expect(readPublicRankingCache('cache-3')).toBeNull();
  });
});
