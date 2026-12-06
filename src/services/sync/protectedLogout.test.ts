import { db } from '@/services/storage/db';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// P0-D + P0-C: cierre protegido. NO usa syncAll full-resend.
const processQueueMock = vi.fn(async (_uid?: string, _remote?: unknown) => ({
  done: [] as string[],
  failed: [] as { id: string; error: string }[],
  pending: 0,
  offline: false,
}));
const syncDeletesMock = vi.fn(async (..._a: unknown[]) => ({
  deleted: 0,
  deleteFailed: [] as string[],
}));
const pendingDeletesMock = vi.fn(async (..._a: unknown[]) => [] as unknown[]);
const bootstrapMock = vi.fn(async (..._a: unknown[]) => ({ ok: true }));
const verifyBackupMock = vi.fn(
  async (..._a: unknown[]): Promise<{ complete: boolean; reason?: string }> => ({ complete: true })
);
const waitAckMock = vi.fn(async (..._a: unknown[]) => {});

vi.mock('@/services/sync/engine', () => ({
  processQueue: (uid: string, remote: unknown) => processQueueMock(uid, remote),
}));
vi.mock('@/services/firebase/config', () => ({ firebaseDb: () => ({}) }));
vi.mock('@/services/firebase/waitForFirestoreServerAck', () => ({
  waitForFirestoreServerAck: (...a: unknown[]) => waitAckMock(...a),
}));
vi.mock('@/services/firebase/sync', () => ({
  firestoreRemote: () => ({ upload: async () => {} }),
  syncDeletes: (...a: unknown[]) => syncDeletesMock(...a),
  pendingDeletes: (...a: unknown[]) => pendingDeletesMock(...a),
}));
vi.mock('@/services/firebase/bootstrapUserBackup', () => ({
  bootstrapUserBackup: (...a: unknown[]) => bootstrapMock(...a),
}));
vi.mock('@/services/firebase/backupManifest', () => ({
  verifyBackupComplete: (...a: unknown[]) => verifyBackupMock(...a),
}));

import { syncBeforeLogout } from './protectedLogout';

const ORIGINAL_ONLINE = navigator.onLine;
function setOnline(v: boolean) {
  Object.defineProperty(navigator, 'onLine', { value: v, configurable: true });
}
async function clearQueue() {
  await db.syncQueue.clear();
}

describe('syncBeforeLogout — cierre protegido (sin syncAll full-resend)', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    setOnline(true);
    await clearQueue();
    processQueueMock.mockResolvedValue({ done: [], failed: [], pending: 0, offline: false });
    syncDeletesMock.mockResolvedValue({ deleted: 0, deleteFailed: [] });
    pendingDeletesMock.mockResolvedValue([]);
    bootstrapMock.mockResolvedValue({ ok: true });
    verifyBackupMock.mockResolvedValue({ complete: true });
    waitAckMock.mockResolvedValue(undefined);
  });
  afterEach(() => {
    setOnline(ORIGINAL_ONLINE);
  });

  it('sin conexión: bloquea', async () => {
    setOnline(false);
    const r = await syncBeforeLogout('uid-1');
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('offline');
    expect(processQueueMock).not.toHaveBeenCalled();
    expect(bootstrapMock).not.toHaveBeenCalled();
  });

  it('sin uid: bloquea', async () => {
    const r = await syncBeforeLogout('');
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('not_authenticated');
  });

  it('todo verificado: ok=true', async () => {
    const r = await syncBeforeLogout('uid-1');
    expect(r.ok).toBe(true);
    expect(r.pending).toBe(0);
    expect(r.failedOps).toBe(0);
    expect(r.deleteFailed ?? 0).toBe(0);
    expect(r.backupComplete).toBe(true);
  });

  it('respaldo inicial + drenar + borrados + reintentar + confirmación servidor + verificar', async () => {
    await syncBeforeLogout('uid-1');
    expect(bootstrapMock).toHaveBeenCalled(); // P0-C manifiesto
    expect(processQueueMock).toHaveBeenCalledTimes(2); // drenar + reintentar
    expect(syncDeletesMock).toHaveBeenCalled(); // P0-B borrados uid
    expect(waitAckMock).toHaveBeenCalled(); // waitForPendingWrites
    expect(verifyBackupMock).toHaveBeenCalled(); // manifiesto completo
  });

  it('operación pendiente/fallida restante: bloquea', async () => {
    await db.syncQueue.put({
      id: 'v2:uid-1:x:y',
      uid: 'uid-1',
      table: 'x',
      key: 'y',
      status: 'error',
      attempts: 1,
      createdAt: 'x',
      updatedAt: 'x',
    } as never);
    const r = await syncBeforeLogout('uid-1');
    expect(r.ok).toBe(false);
    expect(r.pending).toBeGreaterThan(0);
  });

  it('op sin UID (cuarentena/no propietario): bloquea', async () => {
    await db.syncQueue.put({
      id: 'x',
      table: 'x',
      key: 'y',
      status: 'pending',
      attempts: 0,
      createdAt: 'x',
      updatedAt: 'x',
    } as never);
    const r = await syncBeforeLogout('uid-1');
    expect(r.ok).toBe(false);
    expect(r.pending).toBeGreaterThan(0);
  });

  it('fallo procesar cola: bloquea', async () => {
    processQueueMock.mockResolvedValueOnce({
      done: [],
      failed: [{ id: 'x', error: 'down' }],
      pending: 1,
      offline: false,
    });
    const r = await syncBeforeLogout('uid-1');
    expect(r.ok).toBe(false);
    expect(r.failedOps).toBeGreaterThan(0);
  });

  it('fallo de escritura (bootstrap lanza): bloquea', async () => {
    bootstrapMock.mockRejectedValueOnce(new Error('Firebase no confirmó'));
    const r = await syncBeforeLogout('uid-1');
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('sync_error');
  });

  it('deleteFailed: bloquea', async () => {
    syncDeletesMock.mockResolvedValueOnce({ deleted: 0, deleteFailed: ['x/y'] });
    const r = await syncBeforeLogout('uid-1');
    expect(r.ok).toBe(false);
    expect(r.deleteFailed ?? 0).toBeGreaterThan(0);
  });

  it('pendingDeletes restante: bloquea', async () => {
    pendingDeletesMock.mockResolvedValueOnce([{ id: 1 }]);
    const r = await syncBeforeLogout('uid-1');
    expect(r.ok).toBe(false);
  });

  it('confirmación servidor (waitForPendingWrites) lanza: bloquea', async () => {
    waitAckMock.mockRejectedValueOnce(new Error('no se pudo confirmar'));
    const r = await syncBeforeLogout('uid-1');
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('sync_error');
  });

  it('manifiesto incompleto: bloquea', async () => {
    verifyBackupMock.mockResolvedValueOnce({ complete: false, reason: 'tablas 1/31' });
    const r = await syncBeforeLogout('uid-1');
    expect(r.ok).toBe(false);
    expect(r.backupComplete).toBe(false);
  });

  it('reintento tras fallo funciona', async () => {
    bootstrapMock.mockRejectedValueOnce(new Error('temporal'));
    expect((await syncBeforeLogout('uid-1')).ok).toBe(false);
    expect((await syncBeforeLogout('uid-1')).ok).toBe(true);
  });
});
