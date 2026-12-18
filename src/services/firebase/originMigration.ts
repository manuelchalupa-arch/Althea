import { firebaseDb } from '@/services/firebase/config';
import { db } from '@/services/storage/db';
import { SYNC_TABLES } from '@/services/sync/syncTables';
import { collection, doc, getDocsFromServer, writeBatch } from 'firebase/firestore';
import { remoteDocId } from './sync';

// Migración automática desde el origen legado (Netlify) al definitivo (Pages).
// El IndexedDB de cada dispositivo es la única copia de parte de los datos
// (filas que el bundle viejo no pudo subir por colisión de docId, hidratación,
// alimentos propios, rutinas pisadas). Este módulo:
//   1) sube TODO lo local con merge (sin borrar ni pisar lo remoto);
//   2) reconcilia con syncAll (descarga merge + meta/routines + cola);
//   3) verifica desde el servidor que cada id local existe remotamente;
//   4) recién entonces redirige al dominio nuevo.
// Si cualquier paso falla, no redirige: la app sigue funcionando en Netlify.

export const NETLIFY_HOST = 'altheafit.netlify.app';
export const PAGES_ORIGIN = 'https://altheafit.pages.dev';

export function isNetlifyOrigin(hostname?: string): boolean {
  const host = hostname ?? (typeof location !== 'undefined' ? location.hostname : '');
  return host === NETLIFY_HOST;
}

export function pagesUrlFor(pathname = '/', search = '', hash = ''): string {
  const path = pathname && pathname.startsWith('/') ? pathname : '/';
  return `${PAGES_ORIGIN}${path}${search || ''}${hash || ''}`;
}

/** Ids locales (no demo) que no existen en el conjunto de ids remotos. */
export function missingRemoteDocIds(table: string, rows: any[], remoteIds: Set<string>): string[] {
  const out: string[] = [];
  rows
    .filter((r: any) => r?.isDemo !== true)
    .forEach((row, index) => {
      const id = remoteDocId(table, row, index);
      if (!remoteIds.has(id)) {
        out.push(id);
      }
    });
  return out;
}

async function uploadAllLocal(uid: string): Promise<{ ok: boolean; failed: string[] }> {
  const fsdb = firebaseDb();
  const failed: string[] = [];
  for (const table of SYNC_TABLES) {
    let rows: any[];
    try {
      rows = (await db.table(table).toArray()).filter((r: any) => r?.isDemo !== true);
    } catch {
      // Tabla ausente en este esquema local: no hay nada que subir.
      continue;
    }
    if (!rows.length) {
      continue;
    }
    try {
      for (let start = 0; start < rows.length; start += 400) {
        const slice = rows.slice(start, start + 400);
        const batch = writeBatch(fsdb);
        slice.forEach((row, offset) => {
          const id = remoteDocId(table, row, start + offset);
          batch.set(doc(fsdb, 'users', uid, table, id), JSON.parse(JSON.stringify(row)), {
            merge: true,
          });
        });
        await batch.commit();
      }
    } catch {
      failed.push(table);
    }
  }
  return { ok: failed.length === 0, failed };
}

async function verifyAllLocal(uid: string): Promise<{ ok: boolean; missing: string[] }> {
  const fsdb = firebaseDb();
  const missing: string[] = [];
  for (const table of SYNC_TABLES) {
    let rows: any[];
    try {
      rows = (await db.table(table).toArray()).filter((r: any) => r?.isDemo !== true);
    } catch {
      continue;
    }
    if (!rows.length) {
      continue;
    }
    let remoteIds: Set<string>;
    try {
      const snap = await getDocsFromServer(collection(fsdb, 'users', uid, table));
      remoteIds = new Set(snap.docs.map(d => d.id));
    } catch {
      return { ok: false, missing: [...missing, `${table}/*`] };
    }
    for (const id of missingRemoteDocIds(table, rows, remoteIds)) {
      missing.push(`${table}/${id}`);
    }
  }

  // Rutinas: viven en meta/routines (no en una tabla remota propia).
  try {
    const { getAllRoutineRows } = await import('@/services/storage/routineStore');
    const routines = await getAllRoutineRows();
    if (routines.length) {
      const snap = await getDocsFromServer(collection(fsdb, 'users', uid, 'meta'));
      const docR = snap.docs.find(d => d.id === 'routines');
      const list = docR?.data()?.list;
      const remoteIds = new Set((Array.isArray(list) ? list : []).map((r: any) => String(r?.id)));
      routines.forEach((r: any) => {
        if (!remoteIds.has(String(r.id))) {
          missing.push(`meta/routines/${r.id}`);
        }
      });
    }
  } catch {
    missing.push('meta/routines/*');
  }

  return { ok: missing.length === 0, missing: missing.slice(0, 50) };
}

export interface OriginMigrationResult {
  ok: boolean;
  reason?: string;
  missing?: string[];
  redirected?: boolean;
}

const inFlight = new Set<string>();
const redirected = new Set<string>();

export async function migrateOriginToPages(uid: string): Promise<OriginMigrationResult> {
  if (!isNetlifyOrigin()) {
    return { ok: false, reason: 'not-origin' };
  }
  if (!uid) {
    return { ok: false, reason: 'no-uid' };
  }
  if (redirected.has(uid)) {
    return { ok: true, redirected: true };
  }
  if (inFlight.has(uid)) {
    return { ok: false, reason: 'in-flight' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, reason: 'offline' };
  }
  try {
    const { currentUser } = await import('@/services/firebase/auth');
    if (currentUser()?.uid !== uid) {
      return { ok: false, reason: 'no-user' };
    }
  } catch {
    return { ok: false, reason: 'no-user' };
  }

  inFlight.add(uid);
  try {
    try {
      const { migrateRoutinesFromLocalStorage } = await import('@/services/storage/routineStore');
      await migrateRoutinesFromLocalStorage().catch(() => {});
    } catch {
      /* noop: las rutinas en Dexie se migran igual */
    }

    // 1) Merge/reconciliación normal: descarga lo remoto con la política LWW /
    // append-only de la app, sube lo local y fusiona rutinas + cola. Va primero
    // para no pisar remoto más nuevo con local viejo.
    // Si algo falla acá, la verificación del paso 3 decide (no se pierde local).
    try {
      const { syncAll } = await import('./sync');
      await syncAll(uid);
    } catch {
      /* la verificación del paso 3 decide */
    }

    // 2) Re-subir todo lo local (reintenta tablas que fallaron y asegura que
    // cada fila local tenga su doc con el id propio de la tabla).
    const uploaded = await uploadAllLocal(uid);
    if (!uploaded.ok) {
      return { ok: false, reason: 'upload-failed', missing: uploaded.failed };
    }

    // 3) Verificar contra el servidor que cada id local existe remotamente.
    const verify = await verifyAllLocal(uid);
    if (!verify.ok) {
      return { ok: false, reason: 'verify-failed', missing: verify.missing };
    }

    // 4) Todo verificado en el servidor: recién ahora mover al dominio nuevo.
    try {
      const url = pagesUrlFor(location.pathname, location.search, location.hash);
      location.replace(url);
      redirected.add(uid);
      return { ok: true, redirected: true };
    } catch {
      return { ok: false, reason: 'redirect-failed' };
    }
  } finally {
    inFlight.delete(uid);
  }
}
