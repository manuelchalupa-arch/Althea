import { describe, expect, it } from 'vitest';
import { allowedModes, modeContext, validateSetForMode, type ExerciseModes } from './measurementIA';

// P1 IA — Etapa 6: certificación de la propagación/validación de modalidad.
// Cubre: propagación desde catálogo vía modeContext, rechazo de modalidad
// ausente, rechazo de peso/reps/duración incompatibles y estimación DURATION.

const WEIGHT_REPS: ExerciseModes = {
  measurementModes: ['WEIGHT_REPS'],
  defaultMeasurementMode: 'WEIGHT_REPS',
};
const REPS_ONLY: ExerciseModes = {
  measurementModes: ['REPS'],
  defaultMeasurementMode: 'REPS',
};
const DURATION_ONLY: ExerciseModes = {
  measurementModes: ['DURATION'],
  defaultMeasurementMode: 'DURATION',
};

describe('P1 IA — modeContext: propagación de modalidad desde el catálogo', () => {
  it('propaga measurementModes + defaultMeasurementMode del catálogo', () => {
    const ctx = modeContext({
      measurementModes: ['WEIGHT_REPS', 'REPS'],
      defaultMeasurementMode: 'REPS',
    });
    expect(ctx.measurementModes).toEqual(['WEIGHT_REPS', 'REPS']);
    expect(ctx.defaultMeasurementMode).toBe('REPS');
  });

  it('usa la primera modalidad admitida como predeterminada cuando no se informa', () => {
    const ctx = modeContext({ measurementModes: ['DURATION', 'REPS'] });
    expect(ctx.defaultMeasurementMode).toBe('DURATION');
  });

  it('propaga la modalidad elegida (chosen) sólo si está admitida', () => {
    const ex: ExerciseModes = { measurementModes: ['REPS', 'DURATION'] };
    expect(modeContext(ex, 'DURATION').measurementMode).toBe('DURATION');
    expect(modeContext(ex, 'DURATION').defaultMeasurementMode).toBe('REPS');
    expect(() => modeContext(ex, 'WEIGHT_REPS')).toThrow(/no está admitida/);
  });

  it('no asigna modalidad por defecto si el catálogo no la informa: modalidad ausente rechazada', () => {
    expect(() => modeContext({})).toThrow(/modalidades/);
    expect(() => modeContext({ measurementModes: [] })).toThrow(/modalidades/);
    expect(allowedModes({})).toEqual([]);
    expect(allowedModes({ measurementModes: [] })).toEqual([]);
  });

  it('rechaza modalidad predeterminada que no está admitida por el ejercicio', () => {
    expect(() =>
      modeContext({
        measurementModes: ['REPS'],
        defaultMeasurementMode: 'WEIGHT_REPS',
      })
    ).toThrow(/predeterminada/);
  });

  it('rechaza modalidades desconocidas en el catálogo (sin inventar)', () => {
    expect(allowedModes({ measurementModes: ['REPS', 'ALGO' as never] })).toEqual(['REPS']);
    expect(() => modeContext({ measurementModes: ['ALGO' as never] })).toThrow(/modalidades/);
  });
});

describe('P1 IA — validateSetForMode: validación de series por modalidad', () => {
  it('WEIGHT_REPS: reps enteras >0 + peso ≥0; normaliza formato legado', () => {
    expect(validateSetForMode({ reps: 10, weight: 40 }, 'WEIGHT_REPS', WEIGHT_REPS)).toEqual({
      ok: true,
      normalized: { measurementMode: 'WEIGHT_REPS', targetWeightKg: 40, targetReps: 10 },
    });
    expect(
      validateSetForMode({ targetRepsCount: 8, targetWeightKg: 20 }, 'WEIGHT_REPS', WEIGHT_REPS)
    ).toEqual({
      ok: true,
      normalized: { measurementMode: 'WEIGHT_REPS', targetWeightKg: 20, targetReps: 8 },
    });
    // peso corporal: peso 0 permitido
    expect(validateSetForMode({ reps: 12, weight: 0 }, 'WEIGHT_REPS', WEIGHT_REPS).ok).toBe(true);
  });

  it('WEIGHT_REPS rechaza repeticiones o peso ausentes/inválidos', () => {
    expect(validateSetForMode({ weight: 40 }, 'WEIGHT_REPS', WEIGHT_REPS).ok).toBe(false); // sin reps
    expect(validateSetForMode({ reps: 10 }, 'WEIGHT_REPS', WEIGHT_REPS).ok).toBe(false); // sin peso
    expect(validateSetForMode({ reps: 0, weight: 40 }, 'WEIGHT_REPS', WEIGHT_REPS).ok).toBe(false);
    expect(validateSetForMode({ reps: 1.5, weight: 40 }, 'WEIGHT_REPS', WEIGHT_REPS).ok).toBe(
      false
    );
    expect(validateSetForMode({ reps: -3, weight: 40 }, 'WEIGHT_REPS', WEIGHT_REPS).ok).toBe(false);
    expect(validateSetForMode({ reps: 10, weight: -1 }, 'WEIGHT_REPS', WEIGHT_REPS).ok).toBe(false);
    expect(
      validateSetForMode({ reps: 10, weight: Number.NaN }, 'WEIGHT_REPS', WEIGHT_REPS).ok
    ).toBe(false);
  });

  it('REPS: cantidad entera >0 sin exigir peso; rechaza peso/duración incompatibles', () => {
    expect(validateSetForMode({ reps: 12 }, 'REPS', REPS_ONLY)).toEqual({
      ok: true,
      normalized: { measurementMode: 'REPS', targetReps: 12 },
    });
    expect(validateSetForMode({ targetReps: 12 }, 'REPS', REPS_ONLY).ok).toBe(true);
    expect(validateSetForMode({}, 'REPS', REPS_ONLY).ok).toBe(false);
    expect(validateSetForMode({ reps: 0 }, 'REPS', REPS_ONLY).ok).toBe(false);
    // peso incompatible con REPS
    expect(validateSetForMode({ reps: 12, weight: 0 }, 'REPS', REPS_ONLY).ok).toBe(false);
    expect(validateSetForMode({ reps: 12, targetWeightKg: 10 }, 'REPS', REPS_ONLY).ok).toBe(false);
    // duración incompatible con REPS
    expect(validateSetForMode({ reps: 12, targetDurationSec: 30 }, 'REPS', REPS_ONLY).ok).toBe(
      false
    );
    expect(validateSetForMode({ reps: 12, durationMin: 1 }, 'REPS', REPS_ONLY).ok).toBe(false);
  });

  it('DURATION: duración objetivo >0 por serie; rechaza peso/reps incompatibles', () => {
    expect(validateSetForMode({ targetDurationSec: 45 }, 'DURATION', DURATION_ONLY)).toEqual({
      ok: true,
      normalized: { measurementMode: 'DURATION', targetDurationSec: 45 },
    });
    // formato legado durationMin (minutos → segundos)
    expect(validateSetForMode({ durationMin: 1 }, 'DURATION', DURATION_ONLY)).toEqual({
      ok: true,
      normalized: { measurementMode: 'DURATION', targetDurationSec: 60 },
    });
    // sin duración
    expect(validateSetForMode({}, 'DURATION', DURATION_ONLY).ok).toBe(false);
    expect(validateSetForMode({ targetDurationSec: 0 }, 'DURATION', DURATION_ONLY).ok).toBe(false);
    expect(validateSetForMode({ targetDurationSec: -5 }, 'DURATION', DURATION_ONLY).ok).toBe(false);
    expect(
      validateSetForMode({ targetDurationSec: Number.NaN }, 'DURATION', DURATION_ONLY).ok
    ).toBe(false);
    // peso incompatible
    expect(
      validateSetForMode({ targetDurationSec: 45, weight: 0 }, 'DURATION', DURATION_ONLY).ok
    ).toBe(false);
    expect(
      validateSetForMode({ targetDurationSec: 45, targetWeightKg: 10 }, 'DURATION', DURATION_ONLY)
        .ok
    ).toBe(false);
    // repeticiones incompatibles
    expect(
      validateSetForMode({ targetDurationSec: 45, reps: 10 }, 'DURATION', DURATION_ONLY).ok
    ).toBe(false);
    expect(
      validateSetForMode({ targetDurationSec: 45, targetReps: 10 }, 'DURATION', DURATION_ONLY).ok
    ).toBe(false);
    expect(
      validateSetForMode({ targetDurationSec: 45, targetRepsCount: 10 }, 'DURATION', DURATION_ONLY)
        .ok
    ).toBe(false);
  });

  it('rechaza modalidad ausente en el ejercicio', () => {
    expect(validateSetForMode({ reps: 10, weight: 0 }, 'WEIGHT_REPS', {}).ok).toBe(false);
    expect(
      validateSetForMode({ reps: 10, weight: 0 }, 'WEIGHT_REPS', { measurementModes: [] }).ok
    ).toBe(false);
  });

  it('rechaza modalidad no admitida por el ejercicio', () => {
    const r = validateSetForMode({ reps: 10, weight: 0 }, 'REPS', WEIGHT_REPS);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/no admitida/i);
  });

  it('rechaza serie cuya measurementMode declarada no coincide con la modalidad del catálogo', () => {
    const r = validateSetForMode(
      { measurementMode: 'DURATION', targetDurationSec: 45, reps: undefined },
      'DURATION',
      WEIGHT_REPS // el catálogo no admite DURATION
    );
    expect(r.ok).toBe(false);

    const mismatch = validateSetForMode(
      { measurementMode: 'REPS', reps: 10, weight: 0 },
      'WEIGHT_REPS',
      { measurementModes: ['WEIGHT_REPS', 'REPS'] }
    );
    expect(mismatch.ok).toBe(false);
    expect(mismatch.error).toMatch(/no coincide/i);
  });

  it('WEIGHT_REPS rechaza duración; DURATION rechaza durationMin combinado con peso/reps', () => {
    expect(
      validateSetForMode({ reps: 10, weight: 0, targetDurationSec: 30 }, 'WEIGHT_REPS', WEIGHT_REPS)
        .ok
    ).toBe(false);
    expect(
      validateSetForMode({ reps: 10, weight: 0, durationMin: 1 }, 'WEIGHT_REPS', WEIGHT_REPS).ok
    ).toBe(false);
  });

  it('sólo devuelve los campos admitidos por la modalidad (sin campos extra)', () => {
    const r = validateSetForMode({ reps: 10, weight: 0 }, 'WEIGHT_REPS', WEIGHT_REPS);
    expect(r.ok).toBe(true);
    expect(Object.keys(r.normalized ?? {}).sort()).toEqual([
      'measurementMode',
      'targetReps',
      'targetWeightKg',
    ]);
  });
});
