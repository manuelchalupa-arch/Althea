import {
  SCHEMA_VERSION,
  getBackupManifest,
  setBackupManifest,
  setTableSummary,
  verifyBackupComplete,
} from '@/services/firebase/backupManifest';
import { recordFirestoreOp } from '@/services/firebase/firestoreOps';
import { db } from '@/services/storage/db';
import { SYNC_TABLES } from '@/services/sync/syncTables';

// P0-C — Respaldo inicial. `bootstrapUserBackup(uid)` corre una sincronización
// completa SOLO cuando corresponde (sin manifiesto / incompleto / esquema
// distinto / recuperación). Luego la sincronización es incremental (processQueue).
// No declara `complete` sin confirmar todas las tablas. No pisa historial.

export async function bootstrapUserBackup(uid: string): Promise<{ ok: boolean; reason?: string }> {
  if (!uid) {
    return { ok: false, reason: 'UID obligatorio' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, reason: 'offline' };
  }

  const existing = await getBackupManifest(uid);
  // ¿corresponde respaldo completo?
  const needsBootstrap =
    !existing ||
    existing.status !== 'complete' ||
    existing.schemaVersion !== SCHEMA_VERSION ||
    existing.dirty === true;
  if (!needsBootstrap) {
    return { ok: true };
  }

  const { syncAll } = await import('@/services/firebase/sync');
  recordFirestoreOp({ kind: 'bootstrap', uid });
  const generation = `${Date.now()}`;
  await setBackupManifest(uid, {
    generation,
    schemaVersion: SCHEMA_VERSION,
    status: 'uploading',
    startedAt: new Date().toISOString(),
    completedTables: 0,
  });

  // Reconciliar datos remotos antiguos sin manifiesto: syncAll descarga + no
  // sobrescribe append-only ni remotos más nuevos (applyDownloadPolicy) antes de subir.
  const result = await syncAll(uid);

  let completedTables = 0;
  for (const table of SYNC_TABLES) {
    const count = await db
      .table(table)
      .count()
      .catch(() => 0);
    const failed = result.uploadFailed?.includes(table) || result.downloadFailed?.includes(table);
    await setTableSummary(uid, {
      table,
      count,
      status: failed ? 'failed' : 'uploaded',
      generation,
      updatedAt: new Date().toISOString(),
    });
    if (!failed) {
      completedTables++;
    }
  }

  const ok =
    (result.uploadFailed?.length ?? 0) === 0 &&
    (result.downloadFailed?.length ?? 0) === 0 &&
    (result.deleteFailed?.length ?? 0) === 0 &&
    completedTables >= SYNC_TABLES.length;

  await setBackupManifest(uid, {
    status: ok ? 'complete' : 'incomplete',
    completedTables,
    completedAt: ok ? new Date().toISOString() : undefined,
    dirty: !ok,
  });

  const verify = await verifyBackupComplete(uid);
  return ok && verify.complete
    ? { ok: true }
    : { ok: false, reason: verify.reason || 'incomplete' };
}

/** P0-C/P0-D: verificar antes de cerrar. */
export async function isBackupComplete(uid: string): Promise<boolean> {
  return (await verifyBackupComplete(uid)).complete;
}
