// Clasificación centralizada de modalidad de medición (fuente propia de Althea).
//
// La fuente externa ExerciseGymGifsDB v1.1.0 (1.323 ejercicios) no trae
// `measurementModes` ni `defaultMeasurementMode`. Este módulo resuelve la
// modalidad canónica de cualquier ejercicio:
//
//   1. Excepciones documentadas (carga + distancia/tiempo) → null.
//   2. Mapa propio por id estable (los 1.321 ids restantes del catálogo fijado).
//   3. Reglas por metadatos para ids no pertenecientes al catálogo fijado
//      (locales `ex-*`, tradicionales `trad/*`, personalizados y compartidos).
//
// Nunca inventa kilogramos: sin evidencia de carga externa la respuesta es REPS.
import measurementData from '@/data/exerciseGymGifsDB-v1.1.0.measurement.json';
import type { MeasurementMode } from '@/types';

const MODES = measurementData.modes as Record<string, MeasurementMode>;

/**
 * Excepciones documentadas: su registro requiere simultáneamente carga y
 * distancia o tiempo. No se les asigna una modalidad (quedan fuera del
 * generador automático) hasta resolver cómo medirlas.
 */
export const MEASUREMENT_EXCEPTION_IDS: readonly string[] = measurementData.exceptions;

const EXCEPTIONS = new Set(MEASUREMENT_EXCEPTION_IDS);

export interface ClassifiableExercise {
  id?: string | null;
  equipment?: string | null;
  category?: string | null;
  name?: string | null;
}

/** Implementos con carga externa cuantificable (catálogo externo en inglés). */
const LOAD_EQUIPMENT = new Set([
  'barbell',
  'dumbbell',
  'cable',
  'lever',
  'smith',
  'kettlebell',
  'ez bar',
  'machine',
  'sled',
]);

/** Mismo criterio en español para el catálogo local y las semillas tradicionales. */
const LOAD_EQUIPMENT_ES = new Set([
  'barra',
  'barras',
  'mancuerna',
  'mancuernas',
  'maquina',
  'polea',
  'poleas',
  'kettlebell',
]);

/** Sin target en el catálogo (la fuente externa no trae duraciones): 45 s. */
export const DEFAULT_TARGET_DURATION_SEC = 45;

function normalize(value: string | null | undefined): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_-]+/g, ' ');
}

/**
 * Modalidad canónica de un ejercicio. `null` = excepción documentada o sin
 * metadatos suficientes para clasificar (el llamador conserva su modo legado).
 */
export function measurementModeFor(ex: ClassifiableExercise): MeasurementMode | null {
  const id = ex.id || '';
  if (id && EXCEPTIONS.has(id)) {
    return null;
  }
  if (id && MODES[id]) {
    return MODES[id];
  }

  const name = normalize(ex.name);
  // Excepción por nombre (catálogo local: misma exigencia que el id externo).
  if (/caminata del granjero|farmers walk|carry sobre la cabeza/.test(name)) {
    return null;
  }
  // Sin metadatos no hay nada que clasificar.
  if (!name && !ex.equipment && !ex.category) {
    return null;
  }

  // Estiramientos y movilidad estáticos → segundos.
  if (/estiram|movilidad/.test(name)) {
    return 'DURATION';
  }
  // Isométricos estáticos (nombres no cubiertos por el mapa, p. ej. locales).
  if (/isom|plancha|front lever|back lever|l sit|v sit/.test(name)) {
    return 'DURATION';
  }
  // Burpees y jumping jacks: exclusivamente repeticiones.
  if (/burpee|jumping jack/.test(name)) {
    return 'REPS';
  }
  if (normalize(ex.category) === 'stretching') {
    return 'DURATION';
  }

  const equipment = normalize(ex.equipment);
  if (LOAD_EQUIPMENT.has(equipment) || LOAD_EQUIPMENT_ES.has(equipment)) {
    return 'WEIGHT_REPS';
  }
  // Peso corporal, bandas, banco/rueda/pelota y otros sin carga en kg → REPS.
  // shortcut: si aparece un implemento cargado nuevo, agregarlo a LOAD_EQUIPMENT*.
  if (equipment || ex.category) {
    return 'REPS';
  }
  // Solo nombre: las reglas fuertes ya fallaron; no adivinar carga.
  return null;
}

/** Convenio de metadatos para `modeFieldsOf` y consumidores del generador IA. */
export function measurementModesFor(
  ex: ClassifiableExercise
): { measurementModes: MeasurementMode[]; defaultMeasurementMode: MeasurementMode } | null {
  const mode = measurementModeFor(ex);
  return mode ? { measurementModes: [mode], defaultMeasurementMode: mode } : null;
}
