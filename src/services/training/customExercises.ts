// Ejercicios personalizados (§USER_CREATED) — MISMO modelo lógico que Gym.Exercise.
// Tabla propia (customExercises) porque db.exercises conserva el seed español legacy;
// el shape es Gym-compatible para integrarse sin ramas especiales en Biblioteca,
// Rutinas, Entrenamiento, Historial, Progreso y Similitud (todo clave por exerciseId).
import type { Exercise, MuscleShare } from '@/services/exerciseGym';
import { db } from '@/services/storage/db';
import type { MeasurementMode } from '@/types';
import { normFold } from '@/utils/format';
import { findExerciseDuplicates, type DuplicateMatch } from './exerciseDuplicates';

export type CustomExercise = Exercise & {
  origin: 'USER_CREATED';
  description: string;
  machine?: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
};

/** Resultado de guardar: el ejercicio + las coincidencias detectadas (aviso). */
export type CustomSaveResult = CustomExercise & { duplicates: DuplicateMatch[] };

export interface CustomInput {
  name: string;
  description?: string;
  bodyPart: string;
  muscle: string;
  secondaryMuscles: string[];
  /** Porcentajes: principal + secundarios. Deben sumar exactamente 100. */
  primaryPct: number;
  secondaryPcts: number[];
  category: string;
  equipment: string;
  machine?: string;
  imageDataUrl?: string;
  gifUrl?: string;
  /** P1: modalidad canónica elegida; sin ella se clasifica por nombre/equipo. */
  measurementMode?: MeasurementMode;
}

export function newCustomId(): string {
  const hex = () =>
    Math.floor(Math.random() * 0xffffffff)
      .toString(16)
      .padStart(8, '0');
  return `custom/${hex().slice(0, 8)}`;
}

/** Breakdown estructurado (no texto): principal + secundarios con roles. */
export function buildBreakdown(
  input: Pick<CustomInput, 'muscle' | 'secondaryMuscles' | 'primaryPct' | 'secondaryPcts'>
): MuscleShare[] {
  const out: MuscleShare[] = [{ name: input.muscle, pct: input.primaryPct, role: 'Principal' }];
  input.secondaryMuscles.forEach((m, i) => {
    out.push({ name: m, pct: input.secondaryPcts[i] ?? 0, role: 'Secundario' });
  });
  return out;
}

/** Breakdown efectivo: el guardado si existe, si no la heurística histórica 70/30. */
export function effectiveBreakdown(
  ex: Pick<Exercise, 'muscle' | 'secondaryMuscles'> & { muscleBreakdown?: MuscleShare[] }
): MuscleShare[] {
  if (ex.muscleBreakdown && ex.muscleBreakdown.length > 0) {
    return ex.muscleBreakdown;
  }
  const secs = ex.secondaryMuscles || [];
  if (secs.length === 0) {
    return [{ name: ex.muscle, pct: 100, role: 'Principal' }];
  }
  const secPct = Math.round(30 / secs.length);
  return [
    { name: ex.muscle, pct: 100 - secPct * secs.length, role: 'Principal' },
    ...secs.map(s => ({ name: s, pct: secPct, role: 'Secundario' as const })),
  ];
}

export function validateCustomInput(input: CustomInput): string[] {
  const errs: string[] = [];
  if (!input.name || !input.name.trim()) {
    errs.push('Nombre obligatorio');
  }
  if (!input.bodyPart) {
    errs.push('Parte obligatoria');
  }
  if (!input.muscle) {
    errs.push('Grupo muscular principal obligatorio');
  }
  if (!input.category || !input.category.trim()) {
    errs.push('Tipo de movimiento obligatorio');
  }
  if (!input.equipment || !input.equipment.trim()) {
    errs.push('Equipo obligatorio');
  }
  const all = [input.primaryPct, ...input.secondaryPcts];
  if (all.some(p => !Number.isFinite(p) || p < 0 || p > 100)) {
    errs.push('Porcentajes entre 0 y 100');
  }
  if (input.secondaryMuscles.length !== input.secondaryPcts.length) {
    errs.push('Cada secundario necesita su porcentaje');
  }
  // La suma no tiene que dar 100: se auto-ajusta al guardar (normalizePcts).
  if (input.primaryPct <= 0) {
    errs.push('El músculo principal debe tener activación mayor a 0');
  }
  return errs;
}

/**
 * Auto-ajuste a 100%: reescala proporcionalmente y el principal absorbe el
 * redondeo. Si todo está en 0, el principal queda con 100.
 */
export function normalizePcts(
  primaryPct: number,
  secondaryPcts: number[]
): { primaryPct: number; secondaryPcts: number[] } {
  const secs = secondaryPcts.map(p => (Number.isFinite(p) && p > 0 ? Math.round(p) : 0));
  const raw = Number.isFinite(primaryPct) ? Math.max(0, Math.round(primaryPct)) : 0;
  const sum = raw + secs.reduce((a, b) => a + b, 0);
  if (sum <= 0) {
    return { primaryPct: 100, secondaryPcts: secs.map(() => 0) };
  }
  const scaledSecs = secs.map(p => Math.round((p * 100) / sum));
  let primary = 100 - scaledSecs.reduce((a, b) => a + b, 0);
  if (primary < 1) {
    // El principal no puede quedar en 0: recorta de los secundarios.
    const need = 1 - primary;
    for (let i = 0; i < scaledSecs.length && primary < 1; i++) {
      const cut = Math.min(need, scaledSecs[i]);
      scaledSecs[i] -= cut;
      primary += cut;
    }
    primary = Math.max(1, primary);
  }
  return { primaryPct: primary, secondaryPcts: scaledSecs };
}

export function matchesCustomFilter(
  c: Pick<CustomExercise, 'muscle' | 'equipment' | 'bodyPart' | 'category' | 'name'>,
  tab: 'muscle' | 'equipment' | 'bodypart' | 'category',
  key: string
): boolean {
  if (key === '__all__') {
    return true;
  }
  if (tab === 'muscle') {
    return c.muscle === key;
  }
  if (tab === 'equipment') {
    return c.equipment === key;
  }
  if (tab === 'bodypart') {
    return c.bodyPart === key;
  }
  return c.category === key;
}

export async function createCustomExercise(input: CustomInput): Promise<CustomSaveResult> {
  const errs = validateCustomInput(input);
  if (errs.length > 0) {
    throw new Error(errs.join(' · '));
  }
  // Coincidencias: solo aviso — el guardado nunca se bloquea (fail-open).
  const duplicates = await findExerciseDuplicates(input).catch(() => [] as DuplicateMatch[]);
  const pcts = normalizePcts(input.primaryPct, input.secondaryPcts);
  const now = new Date().toISOString();
  const slug =
    normFold(input.name)
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'ejercicio';
  const rec: CustomExercise = {
    id: newCustomId(),
    slug,
    name: input.name.trim(),
    description: (input.description || '').trim(),
    muscle: input.muscle,
    bodyPart: input.bodyPart,
    equipment: input.equipment,
    category: input.category,
    secondaryMuscles: [...input.secondaryMuscles],
    instructions: [],
    file: '',
    gifUrl: input.gifUrl || '',
    imageDataUrl: input.imageDataUrl,
    origin: 'USER_CREATED',
    muscleBreakdown: buildBreakdown({ ...input, ...pcts }),
    machine: input.machine?.trim() || undefined,
    // P1 aditivo: modalidad elegida (sin cambiar estructuras de sync; opcional).
    measurementModes: input.measurementMode ? [input.measurementMode] : undefined,
    defaultMeasurementMode: input.measurementMode,
    archived: false,
    createdAt: now,
    updatedAt: now,
  };
  await db.customExercises.put(rec as never);
  try {
    const { ensureInShared } = await import('./sharedExercises');
    await ensureInShared(rec).catch(() => {});
  } catch {}
  return { ...rec, duplicates };
}

export async function updateCustomExercise(
  id: string,
  patch: Partial<CustomInput>
): Promise<CustomSaveResult> {
  const prev = (await db.customExercises.get(id).catch(() => null)) as CustomExercise | null;
  if (!prev) {
    throw new Error('Ejercicio inexistente');
  }
  if (prev.archived) {
    throw new Error('El ejercicio está archivado');
  }
  const merged: CustomInput = {
    name: patch.name ?? prev.name,
    description: patch.description ?? prev.description,
    bodyPart: patch.bodyPart ?? prev.bodyPart,
    muscle: patch.muscle ?? prev.muscle,
    secondaryMuscles: patch.secondaryMuscles ?? prev.secondaryMuscles,
    primaryPct: patch.primaryPct ?? prev.muscleBreakdown?.[0]?.pct ?? 100,
    secondaryPcts: patch.secondaryPcts ?? prev.muscleBreakdown?.slice(1).map(s => s.pct) ?? [],
    category: patch.category ?? prev.category,
    equipment: patch.equipment ?? prev.equipment,
    machine: patch.machine ?? prev.machine,
    imageDataUrl: patch.imageDataUrl ?? prev.imageDataUrl,
    gifUrl: patch.gifUrl ?? prev.gifUrl,
    measurementMode: patch.measurementMode ?? prev.measurementModes?.[0],
  };
  const errs = validateCustomInput(merged);
  if (errs.length > 0) {
    throw new Error(errs.join(' · '));
  }
  const duplicates = await findExerciseDuplicates(merged, id).catch(() => [] as DuplicateMatch[]);
  const pcts = normalizePcts(merged.primaryPct, merged.secondaryPcts);
  const nx: CustomExercise = {
    ...prev,
    name: merged.name.trim(),
    description: (merged.description || '').trim(),
    bodyPart: merged.bodyPart,
    muscle: merged.muscle,
    secondaryMuscles: [...merged.secondaryMuscles],
    category: merged.category,
    equipment: merged.equipment,
    machine: merged.machine?.trim() || undefined,
    imageDataUrl: merged.imageDataUrl,
    gifUrl: merged.gifUrl || '',
    muscleBreakdown: buildBreakdown({ ...merged, ...pcts }),
    measurementModes: merged.measurementMode ? [merged.measurementMode] : undefined,
    defaultMeasurementMode: merged.measurementMode,
    updatedAt: new Date().toISOString(),
  };
  await db.customExercises.put(nx as never);
  return { ...nx, duplicates };
}

export async function getCustomExercise(id: string): Promise<CustomExercise | null> {
  const row = (await db.customExercises.get(id).catch(() => null)) as
    CustomExercise | null | undefined;
  return row ?? null;
}

/** Lista customs vigentes (no archivados), opcionalmente filtrados por tab/key. */
export async function listCustomExercises(
  tab?: 'muscle' | 'equipment' | 'bodypart' | 'category',
  key?: string
): Promise<CustomExercise[]> {
  const rows = (await db.customExercises.toArray().catch(() => [])) as CustomExercise[];
  return rows
    .filter(c => !c.archived)
    .filter(c => (!tab || !key ? true : matchesCustomFilter(c, tab, key)))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

/** Aplica customs al mapa parte←ejercicio (misma taxonomía Biblioteca→Partes, §12). */
export async function overlayCustomParts(
  map: Record<string, string>
): Promise<Record<string, string>> {
  const customs = await listCustomExercises().catch(() => []);
  for (const c of customs) {
    if (c?.id && c?.bodyPart && !map[c.id]) {
      map[c.id] = c.bodyPart;
    }
  }
  return map;
}

/** ¿Tiene historial en sesiones/series? */
export async function hasHistory(id: string): Promise<boolean> {
  const [recs, logs] = await Promise.all([
    db.setRecords
      .where('exerciseId')
      .equals(id)
      .toArray()
      .catch(() => []),
    db.setLogs
      .where('exerciseId')
      .equals(id)
      .toArray()
      .catch(() => []),
  ]);
  return recs.length > 0 || logs.length > 0;
}

/** ¿Tiene historial? Si sí → soft delete (archived), si no → borrado físico. */
export async function deleteCustomExercise(id: string): Promise<'archived' | 'deleted'> {
  const [recs, logs] = await Promise.all([
    db.setRecords
      .where('exerciseId')
      .equals(id)
      .toArray()
      .catch(() => []),
    db.setLogs
      .where('exerciseId')
      .equals(id)
      .toArray()
      .catch(() => []),
  ]);
  if (recs.length > 0 || logs.length > 0) {
    const prev = await getCustomExercise(id);
    if (!prev) {
      throw new Error('Ejercicio inexistente');
    }
    await db.customExercises.put({
      ...prev,
      archived: true,
      updatedAt: new Date().toISOString(),
    } as never);
    return 'archived';
  }
  await db.customExercises.delete(id).catch(() => null);
  try {
    const { recordDelete } = await import('@/services/firebase/sync');
    await recordDelete('customExercises', id);
  } catch {
    /* noop */
  }
  return 'deleted';
}

/** Reduce imagen a dataURL JPEG (máx 640px) para persistir en Dexie. */
export function fileToExerciseImage(file: File, maxSide = 640, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Sin canvas 2d');
        }
        ctx.drawImage(img, 0, 0, w, h);
        const out = canvas.toDataURL('image/jpeg', quality);
        URL.revokeObjectURL(url);
        resolve(out);
      } catch (e) {
        URL.revokeObjectURL(url);
        reject(e);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo leer la imagen'));
    };
    img.src = url;
  });
}
