/**
 * H-1 — regresiones por la ruta real: writeMirror → saveResult → Dexie →
 * cola de sincronización → espejo remoto. Ningún test inyecta `revision` en un
 * objeto para simular lo que la implementación debería generar: las filas se
 * leen de Dexie después de escribirlas con `writeMirror()`.
 */
import { applyDownloadPolicy } from '@/services/firebase/sync';
import { db } from '@/services/storage/db';
import { processQueue } from '@/services/sync/engine';
import { pendingOps, type RemoteAdapter } from '@/services/sync/opQueue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newResult } from '../cfStore';
import { enqueueGroupResult, removeEntry, writeMirror } from './resultOutbox';
import type { CfGroupResult, CfGroupResultDetail } from './resultTypes';

class FakeRemote implements RemoteAdapter {
  docs = new Map<string, Record<string, unknown>>();
  async upload(table: string, docId: string, data: Record<string, unknown>): Promise<void> {
    this.docs.set(`${table}/${docId}`, JSON.parse(JSON.stringify(data)));
  }
}

const uid = 'u1';
vi.mock('@/services/firebase/auth', () => ({ currentUser: () => ({ uid }) }));
const rid = 'gr__g1__u1__2026-12-07__b-1-1000';
const base = {
  resultId: rid,
  groupId: 'g1',
  athleteId: uid,
  weekStart: '2026-12-07',
  programDate: '2026-12-07',
  dayIndex: 0,
  versionId: 'v1',
  versionNumber: 1,
  blockId: 'b-1-1000',
  resultType: 'wod' as const,
  wodName: 'WOD',
  format: 'FOR_TIME' as CfGroupResult['format'],
  status: 'completed' as const,
  level: 'rx' as const,
  createdAt: '2026-12-07T10:00:00.000Z',
  updatedAt: '2026-12-07T10:00:00.000Z',
  schemaVersion: 1,
};
const detail: CfGroupResultDetail = {
  resultId: rid,
  groupId: 'g1',
  athleteId: uid,
  programDate: '2026-12-07',
  blockId: 'b-1-1000',
  versionId: 'v1',
  versionNumber: 1,
  snapshot: { dayDate: '2026-12-07', dayKind: 'session', sessionTitle: 'Sesión' },
  createdAt: '2026-12-07T10:00:00.000Z',
};
const queue = (baseRevision: number, scoreText: string, timeSec: number) =>
  enqueueGroupResult({
    uid,
    payload: {
      ...base,
      scoreText,
      timeSec,
      revision: baseRevision + 1,
      operationId: `op_dev${baseRevision}1234`,
    },
    detail,
    baseRevision,
  });

// cfStore encola con un import dinámico no awaited: esperar a que el puntero
// exista antes de procesar la cola (la app real tiene el mismo comportamiento).
async function waitForOp(key: string): Promise<void> {
  for (let i = 0; i < 20; i++) {
    if ((await pendingOps(uid)).some(op => op.key === key)) {
      return;
    }
    await new Promise<void>(resolve => setTimeout(resolve, 5));
  }
  throw new Error(`operación de sincronización no encolada: ${key}`);
}

beforeEach(async () => {
  localStorage.clear();
  await db.delete();
  await db.open();
});

describe('H-1 — revisión persistida por writeMirror', () => {
  it('la revisión queda en Dexie y viaja al espejo users/{uid}/cfResults', async () => {
    const entry = queue(0, '7:32', 452);
    const mirror = await writeMirror(entry);

    const row = (await db.cfResults.get(rid)) as Record<string, unknown> | undefined;
    expect(row?.revision).toBe(1);
    expect(mirror?.revision).toBe(1);

    const remote = new FakeRemote();
    await waitForOp(rid);
    await processQueue(uid, remote);
    expect(remote.docs.get(`cfResults/${rid}`)).toMatchObject({ revision: 1, scoreText: '7:32' });
  });

  it('una corrección grupal eleva la revisión persistida y la del espejo remoto', async () => {
    await writeMirror(queue(0, '7:32', 452));
    const remote = new FakeRemote();
    await waitForOp(rid);
    await processQueue(uid, remote);
    expect(remote.docs.get(`cfResults/${rid}`)?.revision).toBe(1);

    // Otro dispositivo tiene su propia cola local para el mismo uid/resultado.
    removeEntry(uid, rid);
    const updated = await writeMirror(queue(1, '8:10', 490));
    expect(updated?.revision).toBe(2);
    expect(
      ((await db.cfResults.get(rid)) as unknown as Record<string, unknown> | undefined)?.revision
    ).toBe(2);

    await waitForOp(rid);
    await processQueue(uid, remote);
    expect(remote.docs.get(`cfResults/${rid}`)).toMatchObject({ revision: 2, scoreText: '8:10' });
  });

  it('un espejo antiguo no sobrescribe la revisión más nueva', async () => {
    await writeMirror(queue(0, '7:32', 452));
    const older = await db.cfResults.get(rid);
    removeEntry(uid, rid);
    await writeMirror(queue(1, '8:10', 490));
    const newer = await db.cfResults.get(rid);

    const adopta = applyDownloadPolicy('cfResults', [newer], new Map([[rid, older]]));
    expect(adopta.toPut).toHaveLength(1);
    expect(adopta.toPut[0].revision).toBe(2);

    const conserva = applyDownloadPolicy('cfResults', [older], new Map([[rid, newer]]));
    expect(conserva.toPut).toHaveLength(0);
    expect(conserva.conflicts).toMatchObject([{ id: rid, reason: 'remote-older' }]);
  });

  it('una fila gr__ antigua sin revision se trata como la más vieja', async () => {
    await writeMirror(queue(0, '7:32', 452));
    const legacy = { ...(await db.cfResults.get(rid)) } as Record<string, unknown>;
    delete legacy.revision;
    removeEntry(uid, rid);
    await writeMirror(queue(1, '8:10', 490));
    const newer = await db.cfResults.get(rid);

    expect(applyDownloadPolicy('cfResults', [newer], new Map([[rid, legacy]])).toPut).toHaveLength(
      1
    );
    expect(applyDownloadPolicy('cfResults', [legacy], new Map([[rid, newer]])).toPut).toHaveLength(
      0
    );
  });

  it('los resultados individuales con UUID siguen append-only y sin revision', async () => {
    const individual = await newResult({
      wodName: 'Individual',
      format: 'FOR_TIME',
      scoreText: '1:00',
    });
    expect(individual).not.toHaveProperty('revision');
    const { toPut, conflicts } = applyDownloadPolicy(
      'cfResults',
      [{ ...individual, scoreText: '9:99', updatedAt: '2026-12-08T10:00:00.000Z' }],
      new Map([[individual.id, individual]])
    );
    expect(toPut).toHaveLength(0);
    expect(conflicts).toMatchObject([{ reason: 'history-preserved' }]);
  });
});
