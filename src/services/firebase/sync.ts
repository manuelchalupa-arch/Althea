import { recordFirestoreOp } from '@/services/firebase/firestoreOps';
import { db } from '@/services/storage/db';
import {
  getActiveRoutineId,
  getAllRoutineRows,
  mergeRoutineRows,
  saveAllRoutines,
} from '@/services/storage/routineStore';
import { pendingCount, type RemoteAdapter } from '@/services/sync/opQueue';
import { idFieldFor, SYNC_TABLES } from '@/services/sync/syncTables';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getDocsFromServer,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { firebaseDb } from './config';

// Adaptador Firestore para el motor de cola: solo transporte (set por id
// estable con merge). La lógica de dominio vive en Dexie + servicios.
export function firestoreRemote(uid: string): RemoteAdapter {
  const fsdb = firebaseDb();
  return {
    async upload(table: string, docId: string, data: Record<string, unknown>): Promise<void> {
      const col = collection(fsdb, 'users', uid, table);
      await setDoc(doc(col, docId), JSON.parse(JSON.stringify(data)), { merge: true });
      recordFirestoreOp({ kind: 'write', table, docId, uid });
    },
  };
}

// Sincronización Dexie (offline-first, fuente local) <-> Firestore (backup multi-dispositivo).
// Modelo: users/{uid}/{coleccion}/{docId}. Upload con merge por id (sin demo).
// Download por política de entidad (FASE 8): el historial es append-only y
// NUNCA se sobrescribe en silencio; editables usan last-write-wins estricto
// (empate → se conserva local y se registra conflicto).
const TABLES: readonly string[] = SYNC_TABLES;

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
  'hydrationBottleLogs',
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
  'streakRestMarks',
]);

export interface SyncConflict {
  table: string;
  id: string;
  reason: 'remote-older' | 'tie-keep-local' | 'history-preserved';
}

const LAST_SYNC_KEY = 'althea:lastSync';
const lastSyncKeyFor = (uid?: string) => (uid ? LAST_SYNC_KEY + ':' + uid : LAST_SYNC_KEY);

export function lastSyncAt(uid?: string): string | null {
  try {
    return localStorage.getItem(lastSyncKeyFor(uid));
  } catch {
    return null;
  }
}

export function lastSyncAttemptAt(uid?: string): string | null {
  try {
    return localStorage.getItem(lastSyncKeyFor(uid) + ':attempt');
  } catch {
    return null;
  }
}

// Registra un borrado local para que se propague a Firestore en el próximo sync.
// Devuelve el id auto-generado del rastro (para borrarlo tras confirmar el envío).
export async function recordDelete(table: string, docId: string): Promise<number | undefined> {
  try {
    // P0-B: borrado asociado al UID. Sin UID no se puede atribuir; no se registra.
    let uid = '';
    try {
      const { currentUser } = await import('@/services/firebase/auth');
      uid = currentUser()?.uid ?? '';
    } catch {
      /* noop */
    }
    if (!uid) {
      return undefined;
    }
    return (await db.syncDeletes.add({
      uid,
      table,
      docId,
      deletedAt: new Date().toISOString(),
    })) as unknown as number;
  } catch {
    return undefined;
  }
}

export interface DeleteTrace {
  id: number;
  uid?: string;
  table: string;
  docId: string;
  deletedAt: string;
}

export async function pendingDeletes(uid?: string): Promise<DeleteTrace[]> {
  try {
    const all = (await db.syncDeletes.toArray()) as unknown as Array<
      DeleteTrace & { uid?: string }
    >;
    // P0-B: solo borrados de ESTE uid (los sin UID en cuarentena no se procesan).
    return uid === undefined ? all : all.filter(d => d.uid === uid);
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
  // Id propio de CADA tabla (ver idFieldFor); `sessionId` no es id único:
  // varias filas comparten sesión y pisarían el mismo documento remoto.
  const stable = row?.[idFieldFor(table)] ?? row?.id;
  if (stable !== undefined && stable !== null && stable !== '') {
    return String(stable);
  }
  if (table === 'trainingSessions' && row?.sessionId) {
    return String(row.sessionId);
  }
  return `${table}-${i}`;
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

/** Merge por rutina (`id`); LWW por `updatedAt`; nunca quita remoto sin tombstone. */
export { mergeRoutineRows as mergeRoutines };

export interface SyncResult {
  uploaded: number;
  downloaded: number;
  deleted: number;
  tables: string[];
  at: string;
  conflicts: SyncConflict[];
  /** Tablas cuyo upload falló: no abortan el sync, solo se reportan. */
  uploadFailed: string[];
  /** Tablas cuya descarga (nube -> local) falló: no abortan el sync, solo se reportan. */
  downloadFailed: string[];
  /** Borrados que no fueron confirmados remotamente. */
  deleteFailed: string[];
  /** Operaciones pendientes en la cola tras esta sincronizaci?n. */
  pending: number;
  /** Operaciones fallidas en esta sincronizaci?n. */
  failed: number;
  /** true solo si upload+download+delete sin fallos. */
  complete: boolean;
}

// P0-C/P0-B: procesar borrados pendientes de ESTE uid; limpiar trazo solo tras confirmar.
export async function syncDeletes(
  uid: string
): Promise<{ deleted: number; deleteFailed: string[] }> {
  const fsdb = firebaseDb();
  let deleted = 0;
  const deleteFailed: string[] = [];
  const toClear: number[] = [];
  try {
    const dels = await pendingDeletes(uid);
    for (const d of dels) {
      if (d.table === 'routineMeta') {
        continue;
      } // meta/routines, no tabla routineMeta remota
      try {
        await deleteDoc(doc(fsdb, 'users', uid, d.table, d.docId));
        recordFirestoreOp({ kind: 'delete', table: d.table, docId: d.docId, uid });
        deleted += 1;
        toClear.push(d.id);
      } catch {
        deleteFailed.push(d.table + '/' + d.docId);
      }
    }
  } catch {
    /* noop */
  }
  await clearProcessedDeletes(toClear);
  return { deleted, deleteFailed };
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
  const downloadFailed: string[] = [];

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
      // sin conexión o sin permiso: se sigue con upload local igual.
      // Se reporta para NO marcar sincronización completa si falló la descarga.
      downloadFailed.push(table);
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
        recordFirestoreOp({ kind: 'batch', table, count: Math.min(450, rows.length - i), uid });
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

  // Rutinas (viven en routineStore) <-> meta/routines. Merge por rutina, sin
  // pisar lo remoto ni remoto+local por accidente; solo un borrado explicito
  // (tombstone table='routineMeta', docId=routineId) quita una rutina.
  try {
    onProgress?.('Sincronizando rutinas.');
    const ref = doc(fsdb, 'users', uid, 'meta', 'routines');
    let remoteList: any[] = [];
    let remoteActive: string | null = null;
    let remoteReadOk = true;
    try {
      // Lectura desde el servidor: `setDoc(..., {merge:true})` REEMPLAZA el
      // campo array `list`. Si la lectura viniera de caché vieja, subir el
      // merge pisaría una rutina agregada en otro dispositivo.
      const snap = await getDocsFromServer(collection(fsdb, 'users', uid, 'meta'));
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
    } catch {
      remoteReadOk = false;
      downloadFailed.push('meta/routines');
    }

    // Incluye versiones archivadas: son historial del usuario y también se respaldan.
    const list = await getAllRoutineRows();
    const localActive = await getActiveRoutineId();
    const routineDeletions = (await pendingDeletes(uid)).filter(d => d.table === 'routineMeta');
    const deletedIds = new Set(routineDeletions.map(d => d.docId));
    const localIds = new Set(list.map((r: any) => r.id));
    const remoteIds = new Set(remoteList.map((r: any) => r.id));
    const merged = mergeRoutineRows(list, remoteList, deletedIds);
    const mergedIds = new Set(merged.map((r: any) => r.id));
    const visible = merged.filter((r: any) => !r.archived);
    const activeId =
      localActive && mergedIds.has(localActive)
        ? localActive
        : remoteActive && mergedIds.has(remoteActive)
          ? remoteActive
          : (visible[0] as any)?.id || null;

    if (remoteReadOk && (list.length > 0 || remoteList.length > 0 || routineDeletions.length > 0)) {
      try {
        await saveAllRoutines(merged, activeId);
        await setDoc(
          ref,
          { list: merged, activeId, updatedAt: new Date().toISOString() },
          { merge: true }
        );
        recordFirestoreOp({ kind: 'write', table: 'meta/routines', uid });
        uploaded += 1;
        tables.push('meta/routines');
        downloaded += merged.filter((r: any) => remoteIds.has(r.id) && !localIds.has(r.id)).length;
        // Tombstones de rutina se limpian SOLO tras confirmar el remote list final.
        await clearProcessedDeletes(
          routineDeletions.map(d => d.id).filter((id): id is number => id !== undefined)
        );
      } catch {
        uploadFailed.push('meta/routines');
      }
    }
  } catch {
    uploadFailed.push('meta/routines');
  }

  // --- borrados: local -> nube (deleteDoc, nunca resucitan en la descarga) ---
  let deleted = 0;
  const deleteFailed: string[] = [];
  const toClear: number[] = [];
  try {
    const dels = await pendingDeletes(uid);
    for (const d of dels) {
      if (d.table === 'routineMeta') {
        continue;
      } // procesado arriba en meta/routines
      try {
        await deleteDoc(doc(fsdb, 'users', uid, d.table, d.docId));
        deleted += 1;
        // R1: el trazo se limpia SOLO tras confirmar el borrado remoto; si
        // deleteDoc falla se conserva y el registro nunca "resucita" en la
        // próxima descarga (parciales: cada trazo se evalúa por separado).
        toClear.push(d.id);
      } catch {
        // falla (red/permiso): se conserva el trazo y se reintentará en el próximo sync
        deleteFailed.push(d.table + '/' + d.docId);
      }
    }
  } catch {}
  await clearProcessedDeletes(toClear);

  const at = new Date().toISOString();
  try {
    localStorage.setItem(lastSyncKeyFor(uid) + ':attempt', at);
    const _complete =
      uploadFailed.length === 0 && downloadFailed.length === 0 && deleteFailed.length === 0;
    if (_complete) {
      localStorage.setItem(lastSyncKeyFor(uid), at);
      localStorage.setItem(LAST_SYNC_KEY, at);
    }
  } catch {}
  return {
    uploaded,
    downloaded,
    deleted,
    tables,
    at,
    conflicts: conflicts.slice(0, 50),
    uploadFailed,
    downloadFailed,
    deleteFailed,
    pending: 0,
    failed: uploadFailed.length + downloadFailed.length + deleteFailed.length,
    complete: uploadFailed.length === 0 && downloadFailed.length === 0 && deleteFailed.length === 0,
  };
}

// ¿Hay datos locales que mostrar? Decide si el arranque debe ESPERAR el
// restore (dispositivo nuevo o tras cambio de cuenta) o seguir en segundo
// plano: si ya hay datos, no se demora la entrada.
export async function localUserDataEmpty(): Promise<boolean> {
  try {
    const [profile, sessions, days, logs, routineRows] = await Promise.all([
      db.userProfile.get('me').catch(() => null),
      db.trainingSessions.count().catch(() => 0),
      db.routineDays.count().catch(() => 0),
      db.setLogs.count().catch(() => 0),
      // Las rutinas reales viven en routineStore (routineDays suele estar vacío).
      db.routineStore
        .toArray()
        .then(rows => rows.filter((r: any) => r && 'dayExercises' in r).length)
        .catch(() => 0),
    ]);
    return !profile && sessions === 0 && days === 0 && logs === 0 && routineRows === 0;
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
export async function autoRestore(uid: string, force = false): Promise<RestoreStatus> {
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return 'offline';
    } // no cuenta nueva; no liberar gate
    const accountStatus = await getAccountCloudStatus(uid);
    if (accountStatus === 'deleted') {
      try {
        const { clearUserDataOnAccountDelete } = await import('@/services/storage/accountWipe');
        await clearUserDataOnAccountDelete(globalThis.localStorage, {
          includeGroupQueue: true,
          uid,
        });
        // P0-E/P0-F: no localStorage.clear(); no caches global; no SW unregister
      } catch {
        /* noop */
      }
      try {
        const { signOut } = await import('@/services/firebase/auth');
        await signOut();
      } catch {
        /* noop */
      }
      try {
        window.location.href = '/login';
      } catch {
        /* noop */
      }
      return 'failed'; // no 'restored'/'new-account'
    }
    if (accountStatus === 'stale_tombstone') {
      try {
        await wipeUserCloudDataWithoutTombstone(uid);
      } catch {
        /* noop */
      }
      try {
        const { clearUserDataOnAccountDelete } = await import('@/services/storage/accountWipe');
        await clearUserDataOnAccountDelete(globalThis.localStorage, {
          includeGroupQueue: true,
          uid,
        });
      } catch {
        /* noop */
      }
    }
    let last = 0;
    try {
      last = Number(localStorage.getItem(AUTO_RESTORE_PREFIX + uid) || 0);
    } catch {}
    const throttled = !force && Date.now() - last < AUTO_RESTORE_MS;
    let restoreStatus: RestoreStatus = 'restored';
    if (!throttled) {
      // P0-E + §2: único flujo de restauración; restoreUserData solo descarga.
      const r = await restoreUserData(uid);
      if (r.status === 'failed') {
        return 'failed';
      }
      if (r.status === 'offline') {
        return 'offline';
      }
      // Recupera lo local del MISMO uid guardado antes de un cambio de cuenta
      // (rutinas/perfil/cola). Nunca aplica snapshots de otro uid.
      let recovered: { routines: number; profile: boolean } | null = null;
      try {
        const { recoverAccountSnapshot } = await import('@/services/storage/accountSnapshot');
        recovered = await recoverAccountSnapshot(uid);
      } catch {
        /* la copia local queda intacta para el próximo intento */
      }
      const recoveredLocal = !!recovered && (recovered.routines > 0 || recovered.profile);
      restoreStatus = r.status === 'new-account' && recoveredLocal ? 'restored' : r.status;
      if (restoreStatus !== 'new-account') {
        // sincronización incremental separada de la restauración (no reenvío de restauración)
        try {
          const { processQueue } = await import('@/services/sync/engine');
          await processQueue(uid, firestoreRemote(uid));
        } catch {
          /* lo pendiente se conserva; no silenciar arriba */
        }
      }
      try {
        localStorage.setItem(AUTO_RESTORE_PREFIX + uid, String(Date.now()));
      } catch {}
    }
    // Bootstrap idempotente: sube datos locales preexistentes que antes no se
    // sincronizaban (p. ej. origen Netlify) y refresca el manifiesto una sola
    // vez tras cambiar SCHEMA_VERSION.
    const runBootstrap = async () => {
      try {
        const { bootstrapUserBackup } = await import('@/services/firebase/bootstrapUserBackup');
        await bootstrapUserBackup(uid);
      } catch {
        /* best-effort: lo local y la cola quedan intactos */
      }
    };
    if (throttled) {
      // El restore ya está al día: no bloquear la entrada si Firestore no responde.
      void runBootstrap();
      return 'restored';
    }
    await runBootstrap();
    if (restoreStatus === 'new-account') {
      return 'new-account';
    }
    const incomplete = (await pendingCount(uid)) > 0;
    return restoreStatus === 'restored' ? (incomplete ? 'incomplete' : 'restored') : 'restored';
  } catch {
    // sin conexión/permisos/error remoto: NO silenciar; lo local intacto; no cuenta nueva
    return 'failed';
  }
}

const ACCOUNT_STATUS_DOC = 'accountStatus';

export async function getAccountCloudStatus(
  uid: string
): Promise<'deleted' | 'stale_tombstone' | 'ok'> {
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
      } catch {
        /* token inv?lido => borrado real */
      }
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
        for (const d of snap.docs.slice(i, i + 450)) {
          batch.delete(d.ref);
        }
        await batch.commit();
      }
    } catch {
      /* noop */
    }
  };
  for (const table of TABLES) {
    await deleteCollection(table);
  }
  await deleteCollection('meta');
}

export async function clearAccountDeletedTombstone(uid: string): Promise<void> {
  const fsdb = firebaseDb();
  try {
    await deleteDoc(doc(fsdb, 'users', uid, 'meta', ACCOUNT_STATUS_DOC));
  } catch {
    /* noop */
  }
}

export async function deleteAllUserCloudData(uid: string): Promise<void> {
  const fsdb = firebaseDb();
  // tombstone; si no se puede escribir, abortar antes de borrar (recuperable)
  await setDoc(doc(fsdb, 'users', uid, 'meta', ACCOUNT_STATUS_DOC), {
    deleted: true,
    deletedAt: new Date().toISOString(),
  });
  const deleteCollection = async (colName: string, keepIds: string[] = []) => {
    const snap = await getDocs(collection(fsdb, 'users', uid, colName));
    const docs = snap.docs.filter(d => !keepIds.includes(d.id));
    for (let i = 0; i < docs.length; i += 450) {
      const batch = writeBatch(fsdb);
      for (const d of docs.slice(i, i + 450)) {
        batch.delete(d.ref);
      }
      await batch.commit(); // confirmar; no 'mejor esfuerzo' silencioso
    }
  };
  for (const table of TABLES) {
    await deleteCollection(table);
  }
  await deleteCollection('meta', [ACCOUNT_STATUS_DOC]);
}

export type RestoreStatus = 'restored' | 'new-account' | 'offline' | 'incomplete' | 'failed';

// P0-E ? Restauraci?n verificable. new-account SOLO tras consulta satisfactoria
// al servidor que confirma que la identidad no tiene datos remotos. Error remoto
// NUNCA significa cuenta vac?a. No borra datos locales. No libera gate en incompleto.
export async function restoreUserData(uid: string): Promise<{
  status: RestoreStatus;
  downloaded: number;
  error?: string;
  backupComplete?: boolean;
  downloadedTables?: string[];
  /** Error al aplicar rutinas localmente (se reporta; nunca se silencia). */
  routinesError?: string;
}> {
  if (!uid) {
    return { status: 'failed', downloaded: 0, error: 'UID obligatorio' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { status: 'offline', downloaded: 0 };
  }
  try {
    // P0-E + §2: RESTAURACIÓN SOLO DESCARGA. NO syncAll, NO bootstrapUserBackup,
    // NO cargas generales. No genera escrituras remotas sobre lo que se restaura.
    const fsdb = firebaseDb();
    const { getDocsFromServer, collection } = await import('firebase/firestore');

    // manifiesto remoto (servidor, no caché)
    const metaSnap = await getDocsFromServer(collection(fsdb, 'users', uid, 'meta'));
    const hasManifest = metaSnap.docs.some(d => d.id === 'backupManifest');
    let hasRemote = hasManifest || metaSnap.size > 0;
    let downloaded = 0;
    const downloadedTables: string[] = [];

    // descargar cada tabla propia desde el SERVIDOR + reconciliar (append-only + LWW + no pisar local más nuevo)
    for (const table of SYNC_TABLES) {
      const snap = await getDocsFromServer(collection(fsdb, 'users', uid, table));
      recordFirestoreOp({ kind: 'read', table, uid });
      const incoming: any[] = snap.docs.map(d => ({ ...d.data() }));
      recordFirestoreOp({ kind: 'download', table, uid, count: incoming.length });
      if (incoming.length) {
        hasRemote = true;
      }
      const local = await db
        .table(table)
        .toArray()
        .catch(() => [] as any[]);
      const localById = new Map(local.map((r: any, i: number) => [docIdOf(table, r, i), r]));
      const { toPut } = applyDownloadPolicy(table, incoming, localById);
      if (toPut.length) {
        await db.table(table).bulkPut(toPut);
        downloaded += toPut.length;
        downloadedTables.push(table);
      }
    }

    // rutinas (meta/routines): merge remote+local; no pisa ni reenvía; no resucita tombstones.
    // Reutiliza `metaSnap` (ya leído del servidor): un error de lectura remota
    // falla toda la restauración (no se disfraza de "restored" ni de new-account).
    let routinesError: string | undefined;
    try {
      let remoteList: any[] = [];
      let remoteActive: string | null = null;
      const routinesDoc = metaSnap.docs.find(d => d.id === 'routines');
      if (routinesDoc) {
        const data = routinesDoc.data() as { list?: unknown; activeId?: unknown };
        remoteList = (Array.isArray(data.list) ? data.list : []).filter(
          (r: any) => typeof r?.id === 'string'
        );
        if (typeof data.activeId === 'string') {
          remoteActive = data.activeId;
        }
      }
      if (remoteList.length) {
        hasRemote = true;
      }
      const routineDeletions = (await pendingDeletes(uid)).filter(d => d.table === 'routineMeta');
      const deletedIds = new Set(routineDeletions.map(d => d.docId));
      remoteList = remoteList.filter((r: any) => !deletedIds.has(r.id));
      // Incluye versiones archivadas: historial de rutinas del usuario.
      const localList = await getAllRoutineRows();
      const localIds = new Set(localList.map((r: any) => r.id));
      const remoteIds = new Set(remoteList.map((r: any) => r.id));
      const merged = mergeRoutineRows(localList, remoteList, deletedIds);
      const mergedIds = new Set(merged.map((r: any) => r.id));
      const localActive = await getActiveRoutineId();
      const visible = merged.filter((r: any) => !r.archived);
      const activeId =
        localActive && mergedIds.has(localActive)
          ? localActive
          : remoteActive && mergedIds.has(remoteActive)
            ? remoteActive
            : (visible[0] as any)?.id || null;
      if (merged.length > 0 || remoteList.length > 0 || localList.length > 0) {
        await saveAllRoutines(merged, activeId);
        const added = merged.filter((r: any) => remoteIds.has(r.id) && !localIds.has(r.id)).length;
        if (added) {
          downloaded += added;
          downloadedTables.push('meta/routines');
        }
      }
    } catch (e) {
      // No bloquea el resto de tablas ni borra local, pero se reporta y el
      // manifiesto NO puede quedar como completo.
      routinesError = e instanceof Error ? e.message : 'error al aplicar rutinas';
      hasRemote = true;
    }

    // cuenta nueva SOLO si consulta satisfactoria + sin datos remotos + sin pendientes
    let pending = 0;
    try {
      pending = await pendingCount(uid);
    } catch {
      pending = -1;
    }
    if (!routinesError && !hasRemote && pending === 0) {
      return { status: 'new-account', downloaded: 0 };
    }

    // verificar manifiesto (si existe) + integridad; no marcar restaurado con fallos
    let backupComplete = false;
    try {
      const { verifyBackupComplete } = await import('@/services/firebase/backupManifest');
      backupComplete = (await verifyBackupComplete(uid)).complete;
    } catch {
      backupComplete = false;
    }
    return {
      status: 'restored',
      downloaded,
      downloadedTables,
      backupComplete: backupComplete && !routinesError,
      routinesError,
    };
  } catch (e) {
    return { status: 'failed', downloaded: 0, error: e instanceof Error ? e.message : 'error' };
  }
}
