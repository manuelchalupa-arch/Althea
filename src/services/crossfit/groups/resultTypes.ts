/**
 * Resultados de ejecución grupal (Etapa 3). Tipos aditivos: no modifican
 * `CfResult`, Dexie v29 ni el modelo de programación de Etapa 2.
 *
 * Firestore:
 *   cfGroups/{groupId}/results/{resultId}          -> resumen compartido
 *   cfGroups/{groupId}/resultDetails/{resultId}    -> snapshot inmutable
 *   cfGroups/{groupId}/attendance/{athleteId}__{date}
 *
 * `notes` y `rpe` no existen en estos documentos: viven solo en el espejo
 * personal `cfResults` y en `users/{uid}/cfResults`.
 */

import type { CfFormat, CfLevel } from '../types';
import type { CfGroupDayKind, CfGroupProgramBlock } from './programmingTypes';

export type CfGroupResultType = 'wod' | 'session';
export type CfGroupResultStatus = 'completed' | 'partial';
export type CfGroupResultFormat = CfFormat | 'none';
/** Estado del panel del entrenador, en orden de prevalencia. */
export type CfGroupParticipation = 'registered' | 'absent' | 'none';

export const RESULT_SCHEMA_VERSION = 1;
export const RESULT_MAX_SCORE_LENGTH = 120;
export const RESULT_MAX_NOTES_LENGTH = 300;
export const SNAPSHOT_MAX_BYTES = 100 * 1024;
export const OPERATION_ID_PATTERN = /^op_[A-Za-z0-9_-]{8,64}$/;

export type CfGroupPerExerciseStatus = 'completed' | 'partial' | 'skipped';

/** Actual por ejercicio; no contiene `notes` ni `rpe` privados. */
export interface CfGroupPerExercise {
  blockId: string;
  exerciseId?: string;
  cfMovementId?: string;
  name: string;
  ok: boolean;
  status: CfGroupPerExerciseStatus;
  plannedSets?: number;
  actualSets?: number;
  plannedReps?: number;
  actualReps?: number;
  plannedRounds?: number;
  actualRounds?: number;
  timeSec?: number;
  loadText?: string;
  loadKg?: number;
  distanceM?: number;
  scalingNotes?: string;
}

export interface CfGroupResult {
  resultId: string;
  groupId: string;
  athleteId: string;
  weekStart: string;
  programDate: string;
  dayIndex: number;
  versionId: string;
  versionNumber: number;
  blockId: string;
  resultType: CfGroupResultType;
  wodName: string;
  format: CfGroupResultFormat;
  status: CfGroupResultStatus;
  level: CfLevel;
  scoreText: string;
  timeSec?: number;
  rounds?: number;
  reps?: number;
  loadText?: string;
  scalingNotes?: string;
  startedAt?: string;
  finishedAt?: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
  operationId: string;
  schemaVersion: number;
  /** Actual por ejercicio; aditivo y sin datos privados. */
  perExercise?: CfGroupPerExercise[];
}

/** Copia autocontenida de lo que el atleta ejecutó, sin depender de la versión vigente. */
export interface CfGroupResultSnapshot {
  dayDate: string;
  dayKind: CfGroupDayKind;
  loadState?: string;
  sessionTitle?: string;
  sessionObjective?: string;
  block?: CfGroupProgramBlock;
}

export interface CfGroupResultDetail {
  resultId: string;
  groupId: string;
  athleteId: string;
  programDate: string;
  blockId: string;
  versionId: string;
  versionNumber: number;
  snapshot: CfGroupResultSnapshot;
  createdAt: string;
}

export interface CfGroupAttendance {
  groupId: string;
  athleteId: string;
  date: string;
  weekStart: string;
  absent: true;
  updatedAt: string;
  updatedBy: string;
}

/** Un resultado prevalece sobre una ausencia; ambos sobre "sin registro". */
export function participationState(hasResult: boolean, isAbsent: boolean): CfGroupParticipation {
  if (hasResult) {
    return 'registered';
  }
  if (isAbsent) {
    return 'absent';
  }
  return 'none';
}

/** `rest` y `recovery` quedan fuera del denominador de cumplimiento. */
export function isCountableDay(kind: CfGroupDayKind): boolean {
  return kind === 'session';
}

export function complianceSummary(
  rows: { kind: CfGroupDayKind; participation: CfGroupParticipation }[]
): { countable: number; registered: number; percent: number } {
  const countableRows = rows.filter(row => isCountableDay(row.kind));
  const registered = countableRows.filter(row => row.participation === 'registered').length;
  return {
    countable: countableRows.length,
    registered,
    percent: countableRows.length ? Math.round((registered / countableRows.length) * 100) : 0,
  };
}
