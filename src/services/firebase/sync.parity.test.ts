import { beforeEach, describe, expect, it, vi } from 'vitest';

// Firestore en memoria: simula el proyecto real para probar subida, descarga,
// manifiesto y restauración sin red ni emulador.
const fakeStore = new Map<string, Record<string, unknown>>();
let currentUid = 'uid-netlify';

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

function pathOf(ref: { path: string }): string {
  return ref.path;
}

function snapshot(colPath: string) {
  const prefix = colPath + '/';
  const rows = [...fakeStore.entries()]
    .filter(([path]) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
    .map(([path, data]) => ({
      id: path.slice(prefix.length),
      data: () => clone(data),
      ref: { path },
    }));
  return {
    docs: rows,
    size: rows.length,
    forEach: (cb: (d: { id: string; data: () => Record<string, unknown> }) => void) =>
      rows.forEach(d => cb({ id: d.id, data: d.data })),
  };
}

function applySet(
  ref: { path: string },
  data: Record<string, unknown>,
  options?: { merge?: boolean }
) {
  const path = pathOf(ref);
  const cur = fakeStore.get(path);
  fakeStore.set(path, options?.merge && cur ? { ...cur, ...clone(data) } : clone(data));
}

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...segments: string[]) => ({ path: segments.join('/') }),
  doc: (a: { path?: string }, ...rest: string[]) => {
    if (a && typeof a.path === 'string') {
      return { path: `${a.path}/${rest[0]}` };
    }
    return { path: rest.join('/') };
  },
  getDoc: async (ref: { path: string }) => {
    const data = fakeStore.get(ref.path);
    return {
      exists: () => data !== undefined,
      data: () => (data ? clone(data) : {}),
    };
  },
  getDocs: async (col: { path: string }) => snapshot(col.path),
  getDocsFromServer: async (col: { path: string }) => snapshot(col.path),
  setDoc: async (
    ref: { path: string },
    data: Record<string, unknown>,
    options?: { merge?: boolean }
  ) => applySet(ref, data, options),
  writeBatch: () => {
    const ops: Array<() => void> = [];
    return {
      set: (
        ref: { path: string },
        data: Record<string, unknown>,
        options?: { merge?: boolean }
      ) => {
        ops.push(() => applySet(ref, data, options));
      },
      delete: (ref: { path: string }) => {
        ops.push(() => fakeStore.delete(pathOf(ref)));
      },
      commit: async () => {
        ops.forEach(op => op());
      },
    };
  },
  deleteDoc: async (ref: { path: string }) => {
    fakeStore.delete(pathOf(ref));
  },
}));

vi.mock('@/services/firebase/config', () => ({
  firebaseDb: () => ({}),
  firebaseAuth: () => ({
    currentUser: { uid: currentUid, getIdToken: async () => 'token' },
  }),
}));

vi.mock('@/services/firebase/auth', () => ({
  currentUser: () => ({ uid: currentUid }),
  signOut: async () => {},
}));

import {
  addHydrationMl,
  completeBottle,
  getBottleConfigs,
  saveBottleConfigs,
} from '@/services/recovery/hydrationBottles';
import { createAccountSnapshot } from '@/services/storage/accountSnapshot';
import { clearUserDataOnAccountDelete } from '@/services/storage/accountWipe';
import { createCustomFood, updateCustomFood } from '@/services/storage/customFoodStore';
import { db } from '@/services/storage/db';
import { processQueue } from '@/services/sync/engine';
import { pendingOps, type RemoteAdapter } from '@/services/sync/opQueue';
import { SYNC_TABLES } from '@/services/sync/syncTables';
import { todayKey } from '@/utils/dates';
import { SCHEMA_VERSION, verifyBackupComplete } from './backupManifest';
import { bootstrapUserBackup } from './bootstrapUserBackup';
import { applyDownloadPolicy, autoRestore, restoreUserData } from './sync';

const UID = 'uid-netlify';
const today = todayKey();
const flush = () => new Promise(r => setTimeout(r, 60));

const bottleRows = [
  {
    id: 'bottle-1',
    name: 'Mi botella',
    capacityMl: 900,
    active: true,
    order: 1,
    color: '#2E6FE0',
    updatedAt: '2026-12-10T10:00:00.000Z',
  },
  {
    id: 'bottle-2',
    name: 'Botella 2',
    capacityMl: 1000,
    active: true,
    order: 2,
    color: '#0E9F6E',
    updatedAt: '2026-12-10T10:00:00.000Z',
  },
  {
    id: 'bottle-3',
    name: 'Botella 3',
    capacityMl: 1500,
    active: false,
    order: 3,
    color: '#8B5CF6',
    updatedAt: '2026-12-10T10:00:00.000Z',
  },
];

const customFood = {
  id: 'cf-1',
  name: 'Yogur de coco',
  basis: 'per100g',
  per100: { calories: 120, proteins: 2, carbs: 9, fats: 8 },
  entered: { calories: 120, proteins: 2, carbs: 9, fats: 8 },
  aliases: ['yogur de coco'],
  unit: 'g',
  source: 'manual',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-10T10:00:00.000Z',
};

async function seedNetlifyOriginData() {
  await db.userProfile.put({
    id: 'me',
    onboardingDone: true,
    displayName: 'Nico',
    weightKg: 80,
    updatedAt: '2026-12-10T10:00:00.000Z',
  } as never);
  await db.routineStore.bulkPut([
    {
      id: 'r1',
      name: 'Push/Pull',
      updatedAt: '2026-12-10T10:00:00.000Z',
      dayExercises: {
        1: [{ exId: 'press', name: 'Press banca', sets: 3, reps: 8, weight: 70 }],
      },
    },
    {
      id: 'meta:activeId',
      activeId: 'r1',
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    },
  ] as never);
  await db.trainingSessions.put({
    id: 'ts1',
    sessionId: 'ts1',
    routineId: 'r1',
    calendarDate: today,
    sessionStatus: 'COMPLETED',
    startedAt: `${today}T10:00:00.000Z`,
    endedAt: `${today}T10:40:00.000Z`,
    createdAt: `${today}T10:00:00.000Z`,
    updatedAt: `${today}T10:40:00.000Z`,
  } as never);
  await db.sessionExercises.put({
    sessionExerciseId: 'se1',
    sessionId: 'ts1',
    exerciseId: 'press',
    order: 0,
    completed: true,
    status: 'COMPLETED',
    createdAt: `${today}T10:00:00.000Z`,
    updatedAt: `${today}T10:00:00.000Z`,
  } as never);
  await db.setRecords.put({
    setRecordId: 'sr1',
    sessionId: 'ts1',
    sessionExerciseId: 'se1',
    exerciseId: 'press',
    order: 1,
    actualReps: 8,
    actualWeight: 75,
    status: 'COMPLETED',
    createdAt: `${today}T10:05:00.000Z`,
    updatedAt: `${today}T10:05:00.000Z`,
  } as never);
  await db.hydrationBottleLogs.put({
    id: 'hl-1',
    localDate: today,
    bottleId: 'bottle-1',
    amountMl: 900,
    time: `${today}T09:00:00.000Z`,
  } as never);
  await db.hydrationLogs.put({
    id: 'hl-1',
    localDate: today,
    amountMl: 900,
    time: `${today}T09:00:00.000Z`,
    isDemo: false,
  } as never);
  await db.hydrationBottles.bulkPut(bottleRows as never);
  await db.nutritionDiary.put({
    id: 'nd1',
    date: today,
    name: 'Pollo',
    mealType: 'almuerzo',
    servingLabel: '100g',
    amount: 100,
    unit: 'g',
    macros: { calories: 165, proteins: 31, carbs: 0, fats: 3.6 },
    addedAt: `${today}T13:00:00.000Z`,
  } as never);
  await db.customFoods.put(customFood as never);
  await db.streakRestMarks.put({
    id: '2026-12-09',
    date: '2026-12-09',
    markedAt: '2026-12-09T09:00:00.000Z',
  });
}

beforeEach(async () => {
  fakeStore.clear();
  currentUid = UID;
  localStorage.clear();
  vi.clearAllMocks();
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => true });
  await db.delete();
  await db.open();
});

describe('021 — paridad y migración sin pérdida', () => {
  it('migra todos los dominios de Netlify al bootstrap y los restaura en un dispositivo nuevo', async () => {
    await seedNetlifyOriginData();

    const boot = await bootstrapUserBackup(UID);
    expect(boot.ok, boot.reason).toBe(true);
    expect(fakeStore.has(`users/${UID}/trainingSessions/ts1`)).toBe(true);
    expect(fakeStore.has(`users/${UID}/sessionExercises/se1`)).toBe(true);
    expect(fakeStore.has(`users/${UID}/setRecords/sr1`)).toBe(true);
    expect(fakeStore.has(`users/${UID}/hydrationBottleLogs/hl-1`)).toBe(true);
    expect(fakeStore.has(`users/${UID}/hydrationLogs/hl-1`)).toBe(true);
    expect(fakeStore.has(`users/${UID}/hydrationBottles/bottle-1`)).toBe(true);
    expect(fakeStore.has(`users/${UID}/nutritionDiary/nd1`)).toBe(true);
    expect(fakeStore.has(`users/${UID}/customFoods/cf-1`)).toBe(true);
    expect(fakeStore.has(`users/${UID}/userProfile/me`)).toBe(true);
    expect(fakeStore.has(`users/${UID}/streakRestMarks/2026-12-09`)).toBe(true);
    const routinesRemote = fakeStore.get(`users/${UID}/meta/routines`) as {
      list: Array<{ id: string; name: string }>;
      activeId: string;
    };
    expect(routinesRemote.list.some(r => r.id === 'r1' && r.name === 'Push/Pull')).toBe(true);
    expect(routinesRemote.activeId).toBe('r1');
    const manifest = fakeStore.get(`users/${UID}/meta/backupManifest`) as {
      schemaVersion: number;
      status: string;
      routinesCount?: number;
      routinesIds?: string[];
      routinesActiveId?: string | null;
      routinesStatus?: string;
    };
    expect(manifest.schemaVersion).toBe(SCHEMA_VERSION);
    expect(manifest.status).toBe('complete');
    expect(manifest.routinesCount).toBe(1);
    expect(manifest.routinesIds).toEqual(['r1']);
    expect(manifest.routinesActiveId).toBe('r1');
    expect(manifest.routinesStatus).toBe('uploaded');
    expect((await verifyBackupComplete(UID)).complete).toBe(true);

    // Datos locales intactos tras subir.
    expect((await db.setRecords.get('sr1'))?.actualWeight).toBe(75);

    // Dispositivo nuevo (pages.dev): base local vacía, mismo UID.
    await db.delete();
    await db.open();
    const restored = await restoreUserData(UID);
    expect(restored.status).toBe('restored');
    expect(restored.downloaded).toBeGreaterThan(0);
    expect(restored.backupComplete).toBe(true);

    expect((await db.trainingSessions.get('ts1'))?.sessionStatus).toBe('COMPLETED');
    expect((await db.sessionExercises.get('se1'))?.exerciseId).toBe('press');
    expect((await db.setRecords.get('sr1'))?.actualWeight).toBe(75);
    expect((await db.hydrationBottleLogs.get('hl-1'))?.amountMl).toBe(900);
    expect((await db.hydrationLogs.get('hl-1'))?.amountMl).toBe(900);
    expect((await db.hydrationBottles.get('bottle-1'))?.name).toBe('Mi botella');
    expect((await db.hydrationBottles.get('bottle-1'))?.capacityMl).toBe(900);
    expect((await db.nutritionDiary.get('nd1'))?.macros.proteins).toBe(31);
    expect((await db.customFoods.get('cf-1'))?.per100.calories).toBe(120);
    expect(await db.streakRestMarks.get('2026-12-09')).toMatchObject({
      id: '2026-12-09',
      date: '2026-12-09',
      markedAt: '2026-12-09T09:00:00.000Z',
    });
    expect((await db.userProfile.get('me'))?.displayName).toBe('Nico');
    const restoredRoutine = (await db.routineStore.get('r1')) as
      | {
          dayExercises?: unknown;
        }
      | undefined;
    expect(restoredRoutine?.dayExercises).toEqual({
      1: [{ exId: 'press', name: 'Press banca', sets: 3, reps: 8, weight: 70 }],
    });
    const restoredMeta = (await db.routineStore.get('meta:activeId')) as
      | {
          activeId?: string;
        }
      | undefined;
    expect(restoredMeta?.activeId).toBe('r1');
  });

  it('autoRestore con throttle activo y manifiesto viejo sube igual los datos locales pendientes', async () => {
    fakeStore.set(`users/${UID}/meta/backupManifest`, {
      uid: UID,
      generation: 'old',
      schemaVersion: SCHEMA_VERSION - 1,
      status: 'complete',
      startedAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
      completedTables: 30,
      totalTables: 30,
      dirty: false,
    });
    localStorage.setItem(`althea:autoSync:${UID}`, String(Date.now()));
    await db.customFoods.put(customFood as never);
    await db.hydrationBottleLogs.put({
      id: 'hl-local',
      localDate: today,
      bottleId: 'bottle-1',
      amountMl: 750,
      time: `${today}T08:00:00.000Z`,
    } as never);
    await db.hydrationBottles.put(bottleRows[0] as never);

    const status = await autoRestore(UID, false);

    expect(status).toBe('restored');
    // El bootstrap corre en segundo plano cuando el restore está throttled.
    for (let i = 0; i < 100; i++) {
      const m = fakeStore.get(`users/${UID}/meta/backupManifest`) as
        { schemaVersion?: number; status?: string } | undefined;
      if (m?.schemaVersion === SCHEMA_VERSION && m?.status === 'complete') {
        break;
      }
      await new Promise(r => setTimeout(r, 20));
    }
    expect(fakeStore.has(`users/${UID}/customFoods/cf-1`)).toBe(true);
    expect(fakeStore.has(`users/${UID}/hydrationBottleLogs/hl-local`)).toBe(true);
    expect(fakeStore.has(`users/${UID}/hydrationBottles/bottle-1`)).toBe(true);
    const manifest = fakeStore.get(`users/${UID}/meta/backupManifest`) as {
      schemaVersion: number;
      status: string;
    };
    expect(manifest.schemaVersion).toBe(SCHEMA_VERSION);
    expect(manifest.status).toBe('complete');
  });

  it('un manifiesto complete con menos tablas que SYNC_TABLES vuelve a respaldar', async () => {
    const oldTotal = SYNC_TABLES.length - 1;
    fakeStore.set(`users/${UID}/meta/backupManifest`, {
      uid: UID,
      generation: 'old',
      schemaVersion: SCHEMA_VERSION,
      status: 'complete',
      startedAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
      completedTables: oldTotal,
      totalTables: oldTotal,
      dirty: false,
    });

    const boot = await bootstrapUserBackup(UID);
    expect(boot.ok, boot.reason).toBe(true);

    const manifest = fakeStore.get(`users/${UID}/meta/backupManifest`) as {
      generation: string;
      totalTables: number;
      status: string;
    };
    expect(manifest.generation).not.toBe('old');
    expect(manifest.totalTables).toBe(SYNC_TABLES.length);
    expect(manifest.status).toBe('complete');
    expect((await verifyBackupComplete(UID)).complete).toBe(true);
  });

  it('un manifiesto complete al día no re-corre el respaldo', async () => {
    fakeStore.set(`users/${UID}/meta/backupManifest`, {
      uid: UID,
      generation: 'same',
      schemaVersion: SCHEMA_VERSION,
      status: 'complete',
      startedAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
      completedTables: SYNC_TABLES.length,
      totalTables: SYNC_TABLES.length,
      dirty: false,
    });

    const boot = await bootstrapUserBackup(UID);
    expect(boot.ok).toBe(true);

    const manifest = fakeStore.get(`users/${UID}/meta/backupManifest`) as {
      generation: string;
    };
    expect(manifest.generation).toBe('same');
  });

  it('los defaults de botellas (fecha fija) no pisan una configuración remota real', async () => {
    await getBottleConfigs(); // siembra defaults locales con updatedAt antiguo
    expect((await db.hydrationBottles.get('bottle-1'))?.updatedAt).toBe('1970-01-01T00:00:00.000Z');
    fakeStore.set(`users/${UID}/hydrationBottles/bottle-1`, {
      id: 'bottle-1',
      name: 'Remota',
      capacityMl: 1200,
      active: true,
      order: 1,
      color: '#2E6FE0',
      updatedAt: '2026-12-10T10:00:00.000Z',
    });

    const boot = await bootstrapUserBackup(UID);
    expect(boot.ok, boot.reason).toBe(true);

    const remote = fakeStore.get(`users/${UID}/hydrationBottles/bottle-1`) as {
      name: string;
      capacityMl: number;
    };
    expect(remote.name).toBe('Remota');
    expect(remote.capacityMl).toBe(1200);
    const local = (await getBottleConfigs()).find(c => c.id === 'bottle-1');
    expect(local?.name).toBe('Remota');
    expect(local?.capacityMl).toBe(1200);
  });

  it('hidratación append-only y configuración/alimentos LWW por mismo id', () => {
    const localLog = new Map([['hl-1', { id: 'hl-1', amountMl: 900, time: 'local' }]]);
    const logPolicy = applyDownloadPolicy(
      'hydrationBottleLogs',
      [{ id: 'hl-1', amountMl: 100, time: 'remoto' }],
      localLog
    );
    expect(logPolicy.toPut).toHaveLength(0);
    expect(logPolicy.conflicts[0].reason).toBe('history-preserved');

    const localBottle = new Map([
      ['bottle-1', { id: 'bottle-1', capacityMl: 900, updatedAt: '2026-12-10T10:00:00.000Z' }],
    ]);
    const newerRemote = applyDownloadPolicy(
      'hydrationBottles',
      [{ id: 'bottle-1', capacityMl: 1200, updatedAt: '2026-12-11T10:00:00.000Z' }],
      localBottle
    );
    expect(newerRemote.toPut).toHaveLength(1);
    const olderRemote = applyDownloadPolicy(
      'hydrationBottles',
      [{ id: 'bottle-1', capacityMl: 1200, updatedAt: '2026-12-09T10:00:00.000Z' }],
      localBottle
    );
    expect(olderRemote.toPut).toHaveLength(0);
    expect(olderRemote.conflicts[0].reason).toBe('remote-older');

    const localFoods = new Map([
      ['cf-1', { id: 'cf-1', name: 'local', updatedAt: '2026-12-10T10:00:00.000Z' }],
    ]);
    const foodNewer = applyDownloadPolicy(
      'customFoods',
      [{ id: 'cf-2', name: 'remoto', updatedAt: '2026-12-01T10:00:00.000Z' }],
      localFoods
    );
    expect(foodNewer.toPut).toHaveLength(1);
  });

  it('encola hidratación, configuración de botellas y alimentos personalizados', async () => {
    await addHydrationMl(250);
    const cfg = await getBottleConfigs();
    await saveBottleConfigs(cfg.map(c => ({ ...c, capacityMl: 800 })));
    await completeBottle('bottle-1');
    const created = await createCustomFood({
      name: 'Pan casero',
      basis: 'per100g',
      calories: 260,
      proteins: 9,
      carbs: 48,
      fats: 4,
    });
    await updateCustomFood(created.id, {
      name: 'Pan casero',
      basis: 'per100g',
      calories: 270,
      proteins: 9,
      carbs: 48,
      fats: 4,
    });
    await flush();

    const ops = await pendingOps(UID);
    const tables = new Set(ops.map(o => o.table));
    expect(tables.has('hydrationBottleLogs')).toBe(true);
    expect(tables.has('hydrationLogs')).toBe(true);
    expect(tables.has('hydrationBottles')).toBe(true);
    expect(tables.has('customFoods')).toBe(true);
    const bottleOpKeys = ops
      .filter(o => o.table === 'hydrationBottles')
      .map(o => o.key)
      .sort();
    expect(bottleOpKeys).toEqual(['bottle-1', 'bottle-2', 'bottle-3']);
    expect(ops.filter(o => o.table === 'customFoods').map(o => o.key)).toEqual([created.id]);

    const uploads = new Map<string, Record<string, unknown>>();
    const remote: RemoteAdapter = {
      async upload(table, docId, data) {
        uploads.set(`${table}/${docId}`, data);
      },
    };
    await processQueue(UID, remote);
    const logDocs = [...uploads.keys()].filter(k => k.startsWith('hydrationBottleLogs/'));
    const legacyDocs = [...uploads.keys()].filter(k => k.startsWith('hydrationLogs/'));
    expect(logDocs.length).toBeGreaterThanOrEqual(2);
    expect(legacyDocs.length).toBeGreaterThanOrEqual(2);
    expect([...uploads.keys()].some(k => k === `customFoods/${created.id}`)).toBe(true);
    expect([...uploads.keys()].some(k => k === 'hydrationBottles/bottle-1')).toBe(true);
  });

  it('respalda versiones archivadas de rutinas y las verifica en el manifiesto', async () => {
    await seedNetlifyOriginData();
    await db.routineStore.put({
      id: 'r1-v1',
      name: 'Push/Pull',
      archived: true,
      version: 1,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-09T10:00:00.000Z',
      rotationDays: 30,
      cycle: {},
      dayExercises: { 1: [{ id: 'e0', exId: 'press', sets: 3, reps: 8, weight: 60 }] },
    } as never);

    const boot = await bootstrapUserBackup(UID);
    expect(boot.ok, boot.reason).toBe(true);

    const remote = fakeStore.get(`users/${UID}/meta/routines`) as { list: any[] };
    expect(remote.list.some(r => r.id === 'r1-v1' && r.archived === true)).toBe(true);
    const manifest = fakeStore.get(`users/${UID}/meta/backupManifest`) as {
      routinesIds?: string[];
      routinesCount?: number;
    };
    expect(manifest.routinesIds).toEqual(expect.arrayContaining(['r1', 'r1-v1']));
    expect(manifest.routinesCount).toBeGreaterThanOrEqual(2);
    expect((await verifyBackupComplete(UID)).complete).toBe(true);
  });

  it('el manifiesto NO está completo si falta una rutina declarada en meta/routines', async () => {
    await seedNetlifyOriginData();
    expect((await bootstrapUserBackup(UID)).ok).toBe(true);
    const path = `users/${UID}/meta/routines`;
    const remote = fakeStore.get(path) as { list: any[] };
    fakeStore.set(path, { ...remote, list: remote.list.filter(r => r.id !== 'r1') });

    const verify = await verifyBackupComplete(UID);
    expect(verify.complete).toBe(false);
    expect(verify.reason).toContain('rutina');
  });

  it('cambio de cuenta + retorno al mismo UID recupera la copia local y la vuelve a subir', async () => {
    await seedNetlifyOriginData();
    await createAccountSnapshot(UID);
    const wipe = await clearUserDataOnAccountDelete(globalThis.localStorage, {
      preserveSnapshots: true,
    });
    expect(wipe.dexieDeleted).toBe(true);
    fakeStore.clear(); // la nube no tiene nada para este UID

    const status = await autoRestore(UID, true);

    expect(status).toBe('restored');
    const routine = (await db.routineStore.get('r1')) as { dayExercises?: unknown } | undefined;
    expect(routine?.dayExercises).toEqual({
      1: [{ exId: 'press', name: 'Press banca', sets: 3, reps: 8, weight: 70 }],
    });
    const remote = fakeStore.get(`users/${UID}/meta/routines`) as {
      list: Array<{ id: string }>;
      activeId?: string;
    };
    expect(remote.list.some(r => r.id === 'r1')).toBe(true);
    expect(remote.activeId).toBe('r1');
    expect(fakeStore.has(`users/${UID}/userProfile/me`)).toBe(true);
    expect((await verifyBackupComplete(UID)).complete).toBe(true);
  });
});
