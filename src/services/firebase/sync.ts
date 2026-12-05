import { db } from '@/services/storage/db';
import type { RemoteAdapter } from '@/services/sync/opQueue';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, writeBatch } from 'firebase/firestore';
import { firebaseDb } from './config';

// Adaptador Firestore para el motor de cola: solo transporte (set por id
// estable con merge). La lógica de dominio vive en Dexie + servicios.
export function firestoreRemote(uid: string): RemoteAdapter {
  const fsdb = firebaseDb();
  return {
    async upload(table: string, docId: string, data: Record<string, unknown>): Promise<void> {
      const col = collection(fsdb, 'users', uid, table);
      await setDoc(doc(col, docId), JSON.parse(JSON.stringify(data)), { merge: true });
    },
  };
}

// Sincronización Dexie (offline-first, fuente local) <-> Firestore (backup multi-dispositivo).
// Modelo: users/{uid}/{coleccion}/{docId}. Upload con merge por id (sin demo).
// Download por política de entidad (FASE 8): el historial es append-only y
// NUNCA se sobrescribe en silencio; editables usan last-write-wins estricto
// (empate → se conserva local y se registra conflicto).
const TABLES = [
  'sessions',
  'setLogs',
  'routineDays',
  'routineExercises',
  'recoveryChecks',
  'hydrationLogs',
  'userProfile',
  'bodyMeasurements',
  'coachMemory',
  'weeklySequences',
  'trainingSessions',
  'exerciseRecords',
  'customExercises',
  'sessionExercises',
  'setRecords',
  'sessionEvents',
  'postWorkoutSurveys',
  'negativeSets',
  'exerciseObservations',
  'nutritionDiary',
  'nutritionAdherence',
  'decisionLog',
  'cycleVersions',
  'chatMessages',
  'chatConversations',
  'painLogs',
  // v29 CrossFit: WODs y programación editables (LWW), resultados y marcas
  // append-only.
  'cfWods',
  'cfSchedule',
  'cfResults',
  'cfMarks',
  // Historial de actividad deportiva: antes faltaba acá, así que nunca se
  // sincronizaba (y los deletes encolados por deleteActivitySession no
  // encontraban destino).
  'activitySessions',
] as const;

// Tablas append-only / históricas: solo se agregan ids faltantes, jamás se pisan.
const ADD_ONLY = new Set([
  'sessions',
  'setLogs',
  'trainingSessions',
  'sessionExercises',
  'setRecords',
  'sessionEvents',
  'postWorkoutSurveys',
  'negativeSets',
  'exerciseObservations',
  'exerciseRecords',
  'nutritionDiary',
  'nutritionAdherence',
  'hydrationLogs',
  'bodyMeasurements',
  'chatMessages',
  'chatConversations',
  'coachMemory',
  'decisionLog',
  'painLogs',
  'customExercises',
  'cycleVersions',
  'cfResults',
  'cfMarks',
  'activitySessions',
]);

export interface SyncConflict {
  table: string;
  id: string;
  reason: 'remote-older' | 'tie-keep-local' | 'history-preserved';
}

const LAST_SYNC_KEY = 'althea:lastSync';

export function lastSyncAt(): string | null {
  try {
    return localStorage.getItem(LAST_SYNC_KEY);
  } catch {
    return null;
  }
}

// Registra un borrado local para que se propague a Firestore en el próximo sync.
// Devuelve el id auto-generado del rastro (para borrarlo tras confirmar el envío).
export async function recordDelete(table: string, docId: string): Promise<number | undefined> {
  try {
    return (await db.syncDeletes.add({
      table,
      docId,
      deletedAt: new Date().toISOString(),
    })) as unknown as number;
  } catch {
    /* noop: la escritura local ya ocurrió */ return undefined;
  }
}

export interface DeleteTrace {
  id: number;
  table: string;
  docId: string;
  deletedAt: string;
}

export async function pendingDeletes(): Promise<DeleteTrace[]> {
  try {
    return (await db.syncDeletes.toArray()) as unknown as DeleteTrace[];
  } catch {
    return [];
  }
}

export async function clearProcessedDeletes(ids: number[]): Promise<void> {
  try {
    for (const id of ids) {
      await db.syncDeletes.delete(id).catch(() => {});
    }
  } catch {
    /* noop */
  }
}

function stampOf(r: any): number {
  const t = r?.updatedAt || r?.createdAt || 0;
  const n = typeof t === 'string' ? Date.parse(t) : Number(t) || 0;
  return Number.isNaN(n) ? 0 : n;
}

function docIdOf(table: string, row: any, i: number): string {
  const id = row?.id || row?.sessionId || row?.setRecordId || row?.sessionExerciseId;
  return String(id ?? `${table}-${i}`);
}

// Id estable de documento remoto (compartido con el motor de cola).
export function remoteDocId(table: string, row: any, i: number): string {
  return docIdOf(table, row, i);
}

// Aplica la política de descarga por entidad. Devuelve filas a guardar y
// conflictos registrados (sin sobrescritura silenciosa del historial).
export function applyDownloadPolicy(
  table: string,
  incoming: any[],
  localById: Map<string, any>
): { toPut: any[]; conflicts: SyncConflict[] } {
  const toPut: any[] = [];
  const conflicts: SyncConflict[] = [];
  incoming.forEach((r, idx) => {
    const id = docIdOf(table, r, idx);
    const cur = localById.get(id);
    if (!cur) {
      toPut.push(r);
      return;
    }
    // Espejos de resultados grupales: el grupo manda por revisión, nunca por
    // `updatedAt`. Una edición local pendiente nunca se descarta al bajar.
    // Compatibilidad: una fila antigua sin `revision` se trata como rev 0, es
    // decir, la más vieja; cualquier revisión real la gana. Nunca se escribe
    // ese 0 en el documento: solo se usa para comparar en memoria.
    if (table === 'cfResults' && String(id).startsWith('gr__')) {
      const remoteRevision = Number(r?.revision ?? 0);
      const localRevision = Number(cur?.revision ?? 0);
      if (remoteRevision > localRevision) {
        toPut.push(r);
      } else {
        conflicts.push({
          table,
          id,
          reason: remoteRevision === localRevision ? 'tie-keep-local' : 'remote-older',
        });
      }
      return;
    }
    if (ADD_ONLY.has(table)) {
      conflicts.push({ table, id, reason: 'history-preserved' });
      return;
    }
    const rs = stampOf(r);
    const ls = stampOf(cur);
    if (rs > ls) {
      toPut.push(r);
    } else if (rs === ls) {
      conflicts.push({ table, id, reason: 'tie-keep-local' });
    } else {
      conflicts.push({ table, id, reason: 'remote-older' });
    }
  });
  return { toPut, conflicts };
}

async function tableExists(table: string): Promise<boolean> {
  try {
    await db.table(table).toCollection().limit(1).toArray();
    return true;
  } catch {
    return false;
  }
}

export interface SyncResult {
  uploaded: number;
  downloaded: number;
  deleted: number;
  tables: string[];
  at: string;
  conflicts: SyncConflict[];
  /** Tablas cuyo upload falló: no abortan el sync, solo se reportan. */
  uploadFailed: string[];
}

export async function syncAll(
  uid: string,
  onProgress?: (msg: string) => void
): Promise<SyncResult> {
  const fsdb = firebaseDb();
  let uploaded = 0;
  let downloaded = 0;
  const tables: string[] = [];
  const conflicts: SyncConflict[] = [];
  const uploadFailed: string[] = [];

  for (const table of TABLES) {
    if (!(await tableExists(table))) {
      continue;
    }
    onProgress?.(`Sincronizando ${table}…`);
    const col = collection(fsdb, 'users', uid, table);
    // --- download: nube -> local (last-write-wins) ---
    try {
      const snap = await getDocs(col);
      const incoming: any[] = [];
      snap.forEach(d => incoming.push({ ...d.data() }));
      if (incoming.length) {
        const local = await db.table(table).toArray();
        const localById = new Map(local.map((r: any, i: number) => [docIdOf(table, r, i), r]));
        const { toPut, conflicts: tableConflicts } = applyDownloadPolicy(
          table,
          incoming,
          localById
        );
        for (const c of tableConflicts.slice(0, 50 - conflicts.length)) {
          conflicts.push(c);
        }
        if (toPut.length) {
          await db.table(table).bulkPut(toPut);
          downloaded += toPut.length;
        }
      }
    } catch {
      // sin conexión o sin permiso: se sigue con upload local igual
    }
    // --- upload: local -> nube (merge por id, sin datos demo) ---
    try {
      const rows = (await db.table(table).toArray()).filter((r: any) => r?.isDemo !== true);
      // Firestore limita batch a 500
      for (let i = 0; i < rows.length; i += 450) {
        const batch = writeBatch(fsdb);
        for (const r of rows.slice(i, i + 450)) {
          batch.set(doc(col, docIdOf(table, r, i)), JSON.parse(JSON.stringify(r)), { merge: true });
        }
        await batch.commit();
        uploaded += Math.min(450, rows.length - i);
      }
      tables.push(table);
    } catch {
      // Upload NO fatal: si un throw acá cortaba el loop se perdían las
      // descargas de las tablas siguientes (userProfile → gate de onboarding
      // → re-onboarding forzado). Se reporta y se sigue con el resto.
      uploadFailed.push(table);
    }
  }

  // Rutinas (viven en routineStore) <-> meta/routines. Antes solo se subían:
  // tras un wipe o cambio de cuenta NUNCA volvían (pérdida de datos).
  try {
    onProgress?.('Sincronizando rutinas…');
    const { getAllRoutines, getActiveRoutineId, saveAllRoutines } =
      await import('@/services/storage/routineStore');
    const ref = doc(fsdb, 'users', uid, 'meta', 'routines');
    // --- download: solo si el local quedó vacío (restore post-wipe/cambio de
    // cuenta). Nunca se pisa una rutina local existente: así una eliminación
    // local no resucita y una subida no se pierde. ---
    try {
      const snap = await getDocs(collection(fsdb, 'users', uid, 'meta'));
      let remoteList: any[] = [];
      let remoteActive: string | null = null;
      snap.forEach(d => {
        if (d.id !== 'routines') {
          return;
        }
        const data = d.data() as { list?: unknown; activeId?: unknown };
        remoteList = (Array.isArray(data.list) ? data.list : []).filter(
          (r: any) => typeof r?.id === 'string'
        );
        if (typeof data.activeId === 'string') {
          remoteActive = data.activeId;
        }
      });
      if (remoteList.length > 0 && (await getAllRoutines()).length === 0) {
        const ids = new Set(remoteList.map((r: any) => r.id));
        const activeId = remoteActive && ids.has(remoteActive) ? remoteActive : remoteList[0].id;
        await saveAllRoutines(remoteList, activeId);
        downloaded += remoteList.length;
        tables.push('meta/routines');
      }
    } catch {
      /* sin conexión o sin permiso */
    }
    // --- upload: local -> nube ---
    const list = await getAllRoutines();
    if (list.length > 0) {
      const activeId = await getActiveRoutineId();
      await setDoc(ref, { list, activeId, updatedAt: new Date().toISOString() }, { merge: true });
      uploaded += 1;
      tables.push('meta/routines');
    }
  } catch {}

  // --- borrados: local -> nube (deleteDoc, nunca resucitan en la descarga) ---
  let deleted = 0;
  const toClear: number[] = [];
  try {
    const dels = await pendingDeletes();
    for (const d of dels) {
      try {
        await deleteDoc(doc(fsdb, 'users', uid, d.table, d.docId));
        deleted += 1;
        // R1: el trazo se limpia SOLO tras confirmar el borrado remoto; si
        // deleteDoc falla se conserva y el registro nunca "resucita" en la
        // próxima descarga (parciales: cada trazo se evalúa por separado).
        toClear.push(d.id);
      } catch {
        // falla (red/permiso): se conserva el trazo y se reintentará en el próximo sync
      }
    }
  } catch {}
  await clearProcessedDeletes(toClear);

  const at = new Date().toISOString();
  try {
    localStorage.setItem(LAST_SYNC_KEY, at);
  } catch {}
  return {
    uploaded,
    downloaded,
    deleted,
    tables,
    at,
    conflicts: conflicts.slice(0, 50),
    uploadFailed,
  };
}

// ¿Hay datos locales que mostrar? Decide si el arranque debe ESPERAR el
// restore (dispositivo nuevo o tras cambio de cuenta) o seguir en segundo
// plano: si ya hay datos, no se demora la entrada.
export async function localUserDataEmpty(): Promise<boolean> {
  try {
    const [profile, sessions, days, logs] = await Promise.all([
      db.userProfile.get('me').catch(() => null),
      db.trainingSessions.count().catch(() => 0),
      db.routineDays.count().catch(() => 0),
      db.setLogs.count().catch(() => 0),
    ]);
    return !profile && sessions === 0 && days === 0 && logs === 0;
  } catch {
    return false;
  }
}

// Restore automático por cuenta (login, inicio de app y actualización del SW):
// sube lo pendiente y baja users/{uid} para que los datos del mail estén en el
// dispositivo sin sincronizar a mano. Con red y como máximo una vez cada 5 min
// por uid (la nube es respaldo: jamás bloquea lo local).
const AUTO_RESTORE_PREFIX = 'althea:autoSync:';
const AUTO_RESTORE_MS = 5 * 60_000;

// `force` salta el throttle: lo usa el login cuando los datos locales están
// vacíos o se acaban de limpiar (cambio de cuenta), para que el perfil existente
// baje ANTES de que el gate de onboarding evalúe — si no, un re-login podía
// mandar a rehacer el onboarding de una cuenta ya configurada.
export async function autoRestore(uid: string, force = false): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return;
    }
    const accountStatus = await getAccountCloudStatus(uid);
    if (accountStatus === 'deleted') {
      try {
        const { clearUserDataOnAccountDelete } = await import('@/services/storage/accountWipe');
        await clearUserDataOnAccountDelete(globalThis.localStorage, { includeGroupQueue: true, uid });
        try { localStorage.clear(); } catch { /* noop */ }
        try { const keys = await caches.keys(); await Promise.all(keys.map(k => caches.delete(k))); } catch { /* noop */ }
        try {
          if ('serviceWorker' in navigator) {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(regs.map(r => r.unregister()));
          }
        } catch { /* noop */ }
      } catch { /* noop */ }
      try {
        const { signOut } = await import('@/services/firebase/auth');
        await signOut();
      } catch { /* noop */ }
      try { window.location.href = '/login'; } catch { /* noop */ }
      return;
    }
    if (accountStatus === 'stale_tombstone') {
      // Borrado incompleto previo (Auth no se pudo borrar): dejar cuenta limpia
      // para reingresar y rehacer onboarding sin bloqueo.
      try { await wipeUserCloudDataWithoutTombstone(uid); } catch { /* noop */ }
      try {
        const { clearUserDataOnAccountDelete } = await import('@/services/storage/accountWipe');
        await clearUserDataOnAccountDelete(globalThis.localStorage, { includeGroupQueue: true, uid });
        try { localStorage.clear(); } catch { /* noop */ }
      } catch { /* noop */ }
    }
    let last = 0;
    try {
      last = Number(localStorage.getItem(AUTO_RESTORE_PREFIX + uid) || 0);
    } catch {}
    if (!force && Date.now() - last < AUTO_RESTORE_MS) {
      return;
    }
    const { processQueue } = await import('@/services/sync/engine');
    await processQueue(uid, firestoreRemote(uid));
    await syncAll(uid);
    try {
      localStorage.setItem(AUTO_RESTORE_PREFIX + uid, String(Date.now()));
    } catch {}
  } catch {
    /* sin conexión o sin permisos: lo local queda intacto */
  }
}

const ACCOUNT_STATUS_DOC = 'accountStatus';

export async function getAccountCloudStatus(uid: string): Promise<'deleted' | 'stale_tombstone' | 'ok'> {
  try {
    const fsdb = firebaseDb();
    const snap = await getDoc(doc(fsdb, 'users', uid, 'meta', ACCOUNT_STATUS_DOC));
    if (snap.exists() && snap.data()?.deleted === true) {
      // Tombstone existe: si Auth sigue v?lido, la eliminaci?n fue incompleta
      // (deleteUser fall?). Permitir reingreso limpiando el tombstone.
      try {
        const { firebaseAuth } = await import('./config');
        const user = firebaseAuth().currentUser;
        if (user && user.uid === uid) {
          await user.getIdToken(true);
          return 'stale_tombstone';
        }
      } catch { /* token inv?lido => borrado real */ }
      return 'deleted';
    }
    return 'ok';
  } catch (e: any) {
    const code = String(e?.code || '');
    if (code.includes('permission-denied') || code.includes('unauthenticated')) {
      try {
        const { firebaseAuth } = await import('./config');
        const user = firebaseAuth().currentUser;
        if (user && user.uid === uid) {
          await user.getIdToken(true);
        }
        return 'ok';
      } catch {
        // Token inv?lido/revocado: tratar como cuenta ya no accesible.
        return 'deleted';
      }
    }
    return 'ok';
  }
}

// Limpia nube sin dejar tombstone (reingreso tras borrado incompleto).
export async function wipeUserCloudDataWithoutTombstone(uid: string): Promise<void> {
  const fsdb = firebaseDb();
  const deleteCollection = async (colName: string) => {
    try {
      const snap = await getDocs(collection(fsdb, 'users', uid, colName));
      for (let i = 0; i < snap.docs.length; i += 450) {
        const batch = writeBatch(fsdb);
        for (const d of snap.docs.slice(i, i + 450)) { batch.delete(d.ref); }
        await batch.commit();
      }
    } catch { /* noop */ }
  };
  for (const table of TABLES) { await deleteCollection(table); }
  await deleteCollection('meta');
}

export async function clearAccountDeletedTombstone(uid: string): Promise<void> {
  const fsdb = firebaseDb();
  try { await deleteDoc(doc(fsdb, 'users', uid, 'meta', ACCOUNT_STATUS_DOC)); } catch { /* noop */ }
}

export async function deleteAllUserCloudData(uid: string): Promise<void> {
  const fsdb = firebaseDb();
  try {
    await setDoc(doc(fsdb, 'users', uid, 'meta', ACCOUNT_STATUS_DOC), {
      deleted: true,
      deletedAt: new Date().toISOString(),
    });
  } catch {
    /* mejor esfuerzo: seguir con borrado local/auth */
  }
  const deleteCollection = async (colName: string, keepIds: string[] = []) => {
    try {
      const snap = await getDocs(collection(fsdb, 'users', uid, colName));
      const docs = snap.docs.filter(d => !keepIds.includes(d.id));
      for (let i = 0; i < docs.length; i += 450) {
        const batch = writeBatch(fsdb);
        for (const d of docs.slice(i, i + 450)) {
          batch.delete(d.ref);
        }
        await batch.commit();
      }
    } catch {
      /* mejor esfuerzo por colección */
    }
  };
  for (const table of TABLES) {
    await deleteCollection(table);
  }
  await deleteCollection('meta', [ACCOUNT_STATUS_DOC]);
}
