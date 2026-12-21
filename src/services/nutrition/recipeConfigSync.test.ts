import { applyDownloadPolicy } from '@/services/firebase/sync';
import { saveWeeklyPlan, type WeeklyPlan } from '@/services/nutrition/weeklyRecipes';
import { db } from '@/services/storage/db';
import { exportJSON, generateImportPreview, importJSON } from '@/services/storage/exportImport';
import { processQueue } from '@/services/sync/engine';
import { pendingOps, type RemoteAdapter } from '@/services/sync/opQueue';
import { RESOURCE_REGISTRY, SYNC_TABLES, idFieldFor } from '@/services/sync/syncTables';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// recipeConfig (planes y archivos del recetario): sync LWW por updatedAt,
// backup remoto y export/import opcional retrocompatible.

const UID = 'uid-recipe-sync';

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

function planOf(weekStart: string, createdAt: string): WeeklyPlan {
  return {
    weekStart,
    recipes: [],
    createdAt,
  } as unknown as WeeklyPlan;
}

describe('recetario · sync, backup y export/import de recipeConfig', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await db.delete();
    await db.open();
  });

  it('registra recipeConfig como tabla personal, con borrados y id=key', () => {
    expect(SYNC_TABLES).toContain('recipeConfig');
    expect(idFieldFor('recipeConfig')).toBe('key');
    const resource = RESOURCE_REGISTRY.find(item => item.table === 'recipeConfig');
    expect(resource).toMatchObject({
      table: 'recipeConfig',
      remoteCollection: 'recipeConfig',
      classification: 'personal',
      requiresUid: true,
      appendOnly: false,
      deletions: 'sync',
      restore: true,
      idField: 'key',
    });
  });

  it('guardar un plan encola por key (plan y archivo) y lo sube al remoto', async () => {
    await saveWeeklyPlan(planOf('2026-12-14', '2026-12-14T10:00:00.000Z'));
    // Re-guardar: archiva el anterior y encola también el archivo.
    await saveWeeklyPlan(planOf('2026-12-14', '2026-12-15T10:00:00.000Z'));

    await vi.waitFor(async () => {
      const ops = await pendingOps(UID);
      expect(ops).toContainEqual(
        expect.objectContaining({ table: 'recipeConfig', key: 'weeklyPlan:2026-12-14' })
      );
      expect(
        ops.some(op => op.table === 'recipeConfig' && op.key.startsWith('weeklyPlanArchive:'))
      ).toBe(true);
    });

    const remote = new FakeRemote();
    await processQueue(UID, remote);
    expect(remote.get('recipeConfig', 'weeklyPlan:2026-12-14')).toMatchObject({
      key: 'weeklyPlan:2026-12-14',
      updatedAt: '2026-12-15T10:00:00.000Z',
    });
    const archive = [...remote.docs.keys()].find(path =>
      path.startsWith('recipeConfig/weeklyPlanArchive:')
    );
    expect(archive).toBeTruthy();
    // Cero pérdida: el plan anterior quedó archivado localmente.
    expect(await db.recipeConfig.toArray()).toHaveLength(2);
  });

  it('la descarga es LWW por updatedAt: gana lo más nuevo, nunca se pisa lo local', () => {
    const localRow = {
      key: 'weeklyPlan:2026-12-14',
      value: { weekStart: '2026-12-14' },
      updatedAt: '2026-12-15T10:00:00.000Z',
    };
    const byKey = new Map([[localRow.key, localRow]]);

    const newer = applyDownloadPolicy(
      'recipeConfig',
      [{ ...localRow, updatedAt: '2026-12-16T10:00:00.000Z' }],
      byKey
    );
    expect(newer.toPut).toHaveLength(1);
    expect(newer.conflicts).toHaveLength(0);

    const older = applyDownloadPolicy(
      'recipeConfig',
      [{ ...localRow, updatedAt: '2026-12-14T10:00:00.000Z' }],
      byKey
    );
    expect(older.toPut).toHaveLength(0);
    expect(older.conflicts).toEqual([
      { table: 'recipeConfig', id: 'weeklyPlan:2026-12-14', reason: 'remote-older' },
    ]);
  });

  it('exporta recipeConfig, la restaura en dispositivo vacío y valida copias sin ella', async () => {
    await saveWeeklyPlan(planOf('2026-12-14', '2026-12-14T10:00:00.000Z'));
    const localRows = await db.recipeConfig.toArray();
    expect(localRows).toHaveLength(1);

    const exported = JSON.parse(await (await exportJSON()).text());
    expect(exported.metadata.tables).toContain('recipeConfig');
    expect(exported.metadata.recordCounts.recipeConfig).toBe(1);
    expect(exported.recipeConfig).toEqual(localRows);

    const file = new File([JSON.stringify(exported)], 'backup.json', {
      type: 'application/json',
    });
    const preview = await generateImportPreview(file);
    expect(preview.canImport).toBe(true);
    expect(preview.summary.recipeConfig).toBe(1);

    await db.delete();
    await db.open();
    const result = await importJSON(file);
    expect(result.success, JSON.stringify(result.errors)).toBe(true);
    expect(result.imported.recipeConfig).toBe(1);
    expect(await db.recipeConfig.toArray()).toEqual(localRows);

    // Copia v5 anterior sin recipeConfig: sigue siendo válida y no inventa filas.
    const legacy = JSON.parse(JSON.stringify(exported));
    delete legacy.recipeConfig;
    legacy.metadata.tables = legacy.metadata.tables.filter(
      (table: string) => table !== 'recipeConfig'
    );
    delete legacy.metadata.recordCounts.recipeConfig;

    await db.delete();
    await db.open();
    const legacyResult = await importJSON(
      new File([JSON.stringify(legacy)], 'backup-viejo.json', { type: 'application/json' })
    );
    expect(legacyResult.success, JSON.stringify(legacyResult.errors)).toBe(true);
    expect(await db.recipeConfig.count()).toBe(0);
  });
});
