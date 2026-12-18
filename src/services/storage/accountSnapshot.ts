import { isUserDataKey } from './accountWipe';
import { db, type AccountSnapshotRow } from './db';
import {
  getActiveRoutineId,
  getAllRoutineRows,
  mergeRoutineRows,
  saveAllRoutines,
  type RoutineData,
} from './routineStore';

// Copia local de seguridad previa al cambio de cuenta. El wipe de cambio de
// cuenta borra todo lo local del UID anterior para no contaminar al nuevo; esta
// copia (IndexedDB, tabla propia) permite recuperar rutinas/perfil/cola del UID
// anterior si la restauración remota falla o si se vuelve a esa cuenta.
// Solo se aplica al MISMO uid: nunca cruza datos entre cuentas.

const SKIP_TABLES = new Set([
  'accountSnapshots', // no copiarse a sí misma
  'exercises', // semilla compartida
  'sharedExercises', // biblioteca compartida
  'exerciseKnowledge', // caché de conocimiento
  'knowledgeDocuments', // caché de conocimiento
  'socialCache', // caché de rankings
]);

export async function createAccountSnapshot(
  uid: string,
  storage: Storage = globalThis.localStorage
): Promise<AccountSnapshotRow | null> {
  if (!uid) {
    return null;
  }
  try {
    await db.open();
    const tables: Record<string, unknown[]> = {};
    const tableErrors: string[] = [];
    for (const t of db.tables) {
      if (SKIP_TABLES.has(t.name)) {
        continue;
      }
      try {
        tables[t.name] = await t.toArray();
      } catch {
        tableErrors.push(t.name);
      }
    }
    const localStorageData: Record<string, string> = {};
    try {
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key || !isUserDataKey(key, false)) {
          continue;
        }
        try {
          const value = storage.getItem(key);
          if (value !== null) {
            localStorageData[key] = value;
          }
        } catch {
          /* clave ilegible: no bloquea el resto */
        }
      }
    } catch {
      tableErrors.push('localStorage');
    }
    const row: AccountSnapshotRow = {
      uid,
      createdAt: new Date().toISOString(),
      reason: 'account-switch',
      complete: tableErrors.length === 0,
      tableErrors,
      tables,
      localStorage: localStorageData,
    };
    const id = await db.accountSnapshots.add(row);
    return { ...row, id };
  } catch {
    // Disco lleno / IndexedDB bloqueado: el llamante decide (no borrar sin copia).
    return null;
  }
}

export async function getLatestAccountSnapshot(uid: string): Promise<AccountSnapshotRow | null> {
  if (!uid) {
    return null;
  }
  try {
    const rows = await db.accountSnapshots.where('uid').equals(uid).toArray();
    if (!rows.length) {
      return null;
    }
    rows.sort((a, b) => {
      const byDate = String(b.createdAt).localeCompare(String(a.createdAt));
      return byDate !== 0 ? byDate : (b.id ?? 0) - (a.id ?? 0);
    });
    return rows[0];
  } catch {
    return null;
  }
}

export interface SnapshotRecovery {
  routines: number;
  profile: boolean;
  queued: number;
  deletes: number;
}

/**
 * Recupera datos locales del UID actual desde su última copia de seguridad.
 * Solo lee snapshots del MISMO uid; nunca toca datos de otra cuenta. Es
 * aditiva: no pisa lo que ya existe localmente (gana lo local en empates) y
 * respeta tombstones explícitos.
 */
export async function recoverAccountSnapshot(uid: string): Promise<SnapshotRecovery> {
  const result: SnapshotRecovery = { routines: 0, profile: false, queued: 0, deletes: 0 };
  if (!uid) {
    return result;
  }
  const snap = await getLatestAccountSnapshot(uid);
  if (!snap) {
    return result;
  }

  // 1) Tombstones explícitos del uid: un borrado no debe resucitar.
  try {
    const existing = await db.syncDeletes.toArray();
    const seen = new Set(existing.map(d => `${d.uid ?? ''}|${d.table}|${d.docId}`));
    for (const d of (snap.tables.syncDeletes ?? []) as any[]) {
      if (!d || d.uid !== uid || !d.table || !d.docId) {
        continue;
      }
      const key = `${d.uid}|${d.table}|${d.docId}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      await db.syncDeletes.add({
        uid: d.uid,
        table: d.table,
        docId: d.docId,
        deletedAt: d.deletedAt || new Date().toISOString(),
      });
      result.deletes++;
    }
  } catch {
    /* noop: sigue con el resto */
  }

  // 2) Cola pendiente atribuible al uid.
  try {
    for (const op of (snap.tables.syncQueue ?? []) as any[]) {
      if (!op || op.uid !== uid || !op.id) {
        continue;
      }
      if (await db.syncQueue.get(op.id)) {
        continue;
      }
      await db.syncQueue.put(op);
      result.queued++;
    }
  } catch {
    /* noop */
  }

  // 3) Rutinas (incluye archivadas): unión con las actuales.
  try {
    const stored = (snap.tables.routineStore ?? []) as any[];
    const snapRows = stored.filter(r => r && typeof r === 'object' && 'dayExercises' in r);
    if (snapRows.length) {
      const deletedIds = new Set<string>();
      for (const d of await db.syncDeletes.toArray()) {
        if (d.uid === uid && d.table === 'routineMeta') {
          deletedIds.add(d.docId);
        }
      }
      const local = await getAllRoutineRows();
      const localIds = new Set(local.map(r => r.id));
      const merged = mergeRoutineRows(local, snapRows, deletedIds) as RoutineData[];
      const added = merged.filter(r => !localIds.has(r.id)).length;
      const localActive = await getActiveRoutineId();
      const meta = stored.find(r => r?.id === 'meta:activeId');
      const mergedIds = new Set(merged.map(r => r.id));
      const visible = merged.filter(r => !r.archived);
      const activeId =
        localActive && mergedIds.has(localActive)
          ? localActive
          : meta?.activeId && mergedIds.has(meta.activeId)
            ? meta.activeId
            : (visible[0]?.id ?? null);
      if (added > 0 || (!localActive && activeId)) {
        await saveAllRoutines(merged, activeId);
        result.routines = added;
      }
    }
  } catch {
    /* noop */
  }

  // 4) Perfil: solo se rellena si localmente no hay ninguno.
  try {
    const snapProfile = ((snap.tables.userProfile ?? []) as any[]).find(r => r?.id === 'me');
    if (snapProfile && !(await db.userProfile.get('me'))) {
      await db.userProfile.put(snapProfile as never);
      result.profile = true;
    }
  } catch {
    /* noop */
  }

  return result;
}
