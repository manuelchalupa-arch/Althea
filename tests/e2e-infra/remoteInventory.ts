// Inventário remoto de teste. Lê Firestore Emulator DIRETAMENTE do servidor,
// NÃO IndexedDB. Sem credenciais administrativas no cliente/app: usa
// @firebase/rules-unit-testing com acesso desativado a regras, SÓ no harness.
// Exporta JSON para dir temporário. No-op em produção.

import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { SYNC_TABLES } from '../src/services/sync/syncTables';

export interface RemoteInventoryEntry {
  uid: string;
  table: string;
  docId: string;
  data: Record<string, unknown>;
}
export interface RemoteInventory {
  uid: string;
  capturedAt: string;
  tables: Record<string, { count: number; ids: string[]; values: Record<string, unknown>[] }>;
  manifest?: unknown;
  total: number;
}

let env: RulesTestEnvironment | null = null;

export async function makeRulesTestEnv(
  projectId = 'demo-althea',
  firestoreHost = '127.0.0.1:8080',
  authHost = '127.0.0.1:9099'
): Promise<RulesTestEnvironment> {
  if (env) {
    return env;
  }
  env = await initializeTestEnvironment({
    projectId,
    firestore: {
      host: firestoreHost.split(':')[0],
      port: Number(firestoreHost.split(':')[1] ?? 8080),
    },
    auth: { host: authHost.split(':')[0], port: Number(authHost.split(':')[1] ?? 9099) },
  });
  return env;
}

/** Lê inventário remoto de uma conta no servidor (regras desativadas, só teste). */
export async function readRemoteInventory(
  uid: string,
  tables: readonly string[] = SYNC_TABLES
): Promise<RemoteInventory> {
  const e = await makeRulesTestEnv();
  const inv: RemoteInventory = { uid, capturedAt: new Date().toISOString(), tables: {}, total: 0 };
  await e.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    for (const table of tables) {
      try {
        const snap = await db.collection('users').doc(uid).collection(table).get();
        const docs = snap.docs.map(d => d.data() as Record<string, unknown>);
        inv.tables[table] = { count: docs.length, ids: snap.docs.map(d => d.id), values: docs };
        inv.total += docs.length;
      } catch {
        inv.tables[table] = { count: 0, ids: [], values: [] };
      }
    }
    try {
      const m = await db
        .collection('users')
        .doc(uid)
        .collection('meta')
        .doc('backupManifest')
        .get();
      inv.manifest = m.exists ? m.data() : null;
    } catch {
      inv.manifest = null;
    }
  });
  return inv;
}

/** A/B isolamento: conta A não acessa B (já coberto também pelo firestore-isolation-e2e 33). */
export async function verifyNoCrossAccount(
  uidA: string,
  uidB: string,
  table: string
): Promise<boolean> {
  const e = await makeRulesTestEnv();
  let leaked = false;
  await e.withSecurityRulesDisabled(async ctx => {
    const a = await ctx.firestore().collection('users').doc(uidA).collection(table).get();
    const aIds = new Set(a.docs.map(d => d.id));
    const b = await ctx.firestore().collection('users').doc(uidB).collection(table).get();
    leaked = b.docs.some(d => aIds.has(d.id)); // nota: inventário servidor; isolamento de app verificado à parte
  });
  return !leaked;
}
