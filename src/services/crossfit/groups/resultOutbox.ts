/**
 * Cola local de resultados grupales (Etapa 3), fuera de Dexie.
 *
 * Una sola entrada por uid + resultId. `payload`, `snapshot` y `operationId`
 * se escriben una vez y nunca se transforman en un reintento: solo cambian
 * `state`, `attempts`, `nextAttemptAt`, `lastError` y `conflict`.
 * Las claves llevan el uid para que otra cuenta no pueda enviarlas.
 */

import { saveResult } from '../cfStore';
import type { CfMovement, CfResult } from '../types';
import { newOperationId } from './resultIds';
import { buildResultDetail, buildResultPayload } from './resultPayload';
import type { CfGroupPerExercise } from './resultTypes';
import {
  OPERATION_ID_PATTERN,
  type CfGroupResult,
  type CfGroupResultDetail,
  type CfGroupResultSnapshot,
} from './resultTypes';

const PREFIX = 'althea:cfGroupOutbox:v1:';
const PRIVATE_PREFIX = 'althea:cfGroupPrivate:v1:';
const OUTBOX_VERSION = 1;
export const MAX_OUTBOX_ENTRIES = 50;
export const MAX_NAMESPACE_BYTES = 1024 * 1024;
export const MAX_BACKOFF_MS = 5 * 60 * 1000;
export const MAX_RESOURCE_BACKOFF_MS = 15 * 60 * 1000;

export type OutboxState = 'pending' | 'inflight' | 'blocked' | 'conflict' | 'resolving';
export type ErrorClass =
  'transient' | 'long-transient' | 'session' | 'permission' | 'integrity' | 'invalid' | 'conflict';

export interface OutboxError {
  code: string;
  message: string;
  at: string;
}

export interface OutboxConflict {
  remoteRevision: number;
  remoteUpdatedAt: string;
  remotePayload: CfGroupResult;
}

export interface ResultOutboxEntry {
  v: 1;
  uid: string;
  groupId: string;
  resultId: string;
  op: 'upsert';
  operationId: string;
  payload: CfGroupResult;
  /** Contenido de §3.3: se reconstruye el documento `resultDetails` al enviar. */
  snapshot: CfGroupResultSnapshot;
  revision: number;
  baseRevision: number;
  state: OutboxState;
  attempts: number;
  nextAttemptAt: string;
  lastError: OutboxError | null;
  conflict: OutboxConflict | null;
  createdAt: string;
  updatedAt: string;
}

export interface PrivateResultFields {
  notes?: string;
  rpe?: number;
}

export interface NewResultEntryInput {
  uid: string;
  payload: CfGroupResult;
  detail: CfGroupResultDetail;
  privateFields?: PrivateResultFields;
  /** 0 en un alta; revisión vigente en una corrección. */
  baseRevision: number;
  createdAt?: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function entryKey(uid: string, resultId: string): string {
  return `${PREFIX}${uid}:${resultId}`;
}

function indexKey(uid: string): string {
  return `${PREFIX}${uid}:index`;
}

function privateKey(uid: string, resultId: string): string {
  return `${PRIVATE_PREFIX}${uid}:${resultId}`;
}

function parse<T>(raw: string | null): T | null {
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function namespaceBytes(uid: string): number {
  const store = storage();
  if (!store) {
    return 0;
  }
  let total = 0;
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (key && (key.startsWith(`${PREFIX}${uid}:`) || key.startsWith(`${PRIVATE_PREFIX}${uid}:`))) {
      total += key.length + (store.getItem(key)?.length ?? 0);
    }
  }
  return total;
}

function keysForUid(uid: string): string[] {
  const store = storage();
  const keys: string[] = [];
  if (!store) {
    return keys;
  }
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (key && key.startsWith(`${PREFIX}${uid}:`) && key !== indexKey(uid)) {
      keys.push(key);
    }
  }
  return keys;
}

/** El índice es una pista: si falta o está roto se reconstruye de las claves. */
export function readIndex(uid: string): string[] {
  const store = storage();
  const indexed = parse<string[]>(store?.getItem(indexKey(uid)) ?? null);
  if (Array.isArray(indexed) && indexed.every(id => typeof id === 'string')) {
    return indexed;
  }
  const rebuilt = keysForUid(uid).map(key => key.slice(`${PREFIX}${uid}:`.length));
  writeIndex(uid, rebuilt);
  return rebuilt;
}

function writeIndex(uid: string, ids: string[]): void {
  storage()?.setItem(indexKey(uid), JSON.stringify([...new Set(ids)]));
}

/** Devuelve una entrada bloqueada para datos incompatibles, sin borrarla. */
function blockedMarker(
  uid: string,
  resultId: string,
  code: string,
  message: string
): ResultOutboxEntry {
  const at = nowIso();
  return {
    v: OUTBOX_VERSION,
    uid,
    resultId,
    groupId: '',
    op: 'upsert',
    operationId: '',
    payload: {} as CfGroupResult,
    snapshot: { dayDate: '', dayKind: 'session' },
    revision: 0,
    baseRevision: 0,
    state: 'blocked',
    attempts: 0,
    nextAttemptAt: at,
    lastError: { code, message, at },
    conflict: null,
    createdAt: at,
    updatedAt: at,
  } as ResultOutboxEntry;
}

function shapeOk(entry: ResultOutboxEntry, uid: string): boolean {
  return (
    entry?.v === OUTBOX_VERSION &&
    entry.uid === uid &&
    typeof entry.resultId === 'string' &&
    typeof entry.groupId === 'string' &&
    OPERATION_ID_PATTERN.test(entry.operationId) &&
    entry.payload?.resultId === entry.resultId &&
    entry.payload?.athleteId === entry.uid &&
    Number.isInteger(entry.revision) &&
    entry.revision === entry.baseRevision + 1 &&
    ['pending', 'inflight', 'blocked', 'conflict', 'resolving'].includes(entry.state)
  );
}

export function getEntry(uid: string, resultId: string): ResultOutboxEntry | null {
  const raw = storage()?.getItem(entryKey(uid, resultId)) ?? null;
  if (!raw) {
    return null;
  }
  const entry = parse<ResultOutboxEntry>(raw);
  if (!entry || entry.v !== OUTBOX_VERSION) {
    return blockedMarker(
      uid,
      resultId,
      'unsupported-version',
      'Versión de cola no soportada; revisión manual.'
    );
  }
  if (!shapeOk(entry, uid)) {
    return blockedMarker(
      uid,
      resultId,
      'invalid-entry',
      'Entrada de cola inválida; revisión manual.'
    );
  }
  return entry;
}

export function listEntries(uid: string): ResultOutboxEntry[] {
  return readIndex(uid)
    .map(resultId => getEntry(uid, resultId))
    .filter((entry): entry is ResultOutboxEntry => entry !== null);
}

function putEntry(entry: ResultOutboxEntry): void {
  const store = storage();
  if (!store) {
    throw new Error('Sin almacenamiento local para la cola de resultados.');
  }
  store.setItem(entryKey(entry.uid, entry.resultId), JSON.stringify(entry));
  writeIndex(entry.uid, [...readIndex(entry.uid), entry.resultId]);
}

/**
 * Crea la operación lógica. Genera `operationId` una sola vez y congela el
 * payload; rechaza una segunda operación abierta sobre el mismo resultado.
 */
export function enqueueGroupResult(input: NewResultEntryInput): ResultOutboxEntry {
  const { uid, payload, detail, baseRevision } = input;
  if (payload.athleteId !== uid || detail.athleteId !== uid) {
    throw new Error('Solo podés encolar tu propio resultado.');
  }
  if (getEntry(uid, payload.resultId)) {
    throw new Error('Ya hay una operación pendiente para este resultado.');
  }
  const index = readIndex(uid);
  if (index.length >= MAX_OUTBOX_ENTRIES) {
    throw new Error(
      `La cola reached el límite de ${MAX_OUTBOX_ENTRIES} entradas; no se descarta ninguna.`
    );
  }
  const cleanPayload = buildResultPayload({
    ...payload,
    revision: baseRevision + 1,
    operationId: payload.operationId || newOperationId(),
  });
  const cleanDetail = buildResultDetail(detail);
  const at = input.createdAt ?? nowIso();
  const entry: ResultOutboxEntry = {
    v: OUTBOX_VERSION,
    uid,
    groupId: payload.groupId,
    resultId: payload.resultId,
    op: 'upsert',
    operationId: cleanPayload.operationId,
    payload: cleanPayload,
    snapshot: cleanDetail.snapshot,
    revision: baseRevision + 1,
    baseRevision,
    state: 'pending',
    attempts: 0,
    nextAttemptAt: at,
    lastError: null,
    conflict: null,
    createdAt: at,
    updatedAt: at,
  };
  if (namespaceBytes(uid) + JSON.stringify(entry).length > MAX_NAMESPACE_BYTES) {
    throw new Error('Sin espacio local para la cola; la entrada existente se conserva.');
  }
  putEntry(entry);
  if (input.privateFields && (input.privateFields.notes || input.privateFields.rpe !== undefined)) {
    storage()?.setItem(privateKey(uid, entry.resultId), JSON.stringify(input.privateFields));
  }
  return entry;
}

/** Reconstruye el documento `resultDetails` a partir de la entrada congelada. */
export function detailFor(entry: ResultOutboxEntry): CfGroupResultDetail {
  return {
    resultId: entry.resultId,
    groupId: entry.groupId,
    athleteId: entry.uid,
    programDate: entry.payload.programDate,
    blockId: entry.payload.blockId,
    versionId: entry.payload.versionId,
    versionNumber: entry.payload.versionNumber,
    snapshot: entry.snapshot,
    createdAt: entry.payload.createdAt,
  };
}

function patch(
  uid: string,
  resultId: string,
  changes: Partial<ResultOutboxEntry>
): ResultOutboxEntry | null {
  const current = getEntry(uid, resultId);
  if (!current) {
    return null;
  }
  const next = {
    ...current,
    ...changes,
    // El contenido de la operación nunca se reescribe.
    payload: current.payload,
    snapshot: current.snapshot,
    operationId: current.operationId,
    baseRevision: current.baseRevision,
    revision: current.revision,
    resultId: current.resultId,
    updatedAt: nowIso(),
  };
  putEntry(next);
  return next;
}

export function markInflight(uid: string, resultId: string): ResultOutboxEntry | null {
  return patch(uid, resultId, { state: 'inflight' });
}

export function classifyError(error: unknown): ErrorClass {
  const code =
    typeof error === 'object' && error !== null
      ? String((error as { code?: string }).code ?? '')
      : String(error ?? '');
  if (code === 'integrity-mismatch') {
    return 'integrity';
  }
  if (
    code === 'permission-denied' ||
    code === 'invalid-argument' ||
    code === 'failed-precondition'
  ) {
    return 'invalid';
  }
  if (code === 'unauthenticated') {
    return 'session';
  }
  if (code === 'resource-exhausted') {
    return 'long-transient';
  }
  if (['unavailable', 'deadline-exceeded', 'network-request-failed', 'aborted'].includes(code)) {
    return 'transient';
  }
  return 'invalid';
}

/** Backoff exponencial 2/4/8… con tope de 5 min (15 min si es resource-exhausted). */
export function nextAttemptDelay(attempts: number, kind: ErrorClass = 'transient'): number {
  if (attempts < 1) {
    return 2000;
  }
  const cap = kind === 'long-transient' ? MAX_RESOURCE_BACKOFF_MS : MAX_BACKOFF_MS;
  return Math.min(cap, 1000 * 2 ** Math.min(attempts, 20));
}

/** Tras un fallo transitorio; el payload y el operationId siguen intactos. */
export function retryLater(
  uid: string,
  resultId: string,
  error: unknown
): ResultOutboxEntry | null {
  const kind = classifyError(error);
  if (kind === 'session' || kind === 'transient' || kind === 'long-transient') {
    const current = getEntry(uid, resultId);
    const attempts = (current?.attempts ?? 0) + 1;
    const code =
      typeof error === 'object' && error !== null
        ? String((error as { code?: string }).code ?? 'unknown')
        : 'unknown';
    return patch(uid, resultId, {
      state: 'pending',
      attempts,
      nextAttemptAt: new Date(Date.now() + nextAttemptDelay(attempts, kind)).toISOString(),
      lastError: { code, message: String((error as Error)?.message ?? code), at: nowIso() },
    });
  }
  return blockEntry(uid, resultId, error);
}

export function blockEntry(
  uid: string,
  resultId: string,
  error: unknown
): ResultOutboxEntry | null {
  const code =
    typeof error === 'object' && error !== null
      ? String((error as { code?: string }).code ?? 'unknown')
      : 'unknown';
  const message =
    code === 'integrity-mismatch'
      ? 'El servidor registra otra operación con este mismo identificador. Revisión manual.'
      : String((error as Error)?.message ?? code);
  return patch(uid, resultId, {
    state: 'blocked',
    lastError: { code, message, at: nowIso() },
  });
}

export function markConflict(
  uid: string,
  resultId: string,
  remote: Pick<CfGroupResult, 'revision' | 'updatedAt'>,
  remotePayload: CfGroupResult
): ResultOutboxEntry | null {
  return patch(uid, resultId, {
    state: 'conflict',
    conflict: {
      remoteRevision: remote.revision,
      remoteUpdatedAt: remote.updatedAt,
      remotePayload,
    },
    lastError: null,
  });
}

export function beginResolution(uid: string, resultId: string): ResultOutboxEntry | null {
  return patch(uid, resultId, { state: 'resolving' });
}

/** Reintento manual de un `blocked` (nunca de un `integrity-mismatch`). */
export function requeueBlocked(uid: string, resultId: string): ResultOutboxEntry | null {
  const entry = getEntry(uid, resultId);
  if (!entry || entry.state !== 'blocked' || entry.lastError?.code === 'integrity-mismatch') {
    return null;
  }
  return patch(uid, resultId, {
    state: 'pending',
    attempts: 0,
    nextAttemptAt: nowIso(),
    lastError: null,
  });
}

export function isEditable(entry: ResultOutboxEntry | null): boolean {
  return (
    !!entry &&
    !['conflict', 'resolving'].includes(entry.state) &&
    entry.lastError?.code !== 'integrity-mismatch'
  );
}

/**
 * «Conservar el mío»: operación NUEVA con el contenido del conflicto y
 * baseRevision de la revisión remota. No crea una segunda entrada.
 */
export function keepMine(
  uid: string,
  resultId: string,
  remote: Pick<CfGroupResult, 'revision'>
): ResultOutboxEntry | null {
  const current = getEntry(uid, resultId);
  if (!current || current.state !== 'conflict') {
    return null;
  }
  const operationId = newOperationId();
  // El operationId viaja dentro del documento: una resolución es operación nueva.
  const payload = {
    ...current.payload,
    operationId,
    revision: remote.revision + 1,
    updatedAt: nowIso(),
  };
  const entry: ResultOutboxEntry = {
    ...current,
    operationId,
    payload,
    revision: remote.revision + 1,
    baseRevision: remote.revision,
    state: 'pending',
    attempts: 0,
    nextAttemptAt: nowIso(),
    lastError: null,
    conflict: null,
    updatedAt: nowIso(),
  };
  putEntry(entry);
  return entry;
}

interface GroupResultMirror extends CfResult {
  /** Control interno del espejo: la revisión la manda el servidor, no `updatedAt`. */
  revision: number;
  /** Datos reales para mapa muscular; no compartidos en `cfGroups`. */
  movements?: CfMovement[];
  perExercise?: CfGroupPerExercise[];
}

/** Espejo personal de un resultado grupal. `session` no genera fila en `cfResults`. */
export async function writeMirror(
  entry: ResultOutboxEntry,
  remote?: Pick<CfGroupResult, 'revision' | 'updatedAt'>
): Promise<GroupResultMirror | null> {
  // Sesión sin WOD: espejo muscular solo si hay ejercicios reales por ejercicio.
  if (entry.payload.resultType === 'session' && (entry.payload.perExercise?.length ?? 0) === 0) {
    return null;
  }
  const privateFields =
    parse<PrivateResultFields>(storage()?.getItem(privateKey(entry.uid, entry.resultId)) ?? null) ??
    {};
  const payload = entry.payload;
  const wod = entry.snapshot.block?.wodSnapshot?.wod;
  const revision = remote?.revision ?? entry.revision;
  // La revisión viaja en la fila: si solo se devolviera al llamador, Dexie y
  // `users/{uid}/cfResults` no la tendrían y la política de descarga compararía
  // ceros. `GroupResultMirror` extiende CfResult sin tocar el esquema v29.
  const mirror: GroupResultMirror = {
    id: entry.resultId,
    date: payload.programDate,
    wodId: wod?.id,
    wodName: payload.wodName,
    format: payload.format as CfResult['format'],
    level: payload.level,
    scoreText: payload.scoreText,
    timeSec: payload.timeSec,
    rounds: payload.rounds,
    reps: payload.reps,
    loadText: payload.loadText,
    scalingNotes: payload.scalingNotes,
    rpe: privateFields.rpe,
    notes: privateFields.notes,
    isBenchmark: false,
    createdAt: payload.createdAt,
    updatedAt: remote?.updatedAt ?? payload.updatedAt,
    revision,
    movements: wod?.movements ?? [],
    perExercise: payload.perExercise,
  };
  const saved = await saveResult(mirror);
  return { ...saved, revision };
}

/**
 * «Conservar el remoto»: primero se escribe el espejo y se confirma; solo
 * después se retira la entrada. Si la escritura falla, el conflicto sigue ahí.
 */
export async function adoptRemote(
  uid: string,
  resultId: string,
  remote: CfGroupResult
): Promise<boolean> {
  const entry = getEntry(uid, resultId);
  if (!entry) {
    return false;
  }
  beginResolution(uid, resultId);
  try {
    await writeMirror({ ...entry, payload: remote, revision: remote.revision }, remote);
  } catch {
    patch(uid, resultId, { state: 'conflict' });
    return false;
  }
  removeEntry(uid, resultId);
  return true;
}

export function removeEntry(uid: string, resultId: string): void {
  const store = storage();
  store?.removeItem(entryKey(uid, resultId));
  store?.removeItem(privateKey(uid, resultId));
  writeIndex(
    uid,
    readIndex(uid).filter(id => id !== resultId)
  );
}

/** Al arrancar: `inflight` → `pending`; `resolving` → `conflict`; sin borrados. */
export function recoverQueue(uid: string): ResultOutboxEntry[] {
  return listEntries(uid).map(entry => {
    if (entry.state === 'inflight') {
      return patch(uid, entry.resultId, { state: 'pending', nextAttemptAt: nowIso() }) ?? entry;
    }
    if (entry.state === 'resolving') {
      return patch(uid, entry.resultId, { state: 'conflict' }) ?? entry;
    }
    return entry;
  });
}

export function dueEntries(uid: string, now = Date.now()): ResultOutboxEntry[] {
  return listEntries(uid).filter(
    entry => entry.state === 'pending' && Date.parse(entry.nextAttemptAt) <= now
  );
}
