import {
  SCHEMA_VERSION,
  getBackupManifest,
  setBackupManifest,
  setRoutinesSummary,
  setTableSummary,
  verifyBackupComplete,
} from '@/services/firebase/backupManifest';
import { firebaseDb } from '@/services/firebase/config';
import { recordFirestoreOp } from '@/services/firebase/firestoreOps';
import { db } from '@/services/storage/db';
import { getAllRoutineRows } from '@/services/storage/routineStore';
import { SYNC_TABLES } from '@/services/sync/syncTables';
import { collection, getDocsFromServer } from 'firebase/firestore';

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
    existing.dirty === true ||
    // SYNC_TABLES creció (p. ej. 026): un manifiesto 'complete' viejo no cubre
    // las tablas nuevas y verifyBackupComplete quedaría en remoto N-1/N.
    existing.totalTables !== SYNC_TABLES.length;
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

  // Rutinas fuera de SYNC_TABLES: verificar contra el servidor que TODO id
  // local (incluidas versiones archivadas) está en meta/routines.
  let routinesOk = false;
  try {
    const metaSnap = await getDocsFromServer(collection(firebaseDb(), 'users', uid, 'meta'));
    const docR = metaSnap.docs.find(d => d.id === 'routines');
    const data = docR?.data() as { list?: unknown; activeId?: unknown } | undefined;
    const remoteList = (Array.isArray(data?.list) ? data.list : []).filter(
      (r: any) => typeof r?.id === 'string'
    );
    const remoteIds = new Set(remoteList.map((r: any) => String(r.id)));
    const localRows = await getAllRoutineRows();
    routinesOk = localRows.every(r => remoteIds.has(r.id));
    await setRoutinesSummary(uid, {
      count: remoteList.length,
      ids: [...remoteIds].sort(),
      activeId: typeof data?.activeId === 'string' ? data.activeId : null,
      status: routinesOk ? 'uploaded' : 'failed',
    });
  } catch {
    routinesOk = false;
    await setRoutinesSummary(uid, {
      count: 0,
      ids: [],
      activeId: null,
      status: 'failed',
    }).catch(() => {});
  }

  const ok =
    (result.uploadFailed?.length ?? 0) === 0 &&
    (result.downloadFailed?.length ?? 0) === 0 &&
    (result.deleteFailed?.length ?? 0) === 0 &&
    completedTables >= SYNC_TABLES.length &&
    routinesOk;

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
