import { currentUser } from '@/services/firebase/auth';
import { firebaseDb, isFirebaseConfigured } from '@/services/firebase/config';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  setDoc,
  where,
} from 'firebase/firestore';
import { getStaffContext } from './coachesService';
import { buildAttendanceId } from './resultIds';
import { resultContentMatches, sanitizePerExercise } from './resultPayload';
import type { CfGroupAttendance, CfGroupResult, CfGroupResultDetail } from './resultTypes';

/**
 * Resultados grupales compartidos (Etapa 3). No escribe en Dexie ni en
 * `users/{uid}`: el espejo personal lo gestiona la capa de outbox.
 *
 * La transacción hace UNA SOLA lectura del resultado; de ese mismo snapshot
 * salen `operationId`, `revision` y el contenido a comparar. `operationId` se
 * comprueba antes que `baseRevision` para distinguir un reenvío ya aplicado
 * de una operación nueva.
 */

const GROUPS = 'cfGroups';

export type SaveGroupResultOutcome =
  | { status: 'applied'; revision: number; operationId: string }
  | { status: 'already-applied'; revision: number; operationId: string }
  | { status: 'conflict'; remote: CfGroupResult | null }
  | { status: 'integrity-mismatch'; remote: CfGroupResult };

export interface SaveGroupResultInput {
  payload: CfGroupResult;
  detail: CfGroupResultDetail;
  /** 0 = alta; en una corrección, la revisión sobre la que se editó. */
  baseRevision: number;
}

function firestore() {
  if (!isFirebaseConfigured()) {
    throw new Error('Los resultados grupales necesitan una cuenta de Althea con conexión.');
  }
  return firebaseDb();
}

function requireUser(): User {
  const user = currentUser();
  if (!user) {
    throw new Error('Iniciá sesión para registrar resultados.');
  }
  return user;
}

export function resultsAvailable(): boolean {
  return isFirebaseConfigured() && !!currentUser();
}

export function isPermissionDenied(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: string }).code === 'permission-denied'
  );
}

function nowIso(): string {
  return new Date().toISOString();
}

function resultsPath(groupId: string): string {
  return `${GROUPS}/${groupId}/results`;
}

function detailsPath(groupId: string): string {
  return `${GROUPS}/${groupId}/resultDetails`;
}

function attendancePath(groupId: string): string {
  return `${GROUPS}/${groupId}/attendance`;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function resultFromDoc(data: Record<string, unknown>): CfGroupResult {
  return {
    resultId: str(data.resultId),
    groupId: str(data.groupId),
    athleteId: str(data.athleteId),
    weekStart: str(data.weekStart),
    programDate: str(data.programDate),
    dayIndex: num(data.dayIndex),
    versionId: str(data.versionId),
    versionNumber: num(data.versionNumber),
    blockId: str(data.blockId),
    resultType: data.resultType === 'session' ? 'session' : 'wod',
    wodName: str(data.wodName),
    format: str(data.format) as CfGroupResult['format'],
    status: data.status === 'partial' ? 'partial' : 'completed',
    level: (data.level as CfGroupResult['level']) || 'rx',
    scoreText: str(data.scoreText),
    timeSec: typeof data.timeSec === 'number' ? data.timeSec : undefined,
    rounds: typeof data.rounds === 'number' ? data.rounds : undefined,
    reps: typeof data.reps === 'number' ? data.reps : undefined,
    loadText: str(data.loadText) || undefined,
    scalingNotes: str(data.scalingNotes) || undefined,
    startedAt: str(data.startedAt) || undefined,
    finishedAt: str(data.finishedAt) || undefined,
    createdAt: str(data.createdAt),
    updatedAt: str(data.updatedAt),
    revision: num(data.revision),
    operationId: str(data.operationId),
    schemaVersion: num(data.schemaVersion),
    perExercise: sanitizePerExercise(data.perExercise),
  };
}

function attendanceFromDoc(data: Record<string, unknown>): CfGroupAttendance {
  return {
    groupId: str(data.groupId),
    athleteId: str(data.athleteId),
    date: str(data.date),
    weekStart: str(data.weekStart),
    absent: true,
    updatedAt: str(data.updatedAt),
    updatedBy: str(data.updatedBy),
  };
}

/**
 * Alta o corrección de un resultado y su snapshot. Reenvíos con el mismo
 * `operationId`: se confirman sin volver a escribir; si el contenido cambió,
 * se devuelve `integrity-mismatch` y el documento remoto queda intacto.
 */
export async function saveGroupResult(
  input: SaveGroupResultInput
): Promise<SaveGroupResultOutcome> {
  const user = requireUser();
  const { payload, detail, baseRevision } = input;
  if (payload.athleteId !== user.uid || detail.athleteId !== user.uid) {
    throw new Error('Solo podés registrar tu propio resultado.');
  }
  if (detail.resultId !== payload.resultId || detail.versionId !== payload.versionId) {
    throw new Error('El snapshot no corresponde al resultado.');
  }
  if (
    !Number.isInteger(baseRevision) ||
    baseRevision < 0 ||
    payload.revision !== baseRevision + 1
  ) {
    throw new Error('La revisión debe ser baseRevision + 1.');
  }
  const db = firestore();
  const resultRef = doc(db, resultsPath(payload.groupId), payload.resultId);
  const detailRef = doc(db, detailsPath(payload.groupId), payload.resultId);

  return runTransaction(db, async tx => {
    const snap = await tx.get(resultRef);
    if (!snap.exists()) {
      if (baseRevision !== 0) {
        return { status: 'conflict', remote: null } satisfies SaveGroupResultOutcome;
      }
      tx.set(resultRef, payload);
      tx.set(detailRef, detail);
      return {
        status: 'applied',
        revision: payload.revision,
        operationId: payload.operationId,
      } satisfies SaveGroupResultOutcome;
    }

    const remote = resultFromDoc(snap.data() as Record<string, unknown>);
    if (remote.operationId === payload.operationId) {
      if (resultContentMatches(payload, remote) && remote.revision === payload.revision) {
        return {
          status: 'already-applied',
          revision: remote.revision,
          operationId: remote.operationId,
        } satisfies SaveGroupResultOutcome;
      }
      return { status: 'integrity-mismatch', remote } satisfies SaveGroupResultOutcome;
    }
    if (baseRevision === 0 || remote.revision !== baseRevision) {
      return { status: 'conflict', remote } satisfies SaveGroupResultOutcome;
    }

    tx.set(resultRef, {
      ...payload,
      createdAt: remote.createdAt,
      updatedAt: nowIso(),
      revision: baseRevision + 1,
    });
    return {
      status: 'applied',
      revision: baseRevision + 1,
      operationId: payload.operationId,
    } satisfies SaveGroupResultOutcome;
  });
}

export async function getMyResult(
  groupId: string,
  resultId: string
): Promise<CfGroupResult | null> {
  const snap = await getDoc(doc(firestore(), resultsPath(groupId), resultId));
  if (!snap.exists()) {
    return null;
  }
  const result = resultFromDoc(snap.data() as Record<string, unknown>);
  return result.athleteId === requireUser().uid ? result : null;
}

export async function getResultDetail(
  groupId: string,
  resultId: string
): Promise<CfGroupResultDetail | null> {
  const snap = await getDoc(doc(firestore(), detailsPath(groupId), resultId));
  if (!snap.exists()) {
    return null;
  }
  const data = snap.data() as Record<string, unknown>;
  return {
    resultId: str(data.resultId),
    groupId: str(data.groupId),
    athleteId: str(data.athleteId),
    programDate: str(data.programDate),
    blockId: str(data.blockId),
    versionId: str(data.versionId),
    versionNumber: num(data.versionNumber),
    snapshot: (data.snapshot as CfGroupResultDetail['snapshot']) || {
      dayDate: str(data.programDate),
      dayKind: 'session',
    },
    createdAt: str(data.createdAt),
  };
}

/** El staff lista la semana completa; un atleta SIEMPRE filtra por su propio uid. */
export async function listWeekResults(
  groupId: string,
  weekStart: string,
  athleteId?: string
): Promise<CfGroupResult[]> {
  const staff = await getStaffContext(groupId);
  const user = requireUser();
  const effectiveAthleteId = staff?.isStaff ? athleteId : user.uid;
  const base = collection(firestore(), resultsPath(groupId));
  const constraints = effectiveAthleteId
    ? [where('weekStart', '==', weekStart), where('athleteId', '==', effectiveAthleteId)]
    : [where('weekStart', '==', weekStart)];
  const snap = await getDocs(query(base, ...constraints));
  return snap.docs
    .map(item => resultFromDoc(item.data() as Record<string, unknown>))
    .sort(
      (a, b) => a.programDate.localeCompare(b.programDate) || a.blockId.localeCompare(b.blockId)
    );
}

/** Ausencias propias de la semana; el atleta solo puede leer las suyas. */
export async function listMyAbsences(
  groupId: string,
  weekStart: string
): Promise<CfGroupAttendance[]> {
  const user = requireUser();
  const base = collection(firestore(), attendancePath(groupId));
  const snap = await getDocs(
    query(
      base,
      where('weekStart', '==', weekStart),
      where('athleteId', '==', user.uid),
      where('absent', '==', true)
    )
  );
  return snap.docs.map(item => attendanceFromDoc(item.data() as Record<string, unknown>));
}

async function requireGroupStaff(groupId: string): Promise<void> {
  const staff = await getStaffContext(groupId);
  if (!staff?.isStaff) {
    throw new Error('Solo el staff puede gestionar ausencias.');
  }
}

export async function markAbsence(attendance: CfGroupAttendance): Promise<void> {
  requireUser();
  await requireGroupStaff(attendance.groupId);
  const id = buildAttendanceId(attendance.athleteId, attendance.date);
  await setDoc(doc(firestore(), attendancePath(attendance.groupId), id), attendance);
}

export async function clearAbsence(
  groupId: string,
  athleteId: string,
  date: string
): Promise<void> {
  requireUser();
  await requireGroupStaff(groupId);
  await deleteDoc(doc(firestore(), attendancePath(groupId), buildAttendanceId(athleteId, date)));
}

export async function listAbsences(
  groupId: string,
  weekStart: string
): Promise<CfGroupAttendance[]> {
  await requireGroupStaff(groupId);
  const base = collection(firestore(), attendancePath(groupId));
  const snap = await getDocs(
    query(base, where('weekStart', '==', weekStart), where('absent', '==', true))
  );
  return snap.docs.map(item => attendanceFromDoc(item.data() as Record<string, unknown>));
}
