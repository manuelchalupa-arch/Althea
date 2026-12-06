/**
 * Lista blanca y serialización de los documentos de resultados grupales.
 * Ningún campo del formulario privado (`notes`, `rpe`) llega a Firestore.
 */

import type { CfFormat, CfLevel } from '../types';
import { buildResultId, identityIsValid, programDateFor } from './resultIds';
import {
  OPERATION_ID_PATTERN,
  RESULT_MAX_NOTES_LENGTH,
  RESULT_MAX_SCORE_LENGTH,
  RESULT_SCHEMA_VERSION,
  SNAPSHOT_MAX_BYTES,
  type CfGroupPerExercise,
  type CfGroupPerExerciseStatus,
  type CfGroupResult,
  type CfGroupResultDetail,
  type CfGroupResultSnapshot,
} from './resultTypes';

const FORMATS: CfFormat[] = ['AMRAP', 'FOR_TIME', 'EMOM', 'TABATA', 'CHIPPER', 'INTERVAL'];
const LEVELS: CfLevel[] = ['rx', 'scaled', 'beginner', 'adapted'];
const PER_EXERCISE_STATUSES: CfGroupPerExerciseStatus[] = ['completed', 'partial', 'skipped'];
const MAX_PER_EXERCISE = 200;

export const PER_EXERCISE_FIELDS = [
  'blockId',
  'exerciseId',
  'cfMovementId',
  'name',
  'ok',
  'status',
  'plannedSets',
  'actualSets',
  'plannedReps',
  'actualReps',
  'plannedRounds',
  'actualRounds',
  'timeSec',
  'loadText',
  'loadKg',
  'distanceM',
  'scalingNotes',
] as const;

/** Coincide con la lista blanca de la regla `create` de `results`. */
export const RESULT_DOC_FIELDS = [
  'resultId',
  'groupId',
  'athleteId',
  'weekStart',
  'programDate',
  'dayIndex',
  'versionId',
  'versionNumber',
  'blockId',
  'resultType',
  'wodName',
  'format',
  'status',
  'level',
  'scoreText',
  'timeSec',
  'rounds',
  'reps',
  'loadText',
  'scalingNotes',
  'startedAt',
  'finishedAt',
  'createdAt',
  'updatedAt',
  'revision',
  'operationId',
  'schemaVersion',
  'perExercise',
] as const;

export const RESULT_DETAIL_FIELDS = [
  'resultId',
  'groupId',
  'athleteId',
  'programDate',
  'blockId',
  'versionId',
  'versionNumber',
  'snapshot',
  'createdAt',
] as const;

/** `updatedAt` es informativo: no participa en la comparación de idempotencia. */
export const RESULT_COMPARE_FIELDS = RESULT_DOC_FIELDS.filter(field => field !== 'updatedAt');

/** Quita `undefined` en cualquier nivel (Firestore rechaza campos undefined). */
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(item => stripUndefined(item)) as T;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .map(([key, item]) => [key, stripUndefined(item)])
    ) as T;
  }
  return value;
}

function pick(input: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(
    fields.filter(field => field in input).map(field => [field, input[field]])
  );
}

function text(value: unknown, label: string, maxLength: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > maxLength) {
    throw new Error(`${label} debe ser texto no vacío de hasta ${maxLength} caracteres`);
  }
  return value;
}

/** Valida y devuelve solo los campos permitidos del resumen compartido. */
export function buildResultPayload(input: CfGroupResult): CfGroupResult {
  const identity = {
    groupId: input.groupId,
    athleteId: input.athleteId,
    programDate: input.programDate,
    blockId: input.blockId,
  };
  if (!identityIsValid(identity) || input.resultId !== buildResultId(identity)) {
    throw new Error(`La identidad del resultado no coincide con ${input.resultId}`);
  }
  if (programDateFor(input.weekStart, input.dayIndex) !== input.programDate) {
    throw new Error(
      `La fecha ${input.programDate} no corresponde a ${input.weekStart} / ${input.dayIndex}`
    );
  }
  if (!input.versionId || !Number.isInteger(input.versionNumber) || input.versionNumber < 1) {
    throw new Error('La versión ejecutada es obligatoria');
  }
  if (!Number.isInteger(input.revision) || input.revision < 1) {
    throw new Error('La revisión debe ser un entero ≥ 1');
  }
  if (!OPERATION_ID_PATTERN.test(input.operationId)) {
    throw new Error(`operationId inválido: ${input.operationId}`);
  }
  if (input.schemaVersion !== RESULT_SCHEMA_VERSION) {
    throw new Error(`schemaVersion no soportado: ${input.schemaVersion}`);
  }
  if (!['completed', 'partial'].includes(input.status)) {
    throw new Error(`Estado inválido: ${input.status}`);
  }
  if (!LEVELS.includes(input.level)) {
    throw new Error(`Nivel inválido: ${input.level}`);
  }
  text(input.scoreText, 'scoreText', RESULT_MAX_SCORE_LENGTH);
  if (input.scalingNotes !== undefined) {
    text(input.scalingNotes, 'scalingNotes', RESULT_MAX_NOTES_LENGTH);
  }

  if (input.resultType === 'session') {
    if (input.blockId !== 'session' || input.format !== 'none') {
      throw new Error('Una sesión sin WOD usa blockId "session" y format "none"');
    }
    if (
      input.timeSec !== undefined ||
      input.rounds !== undefined ||
      input.reps !== undefined ||
      input.loadText !== undefined
    ) {
      throw new Error('Una sesión sin WOD no puede llevar métricas');
    }
  } else if (input.resultType === 'wod') {
    if (input.blockId === 'session' || !FORMATS.includes(input.format as CfFormat)) {
      throw new Error(`Formato de WOD inválido: ${input.format}`);
    }
    text(input.wodName, 'wodName', 120);
    if (input.status === 'completed' && !input.scoreText.trim()) {
      throw new Error('Un resultado completado necesita marcador');
    }
  } else {
    throw new Error(`resultType inválido: ${input.resultType}`);
  }

  const doc = pick(input as unknown as Record<string, unknown>, RESULT_DOC_FIELDS);
  doc.perExercise = sanitizePerExercise(input.perExercise ?? []);
  return stripUndefined(doc) as unknown as CfGroupResult;
}

export function sanitizePerExercise(value: unknown): CfGroupPerExercise[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .slice(0, MAX_PER_EXERCISE)
    .map(item => {
      const raw = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const status =
        typeof raw.status === 'string' &&
        PER_EXERCISE_STATUSES.includes(raw.status as CfGroupPerExerciseStatus)
          ? (raw.status as CfGroupPerExerciseStatus)
          : 'partial';
      const out: CfGroupPerExercise = {
        blockId: typeof raw.blockId === 'string' ? raw.blockId : 'session',
        name: typeof raw.name === 'string' ? raw.name : '',
        ok: raw.ok === true,
        status,
      };
      for (const field of PER_EXERCISE_FIELDS) {
        if (field === 'blockId' || field === 'name' || field === 'ok' || field === 'status') {
          continue;
        }
        const v = raw[field];
        if (
          typeof v === 'string' ||
          (typeof v === 'number' && Number.isFinite(v)) ||
          v === undefined
        ) {
          if (v !== undefined) {
            (out as unknown as Record<string, unknown>)[field] = v;
          }
        }
      }
      return out;
    })
    .filter(item => item.name.length > 0);
}

export function snapshotBytes(snapshot: CfGroupResultSnapshot): number {
  return new TextEncoder().encode(JSON.stringify(stripUndefined(snapshot))).length;
}

/** Valida y devuelve solo los campos permitidos del snapshot inmutable. */
export function buildResultDetail(input: CfGroupResultDetail): CfGroupResultDetail {
  const identity = {
    groupId: input.groupId,
    athleteId: input.athleteId,
    programDate: input.programDate,
    blockId: input.blockId,
  };
  if (!identityIsValid(identity) || input.resultId !== buildResultId(identity)) {
    throw new Error(`La identidad del snapshot no coincide con ${input.resultId}`);
  }
  if (input.snapshot.dayDate !== input.programDate) {
    throw new Error('El snapshot corresponde a otro día');
  }
  if (snapshotBytes(input.snapshot) > SNAPSHOT_MAX_BYTES) {
    throw new Error(`El snapshot supera el límite de ${SNAPSHOT_MAX_BYTES} bytes`);
  }
  if ('notes' in input.snapshot || 'rpe' in input.snapshot) {
    throw new Error('El snapshot no puede contener notas ni RPE personales');
  }
  return stripUndefined(
    pick(input as unknown as Record<string, unknown>, RESULT_DETAIL_FIELDS)
  ) as unknown as CfGroupResultDetail;
}

/** Comparación campo por campo de una operación ya aplicada (sin `updatedAt`). */
export function resultContentMatches(
  local: Partial<CfGroupResult>,
  remote: Partial<CfGroupResult>
): boolean {
  return RESULT_COMPARE_FIELDS.every(field => {
    if (field === 'perExercise') {
      return deepEqual(local.perExercise ?? [], remote.perExercise ?? []);
    }
    return deepEqual(local[field], remote[field]);
  });
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const aKeys = Object.keys(a as Record<string, unknown>).sort((a, b) => a.localeCompare(b));
    const bKeys = Object.keys(b as Record<string, unknown>).sort((a, b) => a.localeCompare(b));
    if (!deepEqual(aKeys, bKeys)) {
      return false;
    }
    return aKeys.every(key =>
      deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
    );
  }
  return false;
}
