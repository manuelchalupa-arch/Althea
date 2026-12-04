/** Construcción de resultados grupales y de su snapshot inmutable. */

import type { CfLevel } from '../types';
import type { CfGroupProgramBlock, CfGroupProgramDay } from './programmingTypes';
import { buildResultId, programDateFor } from './resultIds';
import type {
  CfGroupPerExercise,
  CfGroupResult,
  CfGroupResultDetail,
  CfGroupResultFormat,
  CfGroupResultSnapshot,
  CfGroupResultStatus,
} from './resultTypes';

export interface ResultMetrics {
  status: CfGroupResultStatus;
  level: CfLevel;
  scoreText: string;
  timeSec?: number;
  rounds?: number;
  reps?: number;
  loadText?: string;
  scalingNotes?: string;
  perExercise?: CfGroupPerExercise[];
  startedAt?: string;
  finishedAt?: string;
}

export interface NewGroupResultInput extends ResultMetrics {
  uid: string;
  groupId: string;
  weekStart: string;
  dayIndex: number;
  versionId: string;
  versionNumber: number;
  snapshot: CfGroupResultSnapshot;
  blockId: string;
  resultType: 'wod' | 'session';
  wodName: string;
  format: CfGroupResultFormat;
  now: string;
}

export function executionSnapshot(
  day: CfGroupProgramDay,
  block: CfGroupProgramBlock | null
): CfGroupResultSnapshot {
  return {
    dayDate: day.date,
    dayKind: day.kind,
    ...(day.loadState ? { loadState: day.loadState } : {}),
    sessionTitle: day.session?.title,
    sessionObjective: day.session?.objective,
    ...(block ? { block } : {}),
  };
}

export function buildNewResult(input: NewGroupResultInput): CfGroupResult {
  const programDate = programDateFor(input.weekStart, input.dayIndex);
  return {
    resultId: buildResultId({
      groupId: input.groupId,
      athleteId: input.uid,
      programDate,
      blockId: input.blockId,
    }),
    groupId: input.groupId,
    athleteId: input.uid,
    weekStart: input.weekStart,
    programDate,
    dayIndex: input.dayIndex,
    versionId: input.versionId,
    versionNumber: input.versionNumber,
    blockId: input.blockId,
    resultType: input.resultType,
    wodName: input.wodName,
    format: input.format,
    status: input.status,
    level: input.level,
    scoreText: input.scoreText,
    timeSec: input.timeSec,
    rounds: input.rounds,
    reps: input.reps,
    loadText: input.loadText,
    scalingNotes: input.scalingNotes,
    startedAt: input.startedAt,
    finishedAt: input.finishedAt,
    createdAt: input.now,
    updatedAt: input.now,
    revision: 1,
    operationId: '',
    schemaVersion: 1,
    perExercise: input.perExercise ?? [],
  };
}

/** Una corrección conserva identidad, versión y snapshot: cambia solo métricas. */
export function buildCorrection(
  remote: CfGroupResult,
  patch: ResultMetrics,
  now: string
): CfGroupResult {
  return {
    ...remote,
    status: patch.status,
    level: patch.level,
    scoreText: patch.scoreText,
    timeSec: patch.timeSec,
    rounds: patch.rounds,
    reps: patch.reps,
    loadText: patch.loadText,
    scalingNotes: patch.scalingNotes,
    perExercise: patch.perExercise ?? remote.perExercise ?? [],
    finishedAt: patch.finishedAt ?? remote.finishedAt,
    updatedAt: now,
    revision: remote.revision + 1,
    operationId: '',
  };
}

export function buildResultDetail(input: {
  result: Pick<
    CfGroupResult,
    | 'resultId'
    | 'groupId'
    | 'athleteId'
    | 'programDate'
    | 'blockId'
    | 'versionId'
    | 'versionNumber'
    | 'createdAt'
  >;
  snapshot: CfGroupResultSnapshot;
}): CfGroupResultDetail {
  const { result, snapshot } = input;
  return {
    resultId: result.resultId,
    groupId: result.groupId,
    athleteId: result.athleteId,
    programDate: result.programDate,
    blockId: result.blockId,
    versionId: result.versionId,
    versionNumber: result.versionNumber,
    snapshot,
    createdAt: result.createdAt,
  };
}
