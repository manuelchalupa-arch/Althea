import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  currentUser: vi.fn(),
  eligibility: vi.fn(),
  setDoc: vi.fn(),
  getCountFromServer: vi.fn(),
  getDocs: vi.fn(),
}));

vi.mock('@/services/firebase/auth', () => ({ currentUser: mocks.currentUser }));
vi.mock('@/services/firebase/config', () => ({
  isFirebaseConfigured: () => true,
  firebaseDb: () => ({ __db: true }),
}));
vi.mock('@/services/social/rankingEligibility', () => ({
  loadRankingEligibility: mocks.eligibility,
}));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, path: string) => ({ type: 'collection', path }),
  doc: (_db: unknown, path: string, id: string) => ({ type: 'doc', path, id }),
  setDoc: mocks.setDoc,
  query: (...parts: unknown[]) => ({ type: 'query', parts }),
  where: (field: string, op: string, value: unknown) => ({ type: 'where', field, op, value }),
  orderBy: (field: string, direction: string) => ({ type: 'orderBy', field, direction }),
  limit: (count: number) => ({ type: 'limit', count }),
  getCountFromServer: mocks.getCountFromServer,
  getDocs: mocks.getDocs,
}));

import {
  loadPublicRanking,
  parsePublicRow,
  positionFor,
  publishPublicRanking,
  readPublicRankingCache,
  savePublicRankingCache,
  sortPublicRows,
  type PublicRankingRow,
} from './publicRanking';

function row(overrides: Partial<PublicRankingRow> = {}): PublicRankingRow {
  return {
    uid: 'u1',
    name: 'Ana',
    initials: 'AN',
    progressIndex: 50,
    eligible: true,
    ...overrides,
  };
}

function countImplementation({ participants, above }: { participants: number; above: number }) {
  mocks.getCountFromServer.mockImplementation(
    async (target: { type: string; parts?: unknown[] }) => {
      const parts = target.type === 'query' ? (target.parts ?? []) : [target];
      const asksAbove = parts.some(
        part =>
          Boolean(part) &&
          typeof part === 'object' &&
          (part as { type?: string; field?: string }).type === 'where' &&
          (part as { field?: string }).field === 'progressIndex'
      );
      return { data: () => ({ count: asksAbove ? above : participants }) };
    }
  );
}

describe('parsePublicRow', () => {
  it('lee una ficha nueva válida con elegibilidad y racha', () => {
    expect(
      parsePublicRow({
        uid: 'u1',
        name: 'Ana',
        initials: 'AN',
        progressIndex: 73,
        eligible: true,
        streakDays: 12,
      })
    ).toEqual(row({ progressIndex: 73, eligible: true, streakDays: 12 }));
  });

  it('un documento viejo de 5 campos sigue siendo válido y cuenta como no elegible', () => {
    expect(parsePublicRow({ uid: 'u1', name: 'Ana', initials: 'AN', progressIndex: 73 })).toEqual(
      row({ progressIndex: 73, eligible: false })
    );
    expect(parsePublicRow({ uid: 'u1', progressIndex: 50, eligible: 'true' })?.eligible).toBe(
      false
    );
  });

  it('descarta fichas sin IP o sin uid', () => {
    expect(parsePublicRow({ uid: 'u1', name: 'Ana' })).toBeNull();
    expect(parsePublicRow({ name: 'Ana', progressIndex: 50 })).toBeNull();
    expect(parsePublicRow({ uid: 'u1', progressIndex: Number.NaN })).toBeNull();
  });

  it('acota el IP, la racha y pone valores por defecto', () => {
    expect(parsePublicRow({ uid: 'u1', progressIndex: 140 })).toEqual({
      uid: 'u1',
      name: 'Atleta',
      initials: 'AL',
      progressIndex: 100,
      eligible: false,
    });
    expect(parsePublicRow({ uid: 'u1', progressIndex: -5 })?.progressIndex).toBe(0);
    expect(
      parsePublicRow({ uid: 'u1', progressIndex: 50, eligible: true, streakDays: 5000 })?.streakDays
    ).toBe(999);
    expect(
      parsePublicRow({ uid: 'u1', progressIndex: 50, eligible: true, streakDays: -3 })?.streakDays
    ).toBe(0);
    expect(
      parsePublicRow({ uid: 'u1', progressIndex: 50, eligible: true, streakDays: '7' })?.streakDays
    ).toBeUndefined();
  });
});

describe('sortPublicRows y positionFor', () => {
  it('ordena por IP y desempata por nombre', () => {
    const rows = [
      row({ uid: 'b', name: 'Beto', progressIndex: 60 }),
      row({ uid: 'a', name: 'Ana', progressIndex: 80 }),
      row({ uid: 'c', name: 'Caro', progressIndex: 60 }),
    ];
    expect(sortPublicRows(rows).map(item => item.uid)).toEqual(['a', 'b', 'c']);
  });

  it('positionFor mantiene el cálculo base histórico', () => {
    expect(positionFor(0)).toBe(1);
    expect(positionFor(11)).toBe(12);
    expect(positionFor(-2)).toBe(1);
  });
});

describe('caché del ranking social', () => {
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
    expect(cached?.rows[0].eligible).toBe(true);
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

describe('publicRanking · publicación y lectura aditivas', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.currentUser.mockReturnValue({ uid: 'u1', displayName: 'Ana' } as never);
    mocks.eligibility.mockResolvedValue({
      eligible: true,
      reasons: [],
      streakDays: 14,
      hasActiveRoutine: true,
    });
    mocks.getDocs.mockResolvedValue({ docs: [] });
  });

  it('publica el payload clásico más eligible y streakDays acotados', async () => {
    await publishPublicRanking(72);

    expect(mocks.setDoc).toHaveBeenCalledTimes(1);
    const payload = mocks.setDoc.mock.calls[0][1] as Record<string, unknown>;
    expect(payload).toMatchObject({
      uid: 'u1',
      name: 'Ana',
      initials: 'A',
      progressIndex: 72,
      eligible: true,
      streakDays: 14,
    });
    expect(Object.keys(payload).sort()).toEqual([
      'eligible',
      'initials',
      'name',
      'progressIndex',
      'streakDays',
      'uid',
      'updatedAt',
    ]);
  });

  it('acepta estadísticas explícitas y acota la racha', async () => {
    await publishPublicRanking(120, { eligible: false, streakDays: 5000 });

    const payload = mocks.setDoc.mock.calls[0][1] as Record<string, unknown>;
    expect(payload).toMatchObject({ eligible: false, streakDays: 999, progressIndex: 100 });
    expect(mocks.eligibility).not.toHaveBeenCalled();
  });

  it('si no puede calcular elegibilidad publica el payload viejo de 5 campos compatible', async () => {
    mocks.eligibility.mockRejectedValue(new Error('sin db local'));
    await publishPublicRanking(50);

    const payload = mocks.setDoc.mock.calls[0][1] as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual([
      'initials',
      'name',
      'progressIndex',
      'uid',
      'updatedAt',
    ]);
  });

  it('loadPublicRanking filtra sólo elegibles, aplica desplazamiento de reserva y no expone total en la UI', async () => {
    mocks.getDocs.mockResolvedValue({
      docs: [
        {
          data: () => ({
            uid: 'a',
            name: 'Ana',
            initials: 'AN',
            progressIndex: 90,
            eligible: true,
          }),
        },
        { data: () => ({ uid: 'old', name: 'Viejo', initials: 'VI', progressIndex: 99 }) },
        {
          data: () => ({
            uid: 'b',
            name: 'Beto',
            initials: 'BE',
            progressIndex: 80,
            eligible: false,
          }),
        },
      ],
    });
    countImplementation({ participants: 42, above: 1 });

    const result = await loadPublicRanking(70);

    expect(result.rows.map(item => item.uid)).toEqual(['a']);
    expect(result.myPosition).toBe(22);
    expect(result.total).toBe(42);
    const queryParts = (mocks.getDocs.mock.calls[0][0] as { parts: unknown[] }).parts;
    expect(queryParts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'eligible', op: '==', value: true }),
      ])
    );
  });

  it('loadPublicRanking con 100+ participantes usa el puesto real entre elegibles', async () => {
    mocks.getDocs.mockResolvedValue({ docs: [] });
    countImplementation({ participants: 100, above: 4 });

    const result = await loadPublicRanking(70);

    expect(result.myPosition).toBe(5);
    expect(result.total).toBe(100);
  });

  it('loadPublicRanking no asigna puesto a un usuario no elegible', async () => {
    mocks.eligibility.mockResolvedValue({
      eligible: false,
      reasons: ['misses'],
      streakDays: 0,
      hasActiveRoutine: true,
    });
    mocks.getDocs.mockResolvedValue({ docs: [] });
    countImplementation({ participants: 150, above: 2 });

    const result = await loadPublicRanking(70);

    expect(result.myPosition).toBeNull();
    // Solo se consultó el conteo de participantes (reserva), nunca el de elegibles arriba.
    expect(mocks.getCountFromServer).toHaveBeenCalledTimes(1);
  });
});
