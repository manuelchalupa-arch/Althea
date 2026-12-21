import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadRankingCardStatus, readRankingCardCache, saveRankingCardCache } from './rankingStatus';

vi.mock('@/services/firebase/auth', () => ({ currentUser: vi.fn() }));
vi.mock('@/services/firebase/config', () => ({
  isFirebaseConfigured: vi.fn(),
  firebaseDb: vi.fn(),
}));
vi.mock('./rankingEligibility', () => ({
  loadRankingEligibility: vi.fn(),
}));

// Firestore fake: distingue el conteo de participantes (collection directa)
// del conteo de elegibles por encima de mi IP (query con where progressIndex >).
const fsState = {
  fail: false,
  participants: 30,
  above: 5,
  topDocs: [] as Array<Record<string, unknown>>,
};

vi.mock('firebase/firestore', () => {
  const collection = (_db: unknown, name: string) => ({ kind: 'collection', name });
  const query = (...parts: unknown[]) => ({ kind: 'query', parts });
  const where = (field: string, op: string, value: unknown) => ({
    kind: 'where',
    field,
    op,
    value,
  });
  const orderBy = (field: string, dir?: string) => ({ kind: 'orderBy', field, dir });
  const limit = (n: number) => ({ kind: 'limit', n });
  const notCalled = () => {
    throw new Error('no usado en este test');
  };
  return {
    collection,
    query,
    where,
    orderBy,
    limit,
    doc: notCalled,
    setDoc: notCalled,
    getDoc: notCalled,
    writeBatch: notCalled,
    getCountFromServer: vi.fn(async (ref: { kind: string; parts?: unknown[] }) => {
      if (fsState.fail) {
        throw new Error('red caída');
      }
      if (ref.kind === 'collection') {
        return { data: () => ({ count: fsState.participants }) };
      }
      const hasAbove = (ref.parts ?? []).some(
        part =>
          typeof part === 'object' &&
          part !== null &&
          (part as { kind?: string; field?: string }).kind === 'where' &&
          (part as { field?: string }).field === 'progressIndex'
      );
      return { data: () => ({ count: hasAbove ? fsState.above : fsState.participants }) };
    }),
    getDocs: vi.fn(async () => ({ docs: fsState.topDocs.map(data => ({ data: () => data })) })),
  };
});

const { currentUser } = await import('@/services/firebase/auth');
const { isFirebaseConfigured } = await import('@/services/firebase/config');
const { loadRankingEligibility } = await import('./rankingEligibility');
const { getCountFromServer } = await import('firebase/firestore');

const UID = 'u1';

function eligibleLocal(overrides: Record<string, unknown> = {}) {
  return {
    eligible: true,
    reasons: [],
    streakDays: 42,
    hasActiveRoutine: true,
    ...overrides,
  };
}

function row(uid: string, ip: number, name = 'Atleta') {
  return {
    uid,
    name,
    initials: name.slice(0, 2).toUpperCase(),
    progressIndex: ip,
    eligible: true,
  };
}

describe('loadRankingCardStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    fsState.fail = false;
    fsState.participants = 30;
    fsState.above = 5;
    fsState.topDocs = [];
    vi.mocked(currentUser).mockReturnValue({ uid: UID } as never);
    vi.mocked(isFirebaseConfigured).mockReturnValue(true);
    vi.mocked(loadRankingEligibility).mockResolvedValue(eligibleLocal() as never);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('elegible con reserva activa: puesto desplazado y podio reservado', async () => {
    const status = await loadRankingCardStatus(60);
    expect(status.eligible).toBe(true);
    expect(status.reserved).toBe(true);
    expect(status.reservedCount).toBe(20);
    expect(status.position).toBe(5 + 1 + 20); // 26
    expect(status.podium).toBe('reserved');
    expect(status.podiumEntries).toEqual([]);
    expect(status.offline).toBe(false);
    // Nunca expone el total de participantes.
    expect(status).not.toHaveProperty('total');
    expect(JSON.stringify(status)).not.toMatch(/"total"/);
  });

  it('sin reserva (100+ participantes): puesto real y podio con elegibles reales', async () => {
    fsState.participants = 150;
    fsState.topDocs = [row('a', 90), row('b', 80), row('c', 70)];
    const status = await loadRankingCardStatus(60);
    expect(status.reserved).toBe(false);
    expect(status.reservedCount).toBe(0);
    expect(status.position).toBe(5 + 1);
    expect(status.podium).toBe('ready');
    expect(status.podiumEntries.map(item => item.uid)).toEqual(['a', 'b', 'c']);
  });

  it('sin reserva y menos de 3 elegibles el podio queda en construcción', async () => {
    fsState.participants = 120;
    fsState.topDocs = [row('a', 90), row('b', 80)];
    const status = await loadRankingCardStatus(60);
    expect(status.podium).toBe('building');
    expect(status.podiumEntries).toEqual([]);
  });

  it('no elegible: sin puesto y sin consulta de posición', async () => {
    vi.mocked(loadRankingEligibility).mockResolvedValue(
      eligibleLocal({ eligible: false, reasons: ['misses'], streakDays: 3 }) as never
    );
    const status = await loadRankingCardStatus(60);
    expect(status.eligible).toBe(false);
    expect(status.position).toBeNull();
    expect(status.reasons).toEqual(['misses']);
    // Solo el conteo de participantes; jamás el de "los que están arriba".
    expect(vi.mocked(getCountFromServer)).toHaveBeenCalledTimes(1);
  });

  it('sin IP no calcula puesto aunque sea elegible', async () => {
    const status = await loadRankingCardStatus(null);
    expect(status.eligible).toBe(true);
    expect(status.position).toBeNull();
  });

  it('error de red: devuelve la caché como último estado y no desbloquea la reserva por error', async () => {
    saveRankingCardCache(UID, {
      eligible: true,
      reasons: [],
      position: 26,
      reserved: true,
      podium: 'reserved',
      podiumEntries: [],
      updatedAt: '2026-12-10T00:00:00.000Z',
    });
    fsState.fail = true;
    const status = await loadRankingCardStatus(60);
    expect(status.offline).toBe(true);
    expect(status.hasCache).toBe(true);
    expect(status.position).toBe(26);
    expect(status.reserved).toBe(true);
  });

  it('error de red sin caché: reserva activa por defecto, sin inventar puesto', async () => {
    fsState.fail = true;
    const status = await loadRankingCardStatus(60);
    expect(status.offline).toBe(true);
    expect(status.hasCache).toBe(false);
    expect(status.position).toBeNull();
    expect(status.reserved).toBe(true);
    expect(status.podium).toBe('reserved');
  });

  it('sin Firebase configurado ni sesión usa el camino offline', async () => {
    vi.mocked(isFirebaseConfigured).mockReturnValue(false);
    const status = await loadRankingCardStatus(60);
    expect(status.offline).toBe(true);
    expect(status.position).toBeNull();
    expect(status.reserved).toBe(true);
  });

  it('la caché guardada no contiene totales y valida su payload', async () => {
    saveRankingCardCache(UID, {
      eligible: true,
      reasons: [],
      position: 21,
      reserved: true,
      podium: 'reserved',
      podiumEntries: [],
      updatedAt: '2026-12-10T00:00:00.000Z',
    });
    const raw = localStorage.getItem(`althea:rankingCard:${UID}`);
    expect(raw).toBeTruthy();
    expect(raw).not.toMatch(/"total"/);
    expect(readRankingCardCache(UID)?.position).toBe(21);

    localStorage.setItem('althea:rankingCard:otro', '{"eligible":"sí"}');
    expect(readRankingCardCache('otro')).toBeNull();
    expect(readRankingCardCache('inexistente')).toBeNull();
  });

  it('la caché descarta entradas de podio no elegibles', async () => {
    saveRankingCardCache(UID, {
      eligible: true,
      reasons: [],
      position: 21,
      reserved: false,
      podium: 'ready',
      podiumEntries: [
        row('a', 90),
        { uid: 'x', name: 'Zeta', initials: 'ZE', progressIndex: 10, eligible: false },
      ] as never,
      updatedAt: '2026-12-10T00:00:00.000Z',
    });
    const cached = readRankingCardCache(UID);
    expect(cached?.podiumEntries.map(item => item.uid)).toEqual(['a']);
  });
});
