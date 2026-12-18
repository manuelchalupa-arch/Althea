import { DEFAULT_CYCLE, type CycleConfig } from '@/utils/cycle';
import { db } from './db';

export type RoutineSeriesPlan = {
  reps: number;
  weight: number | null;
  /** DURATION: segundos objetivo de ESTA serie. */
  targetDurationSec?: number;
};

export type RoutineDayExercise = {
  id: string;
  exId: string;
  sets: number;
  /** Opcional: las series DURATION no tienen repeticiones (no se inventan). */
  reps?: number;
  weight: number | null;
  /** P1: modalidad canónica. Ausente en rutinas históricas. */
  measurementMode?: 'WEIGHT_REPS' | 'REPS' | 'DURATION';
  /** P1 DURATION: duración objetivo por serie (segundos). */
  targetDurationSec?: number;
  /**
   * Plan POR SERIE (reps/weight propios de cada serie). Es la fuente de verdad
   * cuando existe: `sets/reps/weight` de nivel ejercicio quedan como resumen
   * para rutinas antiguas y para listados compactos.
   */
  series?: RoutineSeriesPlan[];
  gifUrl?: string;
  name?: string;
  muscle?: string;
  restSec?: number;
  /** Descanso principal al cerrar la ronda del bloque o pasar al siguiente ejercicio. */
  restBetweenExercisesSec?: number;
  /** Transición corta entre ejercicios del mismo bloque de superserie (por defecto 15 s). */
  transitionRestSec?: number;
  seriesType?: string;
  /** Tempo planificado (texto, ej. "3-1-1"). */
  tempo?: string;
  /** RIR / RPE objetivo planificados. */
  rir?: number;
  rpe?: number;
  /** Notas del ejercicio en la rutina. */
  notes?: string;
  routineExerciseId?: string;
  /** Superserie (aditivo): id del bloque y orden dentro del bloque. */
  supersetId?: string | null;
  supersetOrder?: number | null;
};

export type RoutineData = {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
  rotationDays: number;
  /** Fecha en que la rutina debe revisarse (YYYY-MM-DD). Si no existe, se usa createdAt + rotationDays. */
  reviewDate?: string | null;
  /** Posponer la revisión hasta esta fecha (YYYY-MM-DD). Mientras esté vigente no se muestra el aviso. */
  reviewSnoozedUntil?: string | null;
  /** Fecha en que el usuario ratificó la rutina vigente (YYYY-MM-DD). */
  reviewAcknowledgedAt?: string | null;
  cycle: CycleConfig;
  dayExercises: Record<number, RoutineDayExercise[]>;
  isDemo?: boolean;
  version?: number;
  archived?: boolean;
  supersedes?: string;
};

export const MAX_ROUTINES = 5;

const ACTIVE_ID_KEY = 'meta:activeId';

// ─── Read ───

/** Todas las filas de rutina, incluidas versiones archivadas (sync/backup). */
export async function getAllRoutineRows(): Promise<RoutineData[]> {
  const all = await db.routineStore.toArray();
  return all.filter((r): r is RoutineData => 'dayExercises' in r);
}

/** Rutinas visibles (sin versiones archivadas) para la UI. */
export async function getAllRoutines(): Promise<RoutineData[]> {
  return (await getAllRoutineRows()).filter(r => !r.archived);
}

// Versiones históricas archivadas de una rutina (solo lectura).
export async function listRoutineVersions(routineId: string): Promise<RoutineData[]> {
  const all = await db.routineStore.toArray();
  return (
    all.filter(
      (r): r is RoutineData =>
        'dayExercises' in r &&
        (r as RoutineData).archived === true &&
        ((r as RoutineData).id === routineId || (r as RoutineData).id.startsWith(`${routineId}-v`))
    ) as RoutineData[]
  ).sort((a, b) => (a.version ?? 0) - (b.version ?? 0));
}

function routineContentOf(r: RoutineData): string {
  return JSON.stringify({
    cycle: r.cycle,
    dayExercises: r.dayExercises,
    rotationDays: r.rotationDays,
  });
}

function routineStamp(r: any): number {
  const t = r?.updatedAt || r?.createdAt || 0;
  const n = typeof t === 'string' ? Date.parse(t) : Number(t) || 0;
  return Number.isNaN(n) ? 0 : n;
}

/**
 * Unión por rutina (`id`) sin pérdida: remoto + local se conservan; mismo id
 * gana el `updatedAt` más nuevo (empate → local). Un tombstone explícito
 * (`deletedIds`) impide resucitar. Incluye versiones archivadas.
 */
export function mergeRoutineRows(
  localList: any[],
  remoteList: any[],
  deletedIds: Set<string>
): any[] {
  const byId = new Map<string, any>();
  for (const r of remoteList) {
    const id = String(r?.id ?? '');
    if (id && !deletedIds.has(id)) {
      byId.set(id, r);
    }
  }
  for (const r of localList) {
    const id = String(r?.id ?? '');
    if (!id || deletedIds.has(id)) {
      continue;
    }
    const cur = byId.get(id);
    if (!cur || routineStamp(r) >= routineStamp(cur)) {
      byId.set(id, r);
    }
  }
  return [...byId.values()];
}

// Guarda con versionado: si la rutina ya fue utilizada en sesiones reales y
// el contenido cambió, archiva la versión anterior (vN) y guarda vN+1.
// Nunca utilizada o sin cambios → guardado directo sin versión nueva.
export async function saveRoutineVersioned(
  routine: RoutineData
): Promise<{ saved: RoutineData; versioned: boolean }> {
  const stored = (await db.routineStore.get(routine.id)) as RoutineData | undefined;
  const sessions = await db.trainingSessions
    .where('routineId')
    .equals(routine.id)
    .count()
    .catch(() => 0);
  const now = new Date().toISOString();
  if (
    !stored ||
    !('dayExercises' in stored) ||
    sessions === 0 ||
    routineContentOf(stored) === routineContentOf(routine)
  ) {
    const saved = {
      ...routine,
      version: stored && 'version' in stored ? ((stored as RoutineData).version ?? 1) : 1,
      updatedAt: now,
    };
    await db.routineStore.put(saved);
    return { saved, versioned: false };
  }
  const prevVersion = stored.version ?? 1;
  const snapshot: RoutineData = {
    ...stored,
    id: `${routine.id}-v${prevVersion}`,
    archived: true,
    supersedes: undefined,
    updatedAt: now,
  };
  await db.routineStore.put(snapshot);
  const saved: RoutineData = { ...routine, version: prevVersion + 1, updatedAt: now };
  await db.routineStore.put(saved);
  return { saved, versioned: true };
}

// Diferencia real entre dos versiones (por día): agregados, quitados, modificados.
export interface RoutineDiff {
  added: { day: number; exId: string; name: string }[];
  removed: { day: number; exId: string; name: string }[];
  changed: { day: number; exId: string; name: string; from: string; to: string }[];
}

export function diffRoutines(a: RoutineData, b: RoutineData): RoutineDiff {
  const key = (day: number, exId: string) => `${day}|${exId}`;
  const flat = (r: RoutineData) => {
    const m = new Map<string, { day: number; exId: string; name: string; sig: string }>();
    for (const [dayStr, arr] of Object.entries(r.dayExercises || {})) {
      for (const e of arr || []) {
        m.set(key(Number(dayStr), e.exId), {
          day: Number(dayStr),
          exId: e.exId,
          name: e.name || e.exId,
          sig: e.series?.length
            ? e.series.map(s => `${s.reps}x${s.weight ?? 's/p'}`).join('/')
            : `${e.sets}x${e.reps}@${e.weight}`,
        });
      }
    }
    return m;
  };
  const ma = flat(a);
  const mb = flat(b);
  const added: RoutineDiff['added'] = [];
  const removed: RoutineDiff['removed'] = [];
  const changed: RoutineDiff['changed'] = [];
  for (const [k, v] of mb) {
    const prev = ma.get(k);
    if (!prev) {
      added.push({ day: v.day, exId: v.exId, name: v.name });
    } else if (prev.sig !== v.sig) {
      changed.push({ day: v.day, exId: v.exId, name: v.name, from: prev.sig, to: v.sig });
    }
  }
  for (const [k, v] of ma) {
    if (!mb.has(k)) {
      removed.push({ day: v.day, exId: v.exId, name: v.name });
    }
  }
  return { added, removed, changed };
}

export async function getActiveRoutineId(): Promise<string | null> {
  const meta = await db.routineStore.get(ACTIVE_ID_KEY);
  return meta && 'activeId' in meta ? meta.activeId : null;
}

export async function getActiveRoutine(): Promise<RoutineData | null> {
  const activeId = await getActiveRoutineId();
  if (!activeId) {
    const all = await getAllRoutines();
    return all[0] || null;
  }
  const r = await db.routineStore.get(activeId);
  return r && 'dayExercises' in r ? (r as RoutineData) : null;
}

export async function getRoutineById(id: string): Promise<RoutineData | null> {
  const r = await db.routineStore.get(id);
  return r && 'dayExercises' in r ? (r as RoutineData) : null;
}

// ─── Write ───

export async function saveAllRoutines(list: RoutineData[], activeId: string | null): Promise<void> {
  await db.routineStore.bulkPut(
    list as (RoutineData | { id: string; activeId: string; createdAt: string; updatedAt: string })[]
  );
  if (activeId) {
    await db.routineStore.put({
      id: ACTIVE_ID_KEY,
      activeId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }
}

export async function saveRoutine(routine: RoutineData): Promise<void> {
  await db.routineStore.put(routine);
}

export async function setActiveRoutineId(id: string): Promise<void> {
  await db.routineStore.put({
    id: ACTIVE_ID_KEY,
    activeId: id,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
}

export async function deleteRoutine(id: string): Promise<void> {
  await db.routineStore.delete(id);
  try {
    const { recordDelete } = await import('@/services/firebase/sync');
    await recordDelete('routineMeta', id);
  } catch {
    /* sin UID / sync no disponible: no puede propagar borrado remoto */
  }
}

// ─── Migration from localStorage ───

let _migrated = false;

export async function migrateRoutinesFromLocalStorage(): Promise<void> {
  if (_migrated) {
    return;
  }
  _migrated = true;

  // Si ya hay una rutina real en Dexie, el legacy NUNCA la pisa (aunque sea
  // una sola y todavía no exista la entrada meta:activeId).
  const existing = await db.routineStore.toArray();
  if (existing.some(r => r && 'dayExercises' in r)) {
    return;
  }

  try {
    const rawList = JSON.parse(localStorage.getItem('rutinas:list') || 'null');
    if (!rawList || !Array.isArray(rawList) || rawList.length === 0) {
      return;
    }

    const activeId = localStorage.getItem('rutina:activeId') || rawList[0]?.id || null;

    const routines: RoutineData[] = rawList.map((r: any) => ({
      id: r.id || `r-${Date.now()}`,
      name: r.name || 'Rutina',
      createdAt: r.createdAt || new Date().toISOString(),
      updatedAt: r.updatedAt || new Date().toISOString(),
      rotationDays: r.rotationDays || 30,
      cycle: r.cycle || DEFAULT_CYCLE,
      dayExercises: r.dayExercises || {},
    }));

    await saveAllRoutines(routines, activeId);

    // Clean up legacy localStorage keys
    localStorage.removeItem('rutinas:list');
    localStorage.removeItem('rutina:activeId');
    localStorage.removeItem('rutina:meta');
    localStorage.removeItem('rutina:ex');
  } catch {
    // Migration failed — localStorage data preserved as fallback
  }
}
