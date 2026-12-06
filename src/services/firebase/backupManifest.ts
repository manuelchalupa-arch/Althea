import { firebaseDb } from '@/services/firebase/config';
import { recordFirestoreOp } from '@/services/firebase/firestoreOps';
import { SYNC_TABLES } from '@/services/sync/syncTables';
import { collection, doc, getDoc, getDocsFromServer, setDoc } from 'firebase/firestore';

// P0-C — Manifiesto remoto por UID. NO guarda todos los ids en un solo doc
// (límites Firestore): el manifiesto tiene contadores; el detalle por tabla va
// en documentos independientes. Generación para reanudar respaldo interrumpido.

export const SCHEMA_VERSION = 30;

export type BackupStatus = 'initializing' | 'uploading' | 'complete' | 'incomplete' | 'failed';

export interface UserBackupManifest {
  uid: string;
  generation: string;
  schemaVersion: number;
  status: BackupStatus;
  startedAt: string;
  completedAt?: string;
  updatedAt: string;
  totalTables: number;
  completedTables: number;
  /** última sincronización COMPLETA exitosa (por UID; no se marca con errores). */
  lastSyncAt?: string;
  /** hay cambios pendientes no respaldados → no 'complete'. */
  dirty?: boolean;
}

export interface BackupTableSummary {
  table: string;
  count: number;
  status: 'pending' | 'uploaded' | 'failed';
  generation: string;
  updatedAt: string;
}

const manifestRef = (uid: string) => doc(firebaseDb(), 'users', uid, 'meta', 'backupManifest');
const tableRef = (uid: string, table: string) =>
  doc(firebaseDb(), 'users', uid, 'backupManifests', table);

export async function getBackupManifest(uid: string): Promise<UserBackupManifest | null> {
  try {
    const snap = await getDoc(manifestRef(uid));
    return snap.exists() ? (snap.data() as UserBackupManifest) : null;
  } catch {
    return null;
  }
}

export async function setBackupManifest(
  uid: string,
  patch: Partial<UserBackupManifest>
): Promise<void> {
  const existing = await getBackupManifest(uid);
  const base: UserBackupManifest = existing ?? {
    uid,
    generation: '',
    schemaVersion: SCHEMA_VERSION,
    status: 'initializing',
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    totalTables: SYNC_TABLES.length,
    completedTables: 0,
  };
  const next: UserBackupManifest = {
    ...base,
    ...patch,
    uid,
    updatedAt: new Date().toISOString(),
    totalTables: SYNC_TABLES.length,
  };
  await setDoc(manifestRef(uid), JSON.parse(JSON.stringify(next)), { merge: true });
  recordFirestoreOp({ kind: 'write', table: 'meta/backupManifest', uid });
}

export async function setTableSummary(uid: string, summary: BackupTableSummary): Promise<void> {
  await setDoc(tableRef(uid, summary.table), JSON.parse(JSON.stringify(summary)), { merge: true });
  recordFirestoreOp({ kind: 'write', table: 'backupManifests', docId: summary.table, uid });
}

export async function getTableSummary(
  uid: string,
  table: string
): Promise<BackupTableSummary | null> {
  try {
    const s = await getDoc(tableRef(uid, table));
    return s.exists() ? (s.data() as BackupTableSummary) : null;
  } catch {
    return null;
  }
}

/** Verifica manifiesto: complete + schema + sin dirty + todas las tablas 'uploaded'. */
export async function verifyBackupComplete(
  uid: string
): Promise<{ complete: boolean; reason?: string }> {
  const m = await getBackupManifest(uid);
  if (!m) {
    return { complete: false, reason: 'sin manifiesto' };
  }
  if (m.schemaVersion !== SCHEMA_VERSION) {
    return { complete: false, reason: 'esquema distinto' };
  }
  if (m.status !== 'complete') {
    return { complete: false, reason: `status=${m.status}` };
  }
  if (m.dirty) {
    return { complete: false, reason: 'dirty' };
  }
  if (m.completedTables < m.totalTables) {
    return { complete: false, reason: `tablas ${m.completedTables}/${m.totalTables}` };
  }
  // chequeo de conjunto de tablas remotas desde servidor (no caché)
  try {
    const meta = await getDocsFromServer(collection(firebaseDb(), 'users', uid, 'backupManifests'));
    const uploaded = meta.docs.filter(
      d => (d.data() as BackupTableSummary).status === 'uploaded'
    ).length;
    if (uploaded < SYNC_TABLES.length) {
      return { complete: false, reason: `remoto ${uploaded}/${SYNC_TABLES.length}` };
    }
  } catch (e) {
    return { complete: false, reason: 'no se pudo verificar remoto' };
  }
  return { complete: true };
}

export const RESTORE_KEY_PREFIX = 'althea:restored:';
export type RestoreStatus = 'restored' | 'new-account' | 'offline' | 'incomplete' | 'failed';
