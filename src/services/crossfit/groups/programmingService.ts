import { currentUser } from '@/services/firebase/auth';
import { firebaseDb, isFirebaseConfigured } from '@/services/firebase/config';
import type { User } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, runTransaction, setDoc } from 'firebase/firestore';
import type { CfWod } from '../types';
import { getStaffContext } from './coachesService';
import { addDaysToLocalDate, isValidWeekStart, weekDays } from './programmingDates';
import type {
  CfGroupProgramBlock,
  CfGroupProgramDay,
  CfGroupProgramExercise,
  CfGroupProgramSession,
  CfGroupWeekDraft,
  CfGroupWeekPointer,
  CfGroupWeekVersion,
} from './programmingTypes';

/**
 * Servicio de programación semanal compartida.
 *
 * Datos compartidos en Firestore, independientes de Dexie y del
 * sincronizador privado `users/{uid}`. La fuente de verdad y los permisos
 * son las reglas de Firestore.
 */

const GROUPS = 'cfGroups';
const VERSIONS = 'versions';

function firestore() {
  if (!isFirebaseConfigured()) {
    throw new Error('La programación necesita una cuenta de Althea con conexión.');
  }
  return firebaseDb();
}

function requireUser(): User {
  const user = currentUser();
  if (!user) {
    throw new Error('Iniciá sesión para programar.');
  }
  return user;
}

export function programmingAvailable(): boolean {
  return isFirebaseConfigured() && !!currentUser();
}

function isPermissionDenied(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: string }).code === 'permission-denied'
  );
}

function nowIso(): string {
  return new Date().toISOString();
}

function draftPath(groupId: string, weekStart: string): string {
  return `cfGroups/${groupId}/weekDrafts/${weekStart}`;
}

function weekPath(groupId: string, weekStart: string): string {
  return `cfGroups/${groupId}/programWeeks/${weekStart}`;
}

function versionPath(groupId: string, weekStart: string, versionId: string): string {
  return `cfGroups/${groupId}/programWeeks/${weekStart}/versions/${versionId}`;
}

function weeksPath(groupId: string): string {
  return `cfGroups/${groupId}/programWeeks`;
}

function draftFromDoc(weekStart: string, data: Record<string, unknown>): CfGroupWeekDraft {
  const days = Array.isArray(data.days)
    ? data.days
        .filter((d): d is Record<string, unknown> => typeof d === 'object' && d !== null)
        .map((d, i) => dayFromDoc(d, i))
    : [];
  return {
    groupId: typeof data.groupId === 'string' ? data.groupId : '',
    ownerId: typeof data.ownerId === 'string' ? data.ownerId : '',
    weekStart: typeof data.weekStart === 'string' ? data.weekStart : weekStart,
    days,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : nowIso(),
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : '',
  };
}

function blockFromDoc(b: Record<string, unknown>, index: number): CfGroupProgramBlock {
  const raw = b.wodSnapshot as Record<string, unknown> | undefined;
  const wodSnapshot =
    raw && typeof raw === 'object' && raw !== null
      ? {
          snapshotId: typeof raw.snapshotId === 'string' ? raw.snapshotId : '',
          snapshotAt: typeof raw.snapshotAt === 'string' ? raw.snapshotAt : '',
          wod: (typeof raw.wod === 'object' && raw.wod !== null ? raw.wod : {}) as CfWod,
        }
      : undefined;
  return {
    id: typeof b.id === 'string' && b.id ? b.id : `b${index}`,
    type: blockTypeOf(b.type),
    title: typeof b.title === 'string' ? b.title : '',
    content: typeof b.content === 'string' ? b.content : '',
    order: typeof b.order === 'number' ? b.order : index,
    ...(wodSnapshot ? { wodSnapshot } : {}),
  };
}

function blockTypeOf(
  value: unknown
): 'warmup' | 'mobility' | 'skill' | 'strength' | 'wod' | 'cooldown' {
  const valid: ('warmup' | 'mobility' | 'skill' | 'strength' | 'wod' | 'cooldown')[] = [
    'warmup',
    'mobility',
    'skill',
    'strength',
    'wod',
    'cooldown',
  ];
  const v = typeof value === 'string' ? value : '';
  return (valid.includes(v as (typeof valid)[number]) ? v : 'wod') as
    'warmup' | 'mobility' | 'skill' | 'strength' | 'wod' | 'cooldown';
}

function sessionFromDoc(s: Record<string, unknown>): CfGroupProgramSession {
  const blocks = Array.isArray(s.blocks)
    ? s.blocks
        .filter((b): b is Record<string, unknown> => typeof b === 'object' && b !== null)
        .map((b, i) => blockFromDoc(b, i))
    : [];
  return {
    title: typeof s.title === 'string' ? s.title : '',
    objective: typeof s.objective === 'string' ? s.objective : '',
    estimatedDurationMin: typeof s.estimatedDurationMin === 'number' ? s.estimatedDurationMin : 60,
    equipment: Array.isArray(s.equipment)
      ? s.equipment.filter((e): e is string => typeof e === 'string')
      : [],
    instructions: Array.isArray(s.instructions)
      ? s.instructions.filter((i): i is string => typeof i === 'string')
      : [],
    blocks,
    exercises: exercisesFromDoc(s.exercises),
  };
}

function numberOpt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function exercisesFromDoc(value: unknown): CfGroupProgramExercise[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((e): e is Record<string, unknown> => typeof e === 'object' && e !== null)
    .map((e, i) => ({
      id: typeof e.id === 'string' && e.id ? e.id : `e${i}`,
      ...(typeof e.exerciseId === 'string' ? { exerciseId: e.exerciseId } : {}),
      ...(typeof e.cfMovementId === 'string' ? { cfMovementId: e.cfMovementId } : {}),
      name: typeof e.name === 'string' ? e.name : '',
      order: typeof e.order === 'number' ? e.order : i,
      ...(numberOpt(e.targetSets) !== undefined ? { targetSets: numberOpt(e.targetSets) } : {}),
      ...(numberOpt(e.targetReps) !== undefined ? { targetReps: numberOpt(e.targetReps) } : {}),
      ...(numberOpt(e.targetRounds) !== undefined
        ? { targetRounds: numberOpt(e.targetRounds) }
        : {}),
      ...(typeof e.targetLoadText === 'string' ? { targetLoadText: e.targetLoadText } : {}),
      ...(numberOpt(e.targetLoadKg) !== undefined
        ? { targetLoadKg: numberOpt(e.targetLoadKg) }
        : {}),
      ...(numberOpt(e.targetDistanceM) !== undefined
        ? { targetDistanceM: numberOpt(e.targetDistanceM) }
        : {}),
      ...(numberOpt(e.restSec) !== undefined ? { restSec: numberOpt(e.restSec) } : {}),
      ...(typeof e.notes === 'string' ? { notes: e.notes } : {}),
    }))
    .sort((a, b) => a.order - b.order);
}

function dayFromDoc(d: Record<string, unknown>, index: number): CfGroupProgramDay {
  const loadState = loadStateOf(d.loadState);
  return {
    dayIndex: typeof d.dayIndex === 'number' ? d.dayIndex : index,
    date: typeof d.date === 'string' ? d.date : '',
    kind: dayKindOf(d.kind),
    ...(loadState ? { loadState } : {}),
    session:
      d.session && typeof d.session === 'object'
        ? sessionFromDoc(d.session as Record<string, unknown>)
        : undefined,
  };
}

function dayToDoc(day: CfGroupProgramDay): Record<string, unknown> {
  // Firestore rechaza `undefined`: se omite la clave en días sin sesión.
  return {
    dayIndex: day.dayIndex,
    date: day.date,
    kind: day.kind,
    ...(day.loadState ? { loadState: day.loadState } : {}),
    ...(day.session
      ? {
          session: {
            title: day.session.title,
            objective: day.session.objective,
            estimatedDurationMin: day.session.estimatedDurationMin,
            equipment: [...day.session.equipment],
            instructions: [...day.session.instructions],
            exercises: (day.session.exercises ?? []).map(exerciseToDoc),
            blocks: day.session.blocks.map(b => ({
              id: b.id,
              type: b.type,
              title: b.title,
              content: b.content,
              order: b.order,
              ...(b.wodSnapshot ? { wodSnapshot: { ...b.wodSnapshot } } : {}),
            })),
          },
        }
      : {}),
  };
}

function dayKindOf(value: unknown): 'rest' | 'recovery' | 'session' {
  const valid: ('rest' | 'recovery' | 'session')[] = ['rest', 'recovery', 'session'];
  const v = typeof value === 'string' ? value : '';
  return (valid.includes(v as (typeof valid)[number]) ? v : 'rest') as
    'rest' | 'recovery' | 'session';
}

export function versionFromDoc(
  weekStart: string,
  data: Record<string, unknown>
): CfGroupWeekVersion {
  const effectiveWeekStart = typeof data.weekStart === 'string' ? data.weekStart : weekStart;
  const rawDays = Array.isArray(data.days) ? data.days : [];
  if (rawDays.length !== 7) {
    throw new Error(`Versión publicada corrupta: se esperaban 7 días, hay ${rawDays.length}.`);
  }
  const days = rawDays.map((d, index) => strictDay(d, index, effectiveWeekStart));
  return {
    groupId: typeof data.groupId === 'string' ? data.groupId : '',
    weekStart: effectiveWeekStart,
    versionId: typeof data.versionId === 'string' ? data.versionId : '',
    versionNumber: typeof data.versionNumber === 'number' ? data.versionNumber : 1,
    publishedAt: typeof data.publishedAt === 'string' ? data.publishedAt : nowIso(),
    publishedBy: typeof data.publishedBy === 'string' ? data.publishedBy : '',
    days,
  };
}

const VALID_KINDS = ['rest', 'recovery', 'session'] as const;
const VALID_BLOCKS = ['warmup', 'mobility', 'skill', 'strength', 'wod', 'cooldown'] as const;
const VALID_LOAD_STATES = ['NORMAL', 'SOBRECARGA', 'CARGA_REDUCIDA', 'CARGA_CERO'] as const;

function loadStateOf(value: unknown): (typeof VALID_LOAD_STATES)[number] | undefined {
  return typeof value === 'string' && (VALID_LOAD_STATES as readonly string[]).includes(value)
    ? (value as (typeof VALID_LOAD_STATES)[number])
    : undefined;
}

function exerciseToDoc(exercise: CfGroupProgramExercise): Record<string, unknown> {
  return {
    id: exercise.id,
    ...(exercise.exerciseId ? { exerciseId: exercise.exerciseId } : {}),
    ...(exercise.cfMovementId ? { cfMovementId: exercise.cfMovementId } : {}),
    name: exercise.name,
    order: exercise.order,
    ...(exercise.targetSets !== undefined ? { targetSets: exercise.targetSets } : {}),
    ...(exercise.targetReps !== undefined ? { targetReps: exercise.targetReps } : {}),
    ...(exercise.targetRounds !== undefined ? { targetRounds: exercise.targetRounds } : {}),
    ...(exercise.targetLoadText ? { targetLoadText: exercise.targetLoadText } : {}),
    ...(exercise.targetLoadKg !== undefined ? { targetLoadKg: exercise.targetLoadKg } : {}),
    ...(exercise.targetDistanceM !== undefined
      ? { targetDistanceM: exercise.targetDistanceM }
      : {}),
    ...(exercise.restSec !== undefined ? { restSec: exercise.restSec } : {}),
    ...(exercise.notes ? { notes: exercise.notes } : {}),
  };
}

function strictDay(d: unknown, index: number, weekStart: string): CfGroupProgramDay {
  if (typeof d !== 'object' || d === null) {
    throw new Error(`Día ${index + 1} inválido en versión publicada.`);
  }
  const day = d as Record<string, unknown>;
  if (day.dayIndex !== index) {
    throw new Error(`Día ${index + 1}: índice incorrecto en versión publicada.`);
  }
  const expectedDate = addDaysToLocalDate(weekStart, index);
  if (day.date !== expectedDate) {
    throw new Error(`Día ${index + 1}: fecha incorrecta en versión publicada.`);
  }
  const kind = day.kind;
  if (typeof kind !== 'string' || !(VALID_KINDS as readonly string[]).includes(kind)) {
    throw new Error(`Día ${index + 1}: tipo desconocido en versión publicada.`);
  }
  if (kind === 'session') {
    const s = day.session;
    if (typeof s !== 'object' || s === null) {
      throw new Error(`Día ${index + 1}: sesión inválida.`);
    }
    const ses = s as Record<string, unknown>;
    if (typeof ses.title !== 'string' || !Array.isArray(ses.blocks)) {
      throw new Error(`Día ${index + 1}: estructura de sesión inválida.`);
    }
    ses.blocks.forEach((b, bi) => {
      if (typeof b !== 'object' || b === null) {
        throw new Error(`Día ${index + 1} bloque ${bi + 1}: inválido.`);
      }
      const block = b as Record<string, unknown>;
      if (
        typeof block.id !== 'string' ||
        typeof block.order !== 'number' ||
        typeof block.type !== 'string' ||
        !(VALID_BLOCKS as readonly string[]).includes(block.type)
      ) {
        throw new Error(`Día ${index + 1} bloque ${bi + 1}: estructura inválida.`);
      }
    });
  }
  return dayFromDoc(day, index);
}

function pointerFromDoc(weekStart: string, data: Record<string, unknown>): CfGroupWeekPointer {
  return {
    weekStart: typeof data.weekStart === 'string' ? data.weekStart : weekStart,
    currentVersionId: typeof data.currentVersionId === 'string' ? data.currentVersionId : '',
    currentVersionNumber:
      typeof data.currentVersionNumber === 'number' ? data.currentVersionNumber : 1,
    publishedAt: typeof data.publishedAt === 'string' ? data.publishedAt : nowIso(),
    publishedBy: typeof data.publishedBy === 'string' ? data.publishedBy : '',
  };
}

// ---------- Validación ----------

export function validateDraft(draft: CfGroupWeekDraft, weekStart: string): string | null {
  if (!isValidWeekStart(weekStart)) {
    return 'Semana inválida.';
  }
  if (draft.weekStart !== weekStart) {
    return 'La semana del borrador no coincide.';
  }
  if (!Array.isArray(draft.days) || draft.days.length !== 7) {
    return 'La semana debe tener exactamente siete días.';
  }
  const expected = weekDays(weekStart);
  for (let i = 0; i < 7; i++) {
    const day = draft.days[i];
    if (!day || typeof day !== 'object') {
      return `Día ${i + 1} inválido.`;
    }
    if (day.dayIndex !== i) {
      return `El día ${i + 1} tiene índice incorrecto.`;
    }
    if (day.date !== expected[i]) {
      return `La fecha del día ${i + 1} no corresponde a la semana.`;
    }
    if (day.kind !== 'rest' && day.kind !== 'recovery' && day.kind !== 'session') {
      return `El tipo del día ${i + 1} no es válido.`;
    }
    if (day.kind === 'session' && day.session) {
      const s = day.session;
      if (!s.title || !s.title.trim()) {
        return `El día ${i + 1} necesita título de sesión.`;
      }
      if (!Array.isArray(s.blocks) || s.blocks.length === 0) {
        return `El día ${i + 1} necesita al menos un bloque.`;
      }
    }
  }
  return null;
}

// ---------- Borrador ----------

export async function getWeekDraft(
  groupId: string,
  weekStart: string
): Promise<CfGroupWeekDraft | null> {
  if (!isValidWeekStart(weekStart)) {
    return null;
  }
  try {
    const snap = await getDoc(doc(firestore(), draftPath(groupId, weekStart)));
    return snap.exists() ? draftFromDoc(weekStart, snap.data()) : null;
  } catch (error) {
    if (isPermissionDenied(error)) {
      return null;
    }
    throw error;
  }
}

export async function saveWeekDraft(draft: CfGroupWeekDraft): Promise<void> {
  const user = requireUser();
  const invalid = validateDraft(draft, draft.weekStart);
  if (invalid) {
    throw new Error(invalid);
  }
  const staff = await getStaffContext(draft.groupId);
  if (!staff?.isStaff) {
    throw new Error('Solo el staff puede editar el borrador.');
  }
  if (draft.ownerId !== staff.ownerId) {
    throw new Error('El borrador no pertenece al grupo.');
  }
  const now = nowIso();
  await setDoc(doc(firestore(), draftPath(draft.groupId, draft.weekStart)), {
    ...draft,
    days: draft.days.map(dayToDoc),
    updatedAt: now,
    updatedBy: user.uid,
  });
}

// ---------- Publicación ----------

export async function publishWeekDraft(
  groupId: string,
  weekStart: string
): Promise<CfGroupWeekVersion> {
  const user = requireUser();
  if (!isValidWeekStart(weekStart)) {
    throw new Error('Semana inválida.');
  }
  const staff = await getStaffContext(groupId);
  if (!staff?.isStaff) {
    throw new Error('Solo el staff puede publicar.');
  }
  const db = firestore();
  const groupRef = doc(db, GROUPS, groupId);
  const draftRef = doc(db, draftPath(groupId, weekStart));
  const weekRef = doc(db, weekPath(groupId, weekStart));
  const versionsCol = collection(db, weekPath(groupId, weekStart), VERSIONS);

  await runTransaction(db, async tx => {
    const [groupSnap, draftSnap, weekSnap] = await Promise.all([
      tx.get(groupRef),
      tx.get(draftRef),
      tx.get(weekRef),
    ]);
    if (!groupSnap.exists()) {
      throw new Error('El grupo ya no existe.');
    }
    if (!draftSnap.exists()) {
      throw new Error('No existe un borrador para publicar.');
    }
    const draft = draftFromDoc(weekStart, draftSnap.data());
    if (draft.ownerId !== staff.ownerId) {
      throw new Error('El borrador no pertenece al grupo.');
    }
    const invalid = validateDraft(draft, weekStart);
    if (invalid) {
      throw new Error(invalid);
    }

    const nextVersion = weekSnap.exists()
      ? ((weekSnap.data() as Record<string, unknown>).currentVersionNumber as number) + 1
      : 1;
    const versionRef = doc(versionsCol);
    const publishedAt = nowIso();

    const daysForVersion = draft.days.map(dayToDoc);

    tx.set(versionRef, {
      groupId,
      weekStart,
      versionId: versionRef.id,
      versionNumber: nextVersion,
      publishedBy: user.uid,
      publishedAt,
      days: daysForVersion,
    });
    tx.set(
      weekRef,
      {
        weekStart,
        currentVersionId: versionRef.id,
        currentVersionNumber: nextVersion,
        publishedBy: user.uid,
        publishedAt,
      },
      { merge: true }
    );
  });

  const version = await getPublishedWeek(groupId, weekStart);
  if (!version) {
    throw new Error('No se pudo leer la versión publicada.');
  }
  return version;
}

// ---------- Lectura publicada ----------

export async function getPublishedWeek(
  groupId: string,
  weekStart: string
): Promise<CfGroupWeekVersion | null> {
  try {
    const weekSnap = await getDoc(doc(firestore(), weekPath(groupId, weekStart)));
    if (!weekSnap.exists()) {
      return null;
    }
    const pointer = pointerFromDoc(weekStart, weekSnap.data());
    if (!pointer.currentVersionId) {
      return null;
    }
    const versionSnap = await getDoc(
      doc(firestore(), versionPath(groupId, weekStart, pointer.currentVersionId))
    );
    if (!versionSnap.exists()) {
      return null;
    }
    return versionFromDoc(weekStart, versionSnap.data());
  } catch (error) {
    if (isPermissionDenied(error)) {
      return null;
    }
    throw error;
  }
}

export async function listPublishedWeeks(groupId: string): Promise<CfGroupWeekPointer[]> {
  const snap = await getDocs(collection(firestore(), weeksPath(groupId)));
  return snap.docs
    .map(d => pointerFromDoc(d.id, d.data()))
    .sort((a, b) => b.weekStart.localeCompare(a.weekStart));
}

// ---------- Copia / duplicación ----------

export async function copyWeekToDraft(input: {
  sourceGroupId: string;
  sourceWeekStart: string;
  targetGroupId: string;
  targetWeekStart: string;
}): Promise<void> {
  const user = requireUser();
  if (!isValidWeekStart(input.targetWeekStart)) {
    throw new Error('Semana de destino inválida.');
  }
  if (!isValidWeekStart(input.sourceWeekStart)) {
    throw new Error('Semana de origen inválida.');
  }

  // Staff verificado contra el documento real del grupo, no por
  // sourceDraft.ownerId ni por publishedBy. Aplica a origen y destino.
  const sourceStaff = await getStaffContext(input.sourceGroupId);
  if (!sourceStaff?.isStaff) {
    throw new Error('No sos staff de la programación de origen.');
  }
  const targetStaff = await getStaffContext(input.targetGroupId);
  if (!targetStaff?.isStaff) {
    throw new Error('No sos staff del grupo de destino.');
  }

  // Origen: preferir borrador, si no existe usar la última publicación.
  let sourceDraft = await getWeekDraft(input.sourceGroupId, input.sourceWeekStart);
  if (!sourceDraft) {
    const published = await getPublishedWeek(input.sourceGroupId, input.sourceWeekStart);
    if (!published) {
      throw new Error('No hay programación de origen para copiar.');
    }
    sourceDraft = {
      groupId: input.sourceGroupId,
      ownerId: sourceStaff.ownerId,
      weekStart: input.sourceWeekStart,
      days: published.days.map((d, i) => ({
        dayIndex: i,
        date: addDaysToLocalDate(input.sourceWeekStart, i),
        kind: d.kind,
        ...(d.loadState ? { loadState: d.loadState } : {}),
        session: d.session,
      })),
      updatedAt: nowIso(),
      updatedBy: user.uid,
    };
  }

  const targetDraft: CfGroupWeekDraft = {
    groupId: input.targetGroupId,
    ownerId: targetStaff.ownerId,
    weekStart: input.targetWeekStart,
    days: sourceDraft.days.map((d, i) => ({
      dayIndex: i,
      date: addDaysToLocalDate(input.targetWeekStart, i),
      kind: d.kind,
      ...(d.loadState ? { loadState: d.loadState } : {}),
      session: d.session
        ? {
            title: d.session.title,
            objective: d.session.objective,
            estimatedDurationMin: d.session.estimatedDurationMin,
            equipment: [...d.session.equipment],
            instructions: [...d.session.instructions],
            exercises: (d.session.exercises ?? []).map(e => ({ ...e })),
            blocks: d.session.blocks.map(b => ({
              id: b.id,
              type: b.type,
              title: b.title,
              content: b.content,
              order: b.order,
              ...(b.wodSnapshot ? { wodSnapshot: { ...b.wodSnapshot } } : {}),
            })),
          }
        : undefined,
    })),
    updatedAt: nowIso(),
    updatedBy: user.uid,
  };
  await saveWeekDraft(targetDraft);
}
