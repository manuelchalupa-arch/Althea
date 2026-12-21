import { applyDownloadPolicy } from '@/services/firebase/sync';
import { db } from '@/services/storage/db';
import { exportJSON, generateImportPreview, importJSON } from '@/services/storage/exportImport';
import { cancelRestToday, markRestToday } from '@/services/streak/streakData';
import { processQueue } from '@/services/sync/engine';
import { pendingOps, type RemoteAdapter } from '@/services/sync/opQueue';
import { RESOURCE_REGISTRY, SYNC_TABLES, idFieldFor } from '@/services/sync/syncTables';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const UID = 'uid-streak-sync';

vi.mock('@/services/firebase/auth', () => ({
  currentUser: () => ({ uid: UID }),
}));

class FakeRemote implements RemoteAdapter {
  docs = new Map<string, Record<string, unknown>>();
  async upload(table: string, docId: string, data: Record<string, unknown>): Promise<void> {
    this.docs.set(`${table}/${docId}`, JSON.parse(JSON.stringify(data)));
  }
  get(table: string, docId: string): Record<string, unknown> | undefined {
    return this.docs.get(`${table}/${docId}`);
  }
}

const TODAY = '2026-12-11'; // viernes

function cycleWithRests(restsDow: number[]) {
  return {
    startDate: '2026-12-07',
    trainingDays: [{ n: 1, name: 'Full body' }],
    weekMap: [1, 1, 1, 1, 1, 1, 1].map((n, dow) => (restsDow.includes(dow) ? null : n)),
  };
}

async function seedBase() {
  await db.userProfile.put({
    id: 'me',
    displayName: 'Nico',
    cycle: cycleWithRests([3, 0]),
  } as never);
  await db.routineStore.put({
    id: 'r1',
    name: 'Push/Pull',
    updatedAt: '2026-12-01T10:00:00.000Z',
    dayExercises: { 1: [{ exId: 'press', name: 'Press', sets: 3, reps: 8, weight: 70 }] },
  } as never);
  await db.trainingSessions.put({
    id: 'ts-sync',
    sessionId: 'ts-sync',
    routineId: 'r1',
    calendarDate: '2026-12-07',
    sessionStatus: 'COMPLETED',
    updatedAt: '2026-12-07T10:00:00.000Z',
  } as never);
}

const marks = [
  {
    id: '2026-12-09',
    date: '2026-12-09',
    markedAt: '2026-12-09T09:00:00.000Z',
  },
  {
    id: '2026-12-10',
    date: '2026-12-10',
    markedAt: '2026-12-10T09:00:00.000Z',
    canceledAt: '2026-12-10T10:00:00.000Z',
  },
];

describe('racha v2 · sync, backup y export/import', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 11, 12, 0, 0));
    vi.stubEnv('VITE_FEATURE_STREAK_V2', '1');
    vi.clearAllMocks();
    await db.delete();
    await db.open();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('registra streakRestMarks como tabla personal, append-only, sin borrados e id=id', () => {
    expect(SYNC_TABLES).toContain('streakRestMarks');
    expect(idFieldFor('streakRestMarks')).toBe('id');
    const resource = RESOURCE_REGISTRY.find(item => item.table === 'streakRestMarks');
    expect(resource).toMatchObject({
      table: 'streakRestMarks',
      remoteCollection: 'streakRestMarks',
      classification: 'personal',
      requiresUid: true,
      appendOnly: true,
      deletions: 'none',
      restore: true,
      idField: 'id',
    });
  });

  it('marcar y cancelar encola una operación por id y la sube al remoto', async () => {
    await seedBase();
    const remote = new FakeRemote();

    await markRestToday();
    await vi.waitFor(async () => {
      const ops = await pendingOps(UID);
      expect(ops).toContainEqual(expect.objectContaining({ table: 'streakRestMarks', key: TODAY }));
    });
    await processQueue(UID, remote);
    const uploaded = remote.get('streakRestMarks', TODAY);
    expect(uploaded).toMatchObject({ id: TODAY, date: TODAY });
    expect(uploaded?.markedAt).toBeTruthy();
    expect(uploaded?.canceledAt).toBeUndefined();

    await cancelRestToday();
    await vi.waitFor(async () => {
      const ops = await pendingOps(UID);
      expect(ops).toContainEqual(expect.objectContaining({ table: 'streakRestMarks', key: TODAY }));
    });
    await processQueue(UID, remote);
    const canceledUpload = remote.get('streakRestMarks', TODAY);
    expect(canceledUpload).toMatchObject({ id: TODAY, date: TODAY });
    expect(canceledUpload?.canceledAt).toBeTruthy();
  });

  it('la política de descarga append-only agrega faltantes y nunca pisa filas existentes', async () => {
    const local = [
      {
        id: '2026-12-10',
        date: '2026-12-10',
        markedAt: '2026-12-10T09:00:00.000Z',
      },
    ];
    const byId = new Map(local.map(row => [row.id, row]));
    const result = applyDownloadPolicy(
      'streakRestMarks',
      [
        { ...local[0], canceledAt: '2026-12-10T10:00:00.000Z' },
        { id: '2026-12-11', date: '2026-12-11', markedAt: '2026-12-11T09:00:00.000Z' },
      ],
      byId
    );
    expect(result.toPut).toEqual([
      { id: '2026-12-11', date: '2026-12-11', markedAt: '2026-12-11T09:00:00.000Z' },
    ]);
    expect(result.conflicts).toEqual([
      { table: 'streakRestMarks', id: '2026-12-10', reason: 'history-preserved' },
    ]);
  });

  it('exporta streakRestMarks, restaura activas y canceladas, y rechaza conteos incorrectos', async () => {
    await seedBase();
    await db.streakRestMarks.bulkPut(marks);

    const blob = await exportJSON();
    const exported = JSON.parse(await blob.text());
    expect(exported.metadata.version).toBe(5);
    expect(exported.metadata.schemaVersion).toBe(29);
    expect(exported.metadata.tables).toContain('streakRestMarks');
    expect(exported.metadata.recordCounts.streakRestMarks).toBe(2);
    expect(exported.streakRestMarks).toEqual(marks);

    const file = new File([JSON.stringify(exported)], 'backup.json', {
      type: 'application/json',
    });
    const preview = await generateImportPreview(file);
    expect(preview.canImport).toBe(true);
    expect(preview.summary.streakRestMarks).toBe(2);

    // Restauración en dispositivo vacío: mismos datos, incluida la cancelación.
    await db.delete();
    await db.open();
    const result = await importJSON(file);
    expect(result.success, JSON.stringify(result.errors)).toBe(true);
    expect(result.imported.streakRestMarks).toBe(2);
    expect(await db.streakRestMarks.toArray()).toEqual(marks);
    expect(await db.userProfile.get('me')).toMatchObject({ displayName: 'Nico' });
    expect(await db.trainingSessions.get('ts-sync')).toMatchObject({ sessionStatus: 'COMPLETED' });

    const beforeInvalid = await db.streakRestMarks.toArray();
    const wrong = JSON.parse(JSON.stringify(exported));
    wrong.metadata.recordCounts.streakRestMarks += 1;
    const invalid = await importJSON(
      new File([JSON.stringify(wrong)], 'backup-malo.json', { type: 'application/json' })
    );
    expect(invalid.success).toBe(false);
    expect(invalid.errors.join(' ')).toContain('streakRestMarks');
    expect(await db.streakRestMarks.toArray()).toEqual(beforeInvalid);
  });

  it('acepta copias v5 anteriores sin streakRestMarks y conserva el resto de los datos', async () => {
    await seedBase();
    await db.streakRestMarks.bulkPut(marks);

    const exported = JSON.parse(await (await exportJSON()).text());
    const legacy = JSON.parse(JSON.stringify(exported));
    delete legacy.streakRestMarks;
    legacy.metadata.tables = legacy.metadata.tables.filter(
      (table: string) => table !== 'streakRestMarks'
    );
    delete legacy.metadata.recordCounts.streakRestMarks;

    await db.delete();
    await db.open();
    const result = await importJSON(
      new File([JSON.stringify(legacy)], 'backup-v5-viejo.json', { type: 'application/json' })
    );
    expect(result.success, JSON.stringify(result.errors)).toBe(true);
    expect(await db.streakRestMarks.count()).toBe(0);
    expect(await db.userProfile.get('me')).toMatchObject({ displayName: 'Nico' });
    expect(await db.routineStore.get('r1')).toMatchObject({ name: 'Push/Pull' });
    expect(await db.trainingSessions.get('ts-sync')).toMatchObject({ sessionStatus: 'COMPLETED' });
  });
});
