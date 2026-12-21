import { db } from '@/services/storage/db';
import { loadStreak } from '@/services/streak/streakData';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Dexie usa versión nativa = versión lógica × 10: una base v34 es 340 y v35 es 350.
 * Se crea una base v34 real con datos y se abre con el esquema actual para probar
 * que la migración v34 → v35 solo agrega `streakRestMarks` sin tocar lo existente.
 */
const RAW_V34 = 340;

const profile = {
  id: 'me',
  displayName: 'Nico',
  cycle: {
    startDate: '2026-01-01',
    trainingDays: [{ n: 1, name: 'Full body' }],
    weekMap: [1, 1, 1, null, 1, 1, null],
  },
  streakPauses: [{ start: '2026-02-01', end: '2026-02-03', createdAt: 'pausa-previa' }],
};

const routine = {
  id: 'r1',
  name: 'Push/Pull',
  updatedAt: '2026-11-01T10:00:00.000Z',
  dayExercises: { 1: [{ exId: 'press', name: 'Press', sets: 3, reps: 8, weight: 70 }] },
};

const activeMeta = {
  id: 'meta:activeId',
  activeId: 'r1',
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-01T10:00:00.000Z',
};

const session = {
  id: 'ts-v34',
  sessionId: 'ts-v34',
  calendarDate: '2026-12-10',
  sessionStatus: 'COMPLETED',
  updatedAt: '2026-12-10T10:00:00.000Z',
};

const recipe = {
  key: 'activeRecipes',
  value: ['pollo', 'arroz'],
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const seedRows: Record<string, unknown[]> = {
  userProfile: [profile],
  routineStore: [routine, activeMeta],
  trainingSessions: [session],
  recipeConfig: [recipe],
};

const STORES: Record<string, { keyPath: string }> = {
  userProfile: { keyPath: 'id' },
  routineStore: { keyPath: 'id' },
  trainingSessions: { keyPath: 'id' },
  recipeConfig: { keyPath: 'key' },
};

function openV34(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('trainPWA', RAW_V34);
    request.onupgradeneeded = () => {
      const raw = request.result;
      for (const [name, options] of Object.entries(STORES)) {
        if (!raw.objectStoreNames.contains(name)) {
          raw.createObjectStore(name, options);
        }
      }
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function seedV34(): Promise<void> {
  const raw = await openV34();
  await new Promise<void>((resolve, reject) => {
    const tx = raw.transaction(Object.keys(seedRows), 'readwrite');
    for (const [store, rows] of Object.entries(seedRows)) {
      const target = tx.objectStore(store);
      for (const row of rows) {
        target.put(row);
      }
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  raw.close();
}

async function snapshotAll() {
  return {
    userProfile: await db.userProfile.toArray(),
    routineStore: await db.routineStore.toArray(),
    trainingSessions: await db.trainingSessions.toArray(),
    recipeConfig: await db.recipeConfig.toArray(),
    streakRestMarks: await db.streakRestMarks.toArray(),
  };
}

describe('migración Dexie v34 → v35 (streakRestMarks)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('agrega solo streakRestMarks y conserva intactos datos, rutina, perfil y recetario', async () => {
    db.close();
    await db.delete();
    await seedV34();

    await db.open();

    expect(db.verno).toBe(35);
    expect(db.tables.map(table => table.name)).toContain('streakRestMarks');

    // Conteos y contenido previos, idénticos byte a byte (serialización estable).
    expect(await db.userProfile.get('me')).toEqual(profile);
    expect(await db.routineStore.get('r1')).toEqual(routine);
    expect(await db.routineStore.get('meta:activeId')).toEqual(activeMeta);
    expect(await db.trainingSessions.get('ts-v34')).toEqual(session);
    expect(await db.recipeConfig.get('activeRecipes')).toEqual(recipe);
    expect(await db.streakRestMarks.count()).toBe(0);

    const before = await snapshotAll();
    expect(before.userProfile).toHaveLength(1);
    expect(before.routineStore).toHaveLength(2);
    expect(before.trainingSessions).toHaveLength(1);
    expect(before.recipeConfig).toHaveLength(1);

    // La tabla nueva acepta filas y sobrevive a reabrir la base sin re-migrar.
    await db.streakRestMarks.put({
      id: '2026-12-11',
      date: '2026-12-11',
      markedAt: '2026-12-11T12:00:00.000Z',
    });
    db.close();
    await db.open();
    expect(db.verno).toBe(35);
    expect(await db.streakRestMarks.get('2026-12-11')).toMatchObject({
      id: '2026-12-11',
      date: '2026-12-11',
    });
    expect(await db.userProfile.get('me')).toEqual(profile);
    expect(await db.routineStore.get('r1')).toEqual(routine);
  });

  it('rollback funcional con VITE_FEATURE_STREAK_V2=0: calcula v1 sin mutar ni borrar datos', async () => {
    db.close();
    await db.delete();
    await seedV34();
    await db.open();

    await db.streakRestMarks.put({
      id: '2026-12-11',
      date: '2026-12-11',
      markedAt: '2026-12-11T12:00:00.000Z',
      canceledAt: '2026-12-11T13:00:00.000Z',
    });
    const before = await snapshotAll();

    vi.stubEnv('VITE_FEATURE_STREAK_V2', '0');
    const view = await loadStreak();
    expect(view.kind).toBe('active');
    if (view.kind !== 'active') return;
    expect(view.restQuota).toBeUndefined();
    expect(view.state.atRisk).toBeUndefined();

    const after = await snapshotAll();
    expect(after).toEqual(before);
    // La fila cancelada se conserva: nunca se borra en la migración ni en el rollback.
    expect(await db.streakRestMarks.count()).toBe(1);
  });
});
