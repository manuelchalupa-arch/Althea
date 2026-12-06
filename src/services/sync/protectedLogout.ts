import { waitForFirestoreServerAck } from '@/services/firebase/waitForFirestoreServerAck';
import { db } from '@/services/storage/db';

// Prioridad 0-D + P0-C — Cierre de sesión protegido. NO usa syncAll() full-resend.
// Reutiliza: processQueue + syncDeletes + waitForPendingWrites + manifiesto +
// bootstrapUserBackup (respaldo solo si falta/incompleto) + verificación final.
// NO oculta errores Firebase. NO inventa sincronización. NO llama signOut. NO borra.

export type LogoutBlockReason =
  'offline' | 'not_authenticated' | 'not_configured' | 'sync_error' | 'pending';

export interface LogoutSyncResult {
  ok: boolean;
  online: boolean;
  pending: number;
  failedOps: number;
  uploadFailed: number;
  downloadFailed: number;
  deleteFailed?: number;
  /** P0-C: manifiesto de respaldo verificado completo. */
  backupComplete?: boolean;
  reason?: LogoutBlockReason;
  message?: string;
}

function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}
function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e || 'error de sincronización');
}

async function remainingOps(uid: string): Promise<number> {
  try {
    const all = (await db.syncQueue.toArray()) as unknown as Array<{ uid?: string }>;
    const mine = all.filter(o => o && o.uid === uid).length;
    const unowned = all.filter(o => o && !o.uid).length;
    let legacy = 0;
    try {
      legacy = await db.table('legacySyncQueue').count();
    } catch {
      /* noop */
    }
    return mine + unowned + legacy;
  } catch {
    return -1;
  }
}

async function pendingDeletesCount(uid: string): Promise<number> {
  try {
    const { pendingDeletes } = await import('@/services/firebase/sync');
    return (await pendingDeletes(uid)).length;
  } catch {
    return -1;
  }
}

const base = {
  online: true,
  pending: 0,
  failedOps: 0,
  uploadFailed: 0,
  downloadFailed: 0,
  deleteFailed: 0,
  backupComplete: false,
};

/**
 * P0-D/P0-C: sincronizar + verificar ANTES de cerrar. NO syncAll full-resend.
 * No `signOut`. No borra. `ok=false` si cualquier paso no se puede verificar.
 */
export async function syncBeforeLogout(uid: string): Promise<LogoutSyncResult> {
  const online = isOnline();
  const b = { ...base, online };
  const blocked = (
    r: LogoutBlockReason,
    message?: string,
    extra: Partial<LogoutSyncResult> = {}
  ): LogoutSyncResult => ({ ...b, ok: false, reason: r, message, ...extra });

  if (!uid) {
    return blocked('not_authenticated', 'Sin usuario autenticado.', {
      pending: await remainingOps(uid),
    });
  }
  if (!online) {
    return blocked('offline', 'Sin conexión. Tus datos no están protegidos en Firebase.', {
      online: false,
      pending: await remainingOps(uid),
    });
  }

  const { processQueue } = await import('@/services/sync/engine');
  const { firestoreRemote, syncDeletes } = await import('@/services/firebase/sync');
  const remote = firestoreRemote(uid);

  let failedOps = 0;
  let deleteFailed = 0;

  // 1) P0-C respaldo: manifiesto; bootstrap SOLO si falta/incompleto. (no syncAll directo aquí)
  try {
    const { bootstrapUserBackup } = await import('@/services/firebase/bootstrapUserBackup');
    await bootstrapUserBackup(uid);
  } catch (e) {
    return blocked('sync_error', errMsg(e));
  }

  // 2) drenar cola persistente (idempotente, confirma antes de borrar op)
  try {
    const p = await processQueue(uid, remote);
    failedOps += p.failed.length;
  } catch (e) {
    return blocked('sync_error', errMsg(e));
  }

  // 3) borrados del uid (no reviven)
  try {
    const d = await syncDeletes(uid);
    deleteFailed += d.deleteFailed.length;
  } catch (e) {
    return blocked('sync_error', errMsg(e));
  }

  // 4) reintentar cola por si algo se encoló
  try {
    const p2 = await processQueue(uid, remote);
    failedOps += p2.failed.length;
  } catch (e) {
    return blocked('sync_error', errMsg(e));
  }

  // 5) confirmación de servidor Firestore (no solo caché local), tras drenar
  try {
    const { firebaseDb } = await import('@/services/firebase/config');
    await waitForFirestoreServerAck(firebaseDb(), 20_000);
  } catch (e) {
    return blocked('sync_error', errMsg(e));
  }

  // 6) verificación final
  const pending = await remainingOps(uid);
  const pendingDeletes = await pendingDeletesCount(uid);
  let backupComplete = false;
  try {
    const { verifyBackupComplete } = await import('@/services/firebase/backupManifest');
    backupComplete = (await verifyBackupComplete(uid)).complete;
  } catch {
    backupComplete = false;
  }

  const ok =
    pending === 0 &&
    pendingDeletes === 0 &&
    failedOps === 0 &&
    deleteFailed === 0 &&
    backupComplete;

  const res: LogoutSyncResult = { ...b, ok, pending, failedOps, deleteFailed, backupComplete };
  if (!ok) {
    return {
      ...res,
      reason: 'pending',
      message: 'No se pudo verificar que todo esté protegido en Firebase.',
    };
  }
  return res;
}
