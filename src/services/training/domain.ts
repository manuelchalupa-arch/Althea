// CAPA DOMINIO OFICIAL — módulo Entrenamiento (Althea)
// Única nomenclatura: SessionStatus / SessionExerciseStatus / SetRecordStatus / SetType.
// Planificación (Routine*) ≠ Ejecución (TrainingSession*) ≠ Historial (ExerciseHistoryEntry).

export type SessionStatus =
  | 'PLANNED'
  | 'READY'
  | 'IN_PROGRESS'
  | 'PAUSED'
  | 'COMPLETING'
  | 'COMPLETED'
  | 'PARTIAL'
  | 'CANCELLED'
  | 'ABANDONED';

export type SessionExerciseStatus =
  'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'PARTIAL' | 'SKIPPED' | 'REPLACED' | 'EXTRA';

export type SetRecordStatus = 'PENDING' | 'COMPLETED' | 'SKIPPED';

export type SetType =
  | 'NORMAL'
  | 'ASCENDING'
  | 'DESCENDING'
  | 'PYRAMID_ASCENDING'
  | 'PYRAMID_DESCENDING'
  | 'PYRAMID_FULL'
  | 'DROP_SET'
  | 'NEGATIVE' // repeticiones excéntricas / negativas (temporalmente restauradas en forma simple)
  | 'CUSTOM';

export type SessionEventType =
  | 'SESSION_CREATED'
  | 'SESSION_STARTED'
  | 'SESSION_PAUSED'
  | 'SESSION_RESUMED'
  | 'EXERCISE_STARTED'
  | 'SET_COMPLETED'
  | 'SET_SKIPPED'
  | 'EXERCISE_MODIFIED'
  | 'EXERCISE_REPLACED'
  | 'EXERCISE_SKIPPED'
  | 'EXERCISE_ADDED'
  | 'SESSION_COMPLETING'
  | 'SESSION_COMPLETED'
  | 'SESSION_PARTIAL'
  | 'SESSION_CANCELLED'
  | 'SESSION_ABANDONED';

// ---- Matriz única de transiciones (spec §4). No duplicar.
export const SESSION_TRANSITIONS: Record<SessionStatus, SessionStatus[]> = {
  PLANNED: ['READY'],
  READY: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['PAUSED', 'COMPLETING', 'CANCELLED', 'ABANDONED'],
  PAUSED: ['IN_PROGRESS', 'COMPLETING', 'CANCELLED', 'ABANDONED'],
  COMPLETING: ['COMPLETED', 'PARTIAL'],
  COMPLETED: [],
  PARTIAL: [],
  CANCELLED: [],
  ABANDONED: [],
};

export function canTransitionSession(from: SessionStatus, to: SessionStatus): boolean {
  return (SESSION_TRANSITIONS[from] ?? []).includes(to);
}

export function assertTransitionSession(from: SessionStatus, to: SessionStatus): void {
  if (!canTransitionSession(from, to)) {
    throw new Error(`Transición inválida: ${from} → ${to}`);
  }
}

// ---- Entidades oficiales (§29-31, §44)
export interface DayChange {
  reason: string;
  comment?: string;
  at: string;
}

export interface TrainingSession {
  id: string;
  sessionId: string;
  userId: string;
  routineId: string;
  cycleId?: string;
  weekId?: string;
  weekNumber?: number;
  plannedDay: number | null;
  plannedDayName?: string | null;
  actualDay: number | null;
  actualDayName?: string | null;
  calendarDate: string;
  routineName?: string;
  sessionStatus: SessionStatus;
  startedAt?: string;
  pausedAt?: string;
  resumedAt?: string;
  completingAt?: string;
  completedAt?: string;
  cancelledAt?: string;
  abandonedAt?: string;
  endedAt?: string;
  totalPausedDurationSec?: number;
  currentExerciseId?: string;
  currentExerciseIndex?: number;
  currentSetIndex?: number;
  resumeCount?: number;
  plannedExerciseCount?: number;
  completedExerciseCount?: number;
  skippedExerciseCount?: number;
  modifiedExerciseCount?: number;
  replacedExerciseCount?: number;
  extraExerciseCount?: number;
  plannedSets?: number;
  completedSets?: number;
  totalReps?: number;
  totalVolume?: number;
  plannedMuscleGroups?: string[];
  actualMuscleGroups?: string[];
  dayChange?: DayChange;
  generalObservation?: string;
  cancelReason?: string;
  cancelComment?: string;
  abandonReason?: string;
  abandonComment?: string;
  surveyId?: string;
  createdAt: string;
  updatedAt: string;
  isDemo?: boolean;
}

// Plan POR SERIE: cada serie lleva sus propios reps/weight. `weight: null`
// significa "sin peso informado" (bodyweight, ejercicio sin carga) y NUNCA 0.
export interface PlannedSetSnapshot {
  order: number;
  /** P1 DURATION: duraci?n objetivo por serie (segundos). */
  targetDurationSec?: number;
  reps: number;
  weight: number | null;
  setType?: SetType;
}

export interface SessionExercise {
  /** P1: modalidad efectiva. */
  measurementMode?: 'WEIGHT_REPS' | 'REPS' | 'DURATION';
  sessionExerciseId: string;
  sessionId: string;
  exerciseId: string;
  // Nombre legible congelado al crear/la sesión. Sin él, la UI depende de
  // db.exercises (solo semillas locales) y termina mostrando el id crudo.
  exerciseName?: string;
  routineExerciseId?: string;
  order: number;
  planned: boolean;
  completed: boolean;
  status: SessionExerciseStatus;
  plannedSetCount: number;
  actualSetCount: number;
  plannedSets: PlannedSetSnapshot[];
  /** Descanso planificado ENTRE SERIES para ESTE ejercicio (segundos). Viene de la rutina. */
  restSec?: number;
  /** Descanso planificado ENTRE EJERCICIOS (segundos). Viene de la rutina. Se aplica al terminar este ejercicio y pasar al siguiente. */
  restBetweenExercisesSec?: number;
  /** Transición corta al pasar al siguiente ejercicio DENTRO del mismo bloque de superserie (segundos). */
  transitionRestSec?: number;
  /** Tipo de serie planificado a nivel ejercicio (resumen; cada serie lleva su propio setType). */
  seriesType?: SetType;
  /** Tempo planificado (ej. "3-1-1"). Texto, no se interpreta. */
  tempo?: string;
  /** RIR / RPE objetivo planificados en la rutina. */
  targetRir?: number;
  targetRpe?: number;
  /** Notas de la rutina para este ejercicio. */
  notes?: string;
  /** Superserie: id del bloque (aditivo; sin él, ejercicio suelto). */
  supersetId?: string | null;
  /** Posición dentro del bloque de superserie (0-based, orden de ejecución). */
  supersetOrder?: number | null;
  actualSets?: Array<{ order: number; reps: number; weight: number | null; setType?: SetType }>;
  replacement?: ExerciseReplacement;
  negatives?: NegativeSet;
  observation?: ExerciseObservation;
  skipReason?: string;
  skipComment?: string;
  createdAt: string;
  updatedAt: string;
  isDemo?: boolean;
}

export interface SetRecord {
  setRecordId: string;
  sessionId: string;
  sessionExerciseId: string;
  exerciseId: string;
  order: number;
  setType: SetType;
  plannedReps: number;
  // null = sin peso informado. Nunca se persiste "" ni 0 por conversión.
  plannedWeight: number | null;
  /** Opcional: las series DURATION no tienen repeticiones. */
  actualReps?: number;
  actualWeight: number | null;
  /** P1 DURATION: duraci?n real (seg). */
  actualDurationSec?: number;
  /** P1 DURATION. */
  finishReason?: 'target_reached' | 'finished_early';
  /** P1: modalidad. */
  measurementMode?: 'WEIGHT_REPS' | 'REPS' | 'DURATION';
  /** P1: n?mero de serie. */
  setNumber?: number;
  status: SetRecordStatus;
  observation?: string;
  obs?: string;
  /**
   * Valor + unidad tal cual los escribió la persona (ej: "45 lb", "2 placas").
   * El dato canónico es kg (`actualWeight`); este campo conserva el original.
   */
  actualLoadText?: string;
  /** Modo R marcado al confirmar la serie (uso puntual de ese modo). */
  modeR?: boolean;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
  // Compat: código legacy usa weight/reps/skipped como alias
  weight?: number | null;
  reps?: number;
  skipped?: boolean;
  isDemo?: boolean;
}

export interface NegativeSet {
  negativeSetId: string;
  sessionId: string;
  sessionExerciseId: string;
  exerciseId: string;
  quantity: number;
  weight: number;
  observation?: string;
  createdAt: string;
  isDemo?: boolean;
}

export interface ExerciseObservation {
  observationId: string;
  sessionId: string;
  sessionExerciseId?: string;
  exerciseId?: string;
  text: string;
  note?: string;
  type?: string;
  createdAt: string;
  updatedAt: string;
  isDemo?: boolean;
}

export interface ExerciseReplacement {
  replacementId: string;
  sessionId: string;
  sessionExerciseId: string;
  originalExerciseId: string;
  replacementExerciseId: string;
  reason: string;
  comment?: string;
  createdAt: string;
  isDemo?: boolean;
}

export interface SessionEvent {
  eventId: string;
  sessionId: string;
  type: SessionEventType;
  fromStatus?: SessionStatus;
  toStatus?: SessionStatus;
  timestamp: string;
  metadata?: Record<string, unknown>;
  isDemo?: boolean;
}

export interface PostWorkoutSurvey {
  surveyId: string;
  sessionId: string;
  userId: string;
  calendarDate: string;
  sessionRating: number; // 1–5: cómo fue la sesión
  pain: number; // 0 = sin dolor, 1 = con dolor
  painZone?: string; // zona del dolor (si pain=1)
  painDetail?: string; // descripción del dolor (si pain=1)
  comment?: string; // observación libre
  /** RPE opcional de la sesión (1-10). Solo ajusta la carga interna. */
  rpe?: number;
  createdAt: string;
  // Legacy fields (kept for backwards compat reads, not written)
  energy?: number;
  fatigue?: number;
  mood?: number;
  motivation?: number;
  perceivedExertion?: number;
  stress?: number;
  painArea?: string;
  painObservation?: string;
  isDemo?: boolean;
}

export function validateSurvey(s: Partial<PostWorkoutSurvey>): string[] {
  const errs: string[] = [];
  const range = (v: unknown, lo: number, hi: number) => typeof v === 'number' && v >= lo && v <= hi;
  if (!range(s.sessionRating, 1, 5)) {
    errs.push('sessionRating 1–5');
  }
  if (s.pain !== 0 && s.pain !== 1) {
    errs.push('pain 0 o 1');
  }
  if (s.pain === 1 && !(s.painZone || '').trim()) {
    errs.push('painZone requerido si hay dolor');
  }
  if (s.rpe !== undefined && !range(s.rpe, 1, 10)) {
    errs.push('rpe 1-10');
  }
  return errs;
}

export interface ExerciseHistoryEntry {
  userId: string;
  exerciseId: string;
  sessionId: string;
  calendarDate: string;
  order: number;
  reps: number;
  weight: number;
  volume: number;
  setType: SetType;
}

export interface MuscleTrainingMetric {
  userId: string;
  muscle: string;
  calendarDate: string;
  sessionId: string;
  sets: number;
  reps: number;
  volume: number;
}

// Identidad estable de serie: mismo sessionExercise + orden => mismo id (idempotente ante recargas).
export function setRecordIdFor(sessionExerciseId: string, order: number): string {
  return `${sessionExerciseId}:set:${order}`;
}

// Validación de integridad antes de cerrar (§12).
export function validateBeforeFinish(s: TrainingSession, exercises: SessionExercise[]): string[] {
  const errs: string[] = [];
  if (!s.sessionId) {
    errs.push('READY sin sessionId');
  }
  if (!s.routineId) {
    errs.push('IN_PROGRESS sin rutina');
  }
  if (!s.startedAt && (s.sessionStatus === 'COMPLETED' || s.sessionStatus === 'PARTIAL')) {
    errs.push('COMPLETED sin startedAt');
  }
  if (
    s.sessionStatus === 'PARTIAL' &&
    !exercises.some(e => e.status === 'SKIPPED' || e.status === 'PARTIAL' || e.status === 'PENDING')
  ) {
    errs.push('PARTIAL sin pendientes identificados');
  }
  return errs;
}
