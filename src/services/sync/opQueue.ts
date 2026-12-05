import { db } from '@/services/storage/db';

// Cola de operaciones de sincronización (FASE 8 + P0-B) sobre la tabla Dexie
// `syncQueue`. Punteros (tabla + clave), no snapshots: el motor lee la fila
// actual al sincronizar. AHORA cada operación pertenece obligatoriamente a un UID.
//
// - id determinista `v2:{uid}:{table}:{key}` → reencolar no duplica;
// - AISLAMIENTO: pendingOps/processQueue filtran por UID; A nunca sube por B;
// - una operación solo se elimina tras éxito confirmado;
// - fallos quedan recuperables (attempts + error) y sobreviven al reload.
// - las operaciones antiguas sin UID van a `legacySyncQueue` (cuarentena; no
//   se auto-asignan al usuario actual; no se borran).
export type SyncOpStatus = 'pending' | 'syncing' | 'error';

export interface SyncOp {
  id: string;
  /** P0-B: propietario obligatorio. Operaciones sin uid no se procesan. */
  uid: string;
  table: string;
  key: string;
  status: SyncOpStatus;
  attempts: number;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export const MAX_ATTEMPTS = 10;

// Destino remoto. La implementación real es Firestore; tests inyectan fake. Solo transporte.
export interface RemoteAdapter {
  upload(table: string, docId: string, data: Record<string, unknown>): Promise<void>;
}

export const LEGACY_SYNC_QUEUE = 'legacySyncQueue';

export function opIdFor(uid: string, table: string, key: string): string {
  if (!uid || !table || !key) {
    throw new Error('Identidad incompleta para operación de sincronización');
  }
  return ['v2', encodeURIComponent(uid), encodeURIComponent(table), encodeURIComponent(key)].join(
    ':'
  );
}

// Encola (idempotente). P0-B: UID obligatorio. Si no se puede encolar,
// NO se oculta: se propaga un error recuperable (lo local ya está guardado).
export async function enqueueOp(uid: string, table: string, key: string): Promise<void> {
  const id = opIdFor(uid, table, key); // lanza si falta identidad
  const now = new Date().toISOString();
  const existing = (await db.syncQueue.get(id).catch(() => null)) as unknown as SyncOp | null;
  if (existing) {
    // Si estaba en vuelo, vuelve a pendiente con payload fresco al procesar.
    if (existing.status === 'syncing') {
      await db.syncQueue.update(id, { status: 'pending', updatedAt: now } as never).catch(() => {});
    }
    return;
  }
  await db.syncQueue.put({
    id,
    uid,
    table,
    key,
    status: 'pending',
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  } as never);
}

export async function pendingOps(uid: string, limit = 200): Promise<SyncOp[]> {
  const all = (await db.syncQueue.toArray().catch(() => [])) as unknown as SyncOp[];
  return all
    .filter(
      o =>
        o &&
        o.uid === uid &&
        (o.status === 'pending' || (o.status === 'error' && o.attempts < MAX_ATTEMPTS))
    )
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
    .slice(0, limit);
}

export async function pendingCount(uid?: string): Promise<number> {
  const all = (await db.syncQueue.toArray().catch(() => [])) as unknown as SyncOp[];
  return all.filter(
    o =>
      o &&
      (o.status === 'pending' || (o.status === 'error' && o.attempts < MAX_ATTEMPTS)) &&
      (uid === undefined || o.uid === uid)
  ).length;
}

export async function errorCount(uid?: string): Promise<number> {
  const all = (await db.syncQueue.toArray().catch(() => [])) as unknown as SyncOp[];
  return all.filter(o => o && o.status === 'error' && (uid === undefined || o.uid === uid)).length;
}

export async function markSyncing(id: string): Promise<void> {
  await db.syncQueue
    .update(id, { status: 'syncing', updatedAt: new Date().toISOString() } as never)
    .catch(() => {});
}

// Elimina solo si nadie la reencoló mientras se procesaba (updatedAt igual).
export async function markDoneIfUnchanged(id: string, updatedAtAtRead: string): Promise<void> {
  try {
    const cur = (await db.syncQueue.get(id).catch(() => null)) as unknown as SyncOp | null;
    if (cur && cur.updatedAt === updatedAtAtRead) {
      await db.syncQueue.delete(id);
    }
  } catch {
    /* noop */
  }
}

export async function markError(id: string, message: string): Promise<void> {
  try {
    const cur = (await db.syncQueue.get(id).catch(() => null)) as unknown as SyncOp | null;
    if (!cur) {
      return;
    }
    await db.syncQueue.update(id, {
      status: 'error',
      attempts: (cur.attempts || 0) + 1,
      error: String(message || 'error').slice(0, 300),
      updatedAt: new Date().toISOString(),
    } as never);
  } catch {
    /* noop */
  }
}

export async function clearDoneOps(): Promise<void> {
  // Las done se eliminan al confirmar; higiene ante restos.
  try {
    const all = (await db.syncQueue.toArray().catch(() => [])) as unknown as SyncOp[];
    const stale = all.filter(
      o => o && o.status !== 'pending' && o.status !== 'syncing' && o.status !== 'error'
    );
    for (const o of stale) {
      await db.syncQueue.delete(o.id).catch(() => {});
    }
  } catch {
    /* noop */
  }
}

// Conveniencia: resolver el UID de la sesión actual. P0-B exige uid; si no hay
// usuario autenticado, NO se encola operación (no se puede atribuir datos).
export async function enqueueForCurrentUser(table: string, key: string): Promise<void> {
  const { currentUser } = await import('@/services/firebase/auth').catch(() => ({
    currentUser: () => null,
  }));
  const uid = currentUser()?.uid;
  if (!uid) {
    throw new Error('Sin UID autenticado: no se puede encolar operación de sincronización');
  }
  await enqueueOp(uid, table, key);
}

/** P0-D: operaciones restantes de ESTE uid (pendiente/syncing/error). */
export async function remainingOps(uid: string): Promise<number> {
  try {
    const all = (await db.syncQueue.toArray()) as unknown as SyncOp[];
    return all.filter(o => o && o.uid === uid).length;
  } catch {
    return -1;
  } // no se pudo verificar → no se considera 0
}
