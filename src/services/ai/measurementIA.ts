import type { MeasurementMode } from '@/types';

export interface ExerciseModes {
  measurementModes?: MeasurementMode[];
  defaultMeasurementMode?: MeasurementMode;
}

export interface MeasuredSet {
  measurementMode?: MeasurementMode;
  targetWeightKg?: number;
  targetReps?: number;
  targetRepsCount?: number;
  targetDurationSec?: number;

  // Formato legado que devuelve routineBuilderIA.
  reps?: number;
  weight?: number;
  durationMin?: number;
}

export interface NormalizedMeasuredSet {
  measurementMode: MeasurementMode;
  targetWeightKg?: number;
  targetReps?: number;
  targetDurationSec?: number;
}

export interface SetValidationResult {
  ok: boolean;
  normalized?: NormalizedMeasuredSet;
  error?: string;
}

const VALID_MODES: MeasurementMode[] = ['WEIGHT_REPS', 'REPS', 'DURATION'];

/**
 * No asigna una modalidad por defecto si el catálogo no la informa.
 * La ausencia de metadatos es un error de configuración.
 */
export function allowedModes(exercise: ExerciseModes): MeasurementMode[] {
  const modes = exercise.measurementModes;

  if (!Array.isArray(modes) || modes.length === 0) {
    return [];
  }

  return [...new Set(modes)].filter(mode => VALID_MODES.includes(mode));
}

/**
 * Contexto que se incorpora al prompt.
 */
export function modeContext(exercise: ExerciseModes, chosen?: MeasurementMode) {
  const modes = allowedModes(exercise);

  if (modes.length === 0) {
    throw new Error('El ejercicio no tiene modalidades de medición configuradas.');
  }

  if (exercise.defaultMeasurementMode && !modes.includes(exercise.defaultMeasurementMode)) {
    throw new Error('La modalidad predeterminada no está admitida por el ejercicio.');
  }

  if (chosen && !modes.includes(chosen)) {
    throw new Error(`La modalidad ${chosen} no está admitida por el ejercicio.`);
  }

  return {
    measurementModes: modes,
    defaultMeasurementMode: exercise.defaultMeasurementMode ?? modes[0],
    ...(chosen ? { measurementMode: chosen } : {}),
  };
}

/**
 * Valida una serie sin convertir silenciosamente datos incompatibles.
 * Devuelve exclusivamente los campos admitidos por la modalidad.
 */
export function validateSetForMode(
  set: MeasuredSet,
  mode: MeasurementMode,
  exercise: ExerciseModes
): SetValidationResult {
  const modes = allowedModes(exercise);

  if (modes.length === 0) {
    return {
      ok: false,
      error: 'El ejercicio no tiene modalidades configuradas.',
    };
  }

  if (!modes.includes(mode)) {
    return {
      ok: false,
      error: `Modalidad no admitida: ${mode}.`,
    };
  }

  if (set.measurementMode && set.measurementMode !== mode) {
    return {
      ok: false,
      error: 'La modalidad devuelta no coincide con la modalidad del catálogo.',
    };
  }

  const has = (value: unknown) => value !== undefined && value !== null;

  if (mode === 'WEIGHT_REPS') {
    if (has(set.targetDurationSec) || has(set.durationMin)) {
      return { ok: false, error: 'WEIGHT_REPS no admite duración.' };
    }

    const reps = set.targetReps ?? set.targetRepsCount ?? set.reps;
    const weight = set.targetWeightKg ?? set.weight;

    if (typeof reps !== 'number' || !Number.isInteger(reps) || reps <= 0) {
      return { ok: false, error: 'Repeticiones inválidas o ausentes.' };
    }

    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) {
      return { ok: false, error: 'Peso inválido o ausente.' };
    }

    return {
      ok: true,
      normalized: {
        measurementMode: 'WEIGHT_REPS',
        targetWeightKg: weight,
        targetReps: reps,
      },
    };
  }

  if (mode === 'REPS') {
    if (
      has(set.targetWeightKg) ||
      has(set.weight) ||
      has(set.targetDurationSec) ||
      has(set.durationMin)
    ) {
      return {
        ok: false,
        error: 'REPS no admite peso ni duración.',
      };
    }

    const reps = set.targetReps ?? set.targetRepsCount ?? set.reps;

    if (typeof reps !== 'number' || !Number.isInteger(reps) || reps <= 0) {
      return {
        ok: false,
        error: 'Repeticiones inválidas o ausentes.',
      };
    }

    return {
      ok: true,
      normalized: {
        measurementMode: 'REPS',
        targetReps: reps,
      },
    };
  }

  // DURATION
  if (
    has(set.targetWeightKg) ||
    has(set.weight) ||
    has(set.targetReps) ||
    has(set.targetRepsCount) ||
    has(set.reps)
  ) {
    return {
      ok: false,
      error: 'DURATION no admite peso ni repeticiones.',
    };
  }

  const durationSec =
    set.targetDurationSec ??
    (typeof set.durationMin === 'number' ? set.durationMin * 60 : undefined);

  if (typeof durationSec !== 'number' || !Number.isFinite(durationSec) || durationSec <= 0) {
    return {
      ok: false,
      error: 'Duración inválida o ausente.',
    };
  }

  return {
    ok: true,
    normalized: {
      measurementMode: 'DURATION',
      targetDurationSec: durationSec,
    },
  };
}
