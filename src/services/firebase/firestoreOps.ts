// Instrumentação TEST-ONLY. Não modifica comportamento funcional. No produção.
// Ativada só quando window.__ALTHEA_TEST_INSTRUMENTATION__===true (navegador de teste).
// Não é telemetria de produção. No-op por defeito.

export type FirestoreOpKind =
  'read' | 'download' | 'write' | 'batch' | 'delete' | 'queue' | 'bootstrap';

export interface FirestoreOp {
  kind: FirestoreOpKind;
  path?: string;
  table?: string;
  docId?: string;
  count?: number;
  uid?: string;
  at: string;
}

const ops: FirestoreOp[] = [];

export function isTestInstrumentation(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      (window as unknown as { __ALTHEA_TEST_INSTRUMENTATION__?: boolean })
        .__ALTHEA_TEST_INSTRUMENTATION__ === true
    );
  } catch {
    return false;
  }
}

export function recordFirestoreOp(op: Omit<FirestoreOp, 'at'>): void {
  if (!isTestInstrumentation()) {
    return;
  }
  try {
    ops.push({ ...op, at: new Date().toISOString() });
  } catch {
    /* noop */
  }
}

export function getFirestoreOps(): FirestoreOp[] {
  return ops.slice();
}
export function resetFirestoreOps(): void {
  ops.length = 0;
}

export function summarizeFirestoreOps(): {
  reads: number;
  downloads: number;
  writes: number;
  batches: number;
  deletes: number;
  queue: number;
  bootstrap: number;
} {
  const s = { reads: 0, downloads: 0, writes: 0, batches: 0, deletes: 0, queue: 0, bootstrap: 0 };
  for (const o of ops) {
    if (o.kind === 'read') {
      s.reads++;
    } else if (o.kind === 'download') {
      s.downloads += o.count ?? 1;
    } else if (o.kind === 'write') {
      s.writes++;
    } else if (o.kind === 'batch') {
      s.batches++;
      s.writes += o.count ?? 0;
    } else if (o.kind === 'delete') {
      s.deletes++;
    } else if (o.kind === 'queue') {
      s.queue++;
    } else if (o.kind === 'bootstrap') {
      s.bootstrap++;
    }
  }
  return s;
}
