// ExerciseGymGifsDB — API estática en español via jsDelivr
// Base: https://cdn.jsdelivr.net/gh/JahelCuadrado/ExerciseGymGifsDB@v1.1.0
// Repo: https://github.com/JahelCuadrado/ExerciseGymGifsDB
// Unica fuente a usar según instrucción del usuario — seeds locales deprecados

import type { MeasurementMode } from '@/types';
import type { ExercisePurpose } from '@/utils/stretching';
import { fetchWithRetry } from './apiUtils';
import { EXERCISE_GYM_BASE } from './exerciseGymBase';

export const BASE = EXERCISE_GYM_BASE;
export const LANG = 'es'; // siempre español

export type MuscleShare = { name: string; pct: number; role: 'Principal' | 'Secundario' };

export type Exercise = {
  id: string; // "biceps/barbell-curl" o "custom/<hex>" para creados por el usuario
  slug: string;
  name: string;
  muscle: string;
  bodyPart: string;
  equipment: string;
  category: string;
  /** Finalidad curada (solo en la lista local): calentamiento, estiramiento, movilidad. */
  purpose?: ExercisePurpose;
  /** P1: modalidad de medición. La fuente externa no la trae; solo semillas locales. */
  measurementModes?: MeasurementMode[];
  defaultMeasurementMode?: MeasurementMode;
  /** P1 DURATION: duración objetivo por serie (segundos). */
  targetDurationSec?: number;
  secondaryMuscles: string[];
  instructions: string[];
  file: string;
  gifUrl: string;
  // Extensiones solo-presentes en ejercicios USER_CREATED (opcionales, compatibles):
  imageDataUrl?: string;
  origin?: 'PRELOADED' | 'USER_CREATED';
  muscleBreakdown?: MuscleShare[];
  archived?: boolean;
  // ─── Coach IA v2: conocimiento expandido ───
  movementPattern?: 'push' | 'pull' | 'squat' | 'hinge' | 'rotation' | 'carry' | 'isolation';
  jointActions?: string[];
  planesOfMotion?: ('sagittal' | 'frontal' | 'transverse')[];
  stabilityRequirement?: 'low' | 'medium' | 'high';
  technicalDemand?: 'low' | 'medium' | 'high';
  exerciseDifficulty?: 'beginner' | 'intermediate' | 'advanced';
  exerciseObjective?:
    'strength' | 'hypertrophy' | 'endurance' | 'power' | 'mobility' | 'rehabilitation';
  regressions?: string[];
  progressions?: string[];
  commonErrors?: string[];
  biomechanicalNotes?: string;
  contraindications?: string[];
};

async function getJSON<T>(url: string): Promise<T> {
  const res = await fetchWithRetry(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    throw new Error(`ExerciseGym ${res.status} ${url}`);
  }
  return res.json() as T;
}

// Colecciones filtradas
export const fetchByMuscle = (muscle: string) =>
  getJSON<{ muscle: string; count: number; exercises: Exercise[] }>(
    `${BASE}/api/${LANG}/muscles/${muscle}.json`
  );
export const fetchByEquipment = (equipment: string) =>
  getJSON<{ equipment: string; count: number; exercises: Exercise[] }>(
    `${BASE}/api/${LANG}/equipment/${equipment}.json`
  );
export const fetchByBodyPart = (bp: string) =>
  getJSON<{ bodyPart: string; count: number; exercises: Exercise[] }>(
    `${BASE}/api/${LANG}/bodyparts/${bp}.json`
  );
export const fetchByCategory = (cat: string) =>
  getJSON<{ category: string; count: number; exercises: Exercise[] }>(
    `${BASE}/api/${LANG}/categories/${cat}.json`
  );
export const fetchAll = () =>
  getJSON<{ count: number; exercises: Exercise[] }>(`${BASE}/api/${LANG}/exercises.json`);
export const fetchOne = (muscle: string, slug: string) =>
  getJSON<Exercise>(`${BASE}/api/${LANG}/exercises/${muscle}/${slug}.json`);

// Cache simple para offline (localStorage + Workbox runtime cache hará el resto)
export function cacheSet(key: string, data: any) {
  try {
    localStorage.setItem(`exgym:${key}`, JSON.stringify({ t: Date.now(), data }));
  } catch {}
}
export function cacheGet(key: string) {
  try {
    const v = localStorage.getItem(`exgym:${key}`);
    if (!v) {
      return null;
    }
    return JSON.parse(v).data;
  } catch {
    return null;
  }
}

// Taxonomía única Biblioteca → Partes (§12). Mapa exerciseId -> bodyPart construido
// desde la propia API (sin segunda taxonomía). Cacheado para offline.
const PARTS = ['arms', 'back', 'cardio', 'chest', 'core', 'legs', 'shoulders'];
export const BODY_PARTS = PARTS;

/** ¿Una respuesta de la API parece completa? Requiere al menos un ejercicio por parte. */
function isPartialResponse(map: Record<string, string> | Record<string, MuscleMapEntry>): boolean {
  return Object.keys(map).length === 0;
}

export async function fetchPartMap(): Promise<Record<string, string>> {
  const map: Record<string, string> = {};
  const lists = await Promise.all(PARTS.map(p => fetchByBodyPart(p).catch(() => null)));
  for (let i = 0; i < PARTS.length; i++) {
    const res = lists[i];
    if (!res) {
      continue;
    }
    for (const ex of res.exercises || []) {
      if (ex?.id && !map[ex.id]) {
        map[ex.id] = PARTS[i];
      }
    }
  }

  // Si la API devolvió datos válidos, persíguelos en caché. Si falló todo,
  // no devolvemos caché antiguo como si fuera válido.
  if (!isPartialResponse(map)) {
    try {
      localStorage.setItem('gym:partmap:v1', JSON.stringify(map));
    } catch {
      /* noop */
    }
    return map;
  }

  // Fallback: solo si la API falló por completo, usar caché antiguo como último recurso.
  try {
    const cached = localStorage.getItem('gym:partmap:v1');
    if (cached) {
      return JSON.parse(cached);
    }
  } catch {
    /* noop */
  }
  return map;
}

// Atribución muscular real por ejercicio (id -> primario + secundarios) desde la
// misma API que ya alimenta el mapa de partes. Sin porcentajes inventados: la
// estructura de la biblioteca (muscle / secondaryMuscles) ES el dato.
export type MuscleMapEntry = { primary: string; secondary: string[] };
export async function fetchMuscleMap(): Promise<Record<string, MuscleMapEntry>> {
  const map: Record<string, MuscleMapEntry> = {};
  const lists = await Promise.all(PARTS.map(p => fetchByBodyPart(p).catch(() => null)));
  for (const res of lists) {
    for (const ex of res?.exercises || []) {
      if (!ex?.id || map[ex.id]) {
        continue;
      }
      const slash = ex.id.indexOf('/');
      const fromId = slash > 0 ? ex.id.slice(0, slash).toLowerCase() : '';
      const primary = (ex.muscle || fromId || '').toLowerCase();
      if (!primary) {
        continue;
      }
      const secondary = (ex.secondaryMuscles || [])
        .map(m => m.toLowerCase())
        .filter(m => m && m !== primary);
      map[ex.id] = { primary, secondary };
    }
  }

  // Si la API devolvió datos válidos, persíguelos en caché.
  if (!isPartialResponse(map)) {
    try {
      localStorage.setItem('gym:musclemap:v1', JSON.stringify(map));
    } catch {
      /* noop */
    }
    return map;
  }

  // Fallback: solo si la API falló por completo, usar caché antiguo como último recurso.
  try {
    const cached = localStorage.getItem('gym:musclemap:v1');
    if (cached) {
      return JSON.parse(cached);
    }
  } catch {
    /* noop */
  }
  return map;
}
