// P1 — Modalidad de medición. Tipos + validación. Aditivo; no estructuras paralelas.
// `SetRecord` real de Althea se adapta: setNumber→order, actualWeightKg→actualWeight,
// completedAt→Date.parse(completedAt/updatedAt/createdAt). No inventar valores; no peso/reps ficticios.

export type MeasurementMode = 'WEIGHT_REPS' | 'REPS' | 'DURATION';
export type FinishReason = 'target_reached' | 'finished_early';

export const MEASUREMENT_MODES: MeasurementMode[] = ['WEIGHT_REPS', 'REPS', 'DURATION'];

/** Campos aditivos (opcionales) sobre PlannedSetSnapshot. */
export interface PlannedSetSnapshotModes {
  setNumber?: number;
  targetWeightKg?: number;
  targetReps?: number;
  targetRepsCount?: number;
  targetDurationSec?: number;
}

/** Campos aditivos (opcionales) sobre SetRecord. */
export interface SetRecordModes {
  setNumber?: number;
  actualWeightKg?: number;
  actualDurationSec?: number;
  finishReason?: FinishReason;
  completedAt?: number | string;
}

function completedAtMs(r: {
  completedAt?: number | string;
  updatedAt?: string;
  createdAt?: string;
}): number {
  if (typeof r.completedAt === 'number') {
    return r.completedAt;
  }
  const raw = r.completedAt ?? r.updatedAt ?? r.createdAt;
  if (typeof raw === 'number') {
    return raw;
  }
  if (typeof raw === 'string') {
    const t = Date.parse(raw);
    return Number.isFinite(t) ? t : NaN;
  }
  return NaN;
}

/**
 * validateSetRecord — equivalente a la especificación P1, adaptado a `SetRecord` real.
 * No exige campos de otras modalidades; no permite inventar peso/reps/tiempo.
 */
export function validateSetRecord(
  mode: MeasurementMode,
  record: {
    order?: number;
    setNumber?: number;
    actualWeight?: number | null;
    actualWeightKg?: number;
    actualReps?: number;
    actualDurationSec?: number;
    finishReason?: FinishReason;
    completedAt?: number | string;
    updatedAt?: string;
    createdAt?: string;
  }
): boolean {
  const setNumber = record.setNumber ?? record.order;
  if (!Number.isInteger(setNumber) || (setNumber ?? 0) < 1) {
    return false;
  }
  if (!Number.isFinite(completedAtMs(record))) {
    return false;
  }

  const actualWeight = record.actualWeightKg ?? record.actualWeight ?? undefined;
  const actualReps = record.actualReps;
  const actualDurationSec = record.actualDurationSec;
  // Lastre opcional (REPS/DURATION): vacío = sin peso; informado = kg finitos >= 0.
  const optionalWeightOk =
    actualWeight === undefined ||
    actualWeight === null ||
    (typeof actualWeight === 'number' && Number.isFinite(actualWeight) && actualWeight >= 0);

  switch (mode) {
    case 'WEIGHT_REPS':
      return (
        typeof actualWeight === 'number' &&
        Number.isFinite(actualWeight) &&
        actualWeight >= 0 &&
        Number.isInteger(actualReps) &&
        (actualReps ?? 0) > 0 &&
        actualDurationSec === undefined
      );
    case 'REPS':
      return (
        Number.isInteger(actualReps) &&
        (actualReps ?? 0) > 0 &&
        optionalWeightOk &&
        actualDurationSec === undefined
      );
    case 'DURATION':
      return (
        Number.isFinite(actualDurationSec) &&
        (actualDurationSec ?? -1) >= 0 &&
        optionalWeightOk &&
        (actualReps === undefined || actualReps === null) &&
        (record.finishReason === 'target_reached' || record.finishReason === 'finished_early')
      );
    default:
      return false;
  }
}
