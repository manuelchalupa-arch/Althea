/**
 * Datos de la racha individual: perfil, ciclo activo, días entrenados,
 * pausas declaradas y marcas "Hoy descanso". Todo local (Dexie); la racha
 * nunca consulta la red.
 */
import { resolveDisplayCycle } from '@/services/planning/displayCycle';
import { db } from '@/services/storage/db';
import { loadTrainedDates } from '@/services/training/programDays';
import type { UserProfile } from '@/types';
import { getTrainingDayForDate, type CycleConfig } from '@/utils/cycle';
import { dayKeyOffset, isDateKey, todayKey, weekStartKey } from '@/utils/dates';
import { computeStreak, computeStreakV2, type StreakDay, type StreakState } from './streak';
import { isStreakV2Enabled } from './streakFeature';

/** La racha se reconstruye como máximo con este historial. */
export const STREAK_HISTORY_DAYS = 400;

export interface StreakPause {
  start: string;
  end: string;
  createdAt: string;
}

export interface StreakRestMark {
  id: string;
  date: string;
  markedAt: string;
  /** Cancelar = completar canceledAt; la fila nunca se borra. */
  canceledAt?: string | null;
}

export interface StreakRestQuota {
  weekStart: string;
  limit: number;
  used: number;
  todayMarked: boolean;
  todayTrained: boolean;
  todayPlannedRest: boolean;
  todayPaused: boolean;
  canMarkToday: boolean;
}

export type StreakView =
  | { kind: 'no-routine' }
  | {
      kind: 'active';
      state: StreakState;
      pauses: StreakPause[];
      /** Fin de la pausa que cubre hoy; null si hoy no está pausado. */
      pausedUntil: string | null;
      /** Próxima pausa ya declarada, si empieza después de hoy. */
      nextPause: StreakPause | null;
      /** v2: cupo semanal y estado de la marca "Hoy descanso". */
      restQuota?: StreakRestQuota;
    };

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function pauseCovers(pause: StreakPause, date: string): boolean {
  return pause.start <= date && date <= pause.end;
}

/** Descarta pausas malformadas sin tocar el perfil. */
export function normalizePauses(value: unknown): StreakPause[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter(
      (item): item is StreakPause =>
        Boolean(item) &&
        typeof item === 'object' &&
        DATE_KEY.test(String((item as StreakPause).start)) &&
        DATE_KEY.test(String((item as StreakPause).end)) &&
        String((item as StreakPause).start) <= String((item as StreakPause).end)
    )
    .map(item => ({
      start: item.start,
      end: item.end,
      createdAt:
        typeof item.createdAt === 'string' && item.createdAt
          ? item.createdAt
          : `${item.start}|${item.end}`,
    }))
    .sort((a, b) => a.start.localeCompare(b.start));
}

/**
 * Guarda una pausa. Solo admite inicio desde mañana y rechaza superposiciones.
 * La pausa nunca toca la racha pasada ni el IP: solo marca días futuros.
 */
export async function savePause(start: string, end: string): Promise<void> {
  const today = todayKey();
  if (!isDateKey(start) || !isDateKey(end)) {
    throw new Error('Elegí fechas válidas.');
  }
  if (start < dayKeyOffset(today, 1)) {
    throw new Error('La pausa debe empezar mañana o más adelante.');
  }
  if (end < start) {
    throw new Error('La fecha de fin no puede ser anterior al inicio.');
  }
  const profile = await db.userProfile.get('me').catch(() => null);
  if (!profile) {
    throw new Error('No se encontró tu perfil.');
  }
  const raw = Array.isArray(profile.streakPauses) ? profile.streakPauses : [];
  const pauses = normalizePauses(raw);
  if (pauses.some(pause => start <= pause.end && pause.start <= end)) {
    throw new Error('La pausa se superpone con otra existente.');
  }
  const updated = await db.userProfile.update('me', {
    streakPauses: [...raw, { start, end, createdAt: new Date().toISOString() }],
  });
  if (!updated) {
    throw new Error('No se pudo guardar la pausa.');
  }
}

/**
 * Cancela una pausa recortando solo días futuros. Si todavía no empezó, se
 * quita; si está en curso, conserva hasta hoy para no recalcular días pasados.
 */
export async function cancelPause(createdAt: string): Promise<void> {
  const profile = await db.userProfile.get('me').catch(() => null);
  if (!profile || !Array.isArray(profile.streakPauses)) {
    return;
  }
  const raw = profile.streakPauses;
  const keyOf = (item: { start: string; end: string; createdAt?: string }) =>
    item.createdAt || `${item.start}|${item.end}`;
  const pause = raw.find(item => item && keyOf(item) === createdAt);
  if (!pause) {
    return;
  }
  const today = todayKey();
  let next: typeof raw;
  if (today < pause.start) {
    next = raw.filter(item => keyOf(item) !== createdAt);
  } else if (today <= pause.end) {
    // Mantiene el día de hoy ya pausado; solo quita los días que faltaban.
    next = raw.map(item => (keyOf(item) === createdAt ? { ...item, end: today } : item));
  } else {
    // Pausa terminada: no hay días futuros que recortar.
    return;
  }
  await db.userProfile.update('me', { streakPauses: next });
}

interface StreakContext {
  today: string;
  cycle: CycleConfig;
  days: StreakDay[];
  pauses: StreakPause[];
  activeMarkDates: Set<string>;
  weekRestQuota: Record<string, number>;
  trainedToday: boolean;
}

/**
 * R por semana (lunes–domingo): cantidad de días que la rutina vigente marca
 * como descanso, contando la semana completa y solo desde `cycle.startDate`.
 */
function buildWeekRestQuota(cycle: CycleConfig, start: string, today: string) {
  const quotas: Record<string, number> = {};
  const lastWeek = weekStartKey(today);
  for (let week = weekStartKey(start); week <= lastWeek; week = dayKeyOffset(week, 7)) {
    let count = 0;
    for (let i = 0; i < 7; i += 1) {
      const date = dayKeyOffset(week, i);
      if (date < cycle.startDate) {
        continue;
      }
      if (getTrainingDayForDate(date, cycle).isRest) {
        count += 1;
      }
    }
    quotas[week] = count;
  }
  return quotas;
}

async function buildContext(
  profile: UserProfile,
  today: string,
  cycle: CycleConfig
): Promise<StreakContext> {
  const start = dayKeyOffset(today, -(STREAK_HISTORY_DAYS - 1));
  const [trainedDates, rawMarks, pauses] = await Promise.all([
    loadTrainedDates(start),
    db.streakRestMarks.toArray().catch(() => [] as StreakRestMark[]),
    Promise.resolve(normalizePauses(profile.streakPauses)),
  ]);

  const activeMarkDates = new Set<string>();
  for (const mark of rawMarks) {
    if (!mark || mark.canceledAt) {
      continue;
    }
    const date = String(mark.date ?? mark.id ?? '');
    if (isDateKey(date)) {
      activeMarkDates.add(date);
    }
  }

  const weekRestQuota = buildWeekRestQuota(cycle, start, today);
  const days: StreakDay[] = [];
  for (let offset = 0; offset < STREAK_HISTORY_DAYS; offset += 1) {
    const date = dayKeyOffset(start, offset);
    // Antes del ciclo actual no hay plan: si entrenó suma, si no, neutral.
    const plan = date < cycle.startDate ? null : getTrainingDayForDate(date, cycle);
    days.push({
      date,
      plannedTraining: Boolean(plan && !plan.isRest),
      plannedRest: Boolean(plan?.isRest),
      trained: trainedDates.has(date),
      paused: pauses.some(pause => pauseCovers(pause, date)),
      restMarked: activeMarkDates.has(date),
    });
  }

  return {
    today,
    cycle,
    days,
    pauses,
    activeMarkDates,
    weekRestQuota,
    trainedToday: trainedDates.has(today),
  };
}

function buildRestQuota(context: StreakContext, state: StreakState): StreakRestQuota {
  const todayPlan =
    context.today < context.cycle.startDate
      ? null
      : getTrainingDayForDate(context.today, context.cycle);
  const todayPaused = context.pauses.some(pause => pauseCovers(pause, context.today));
  const todayMarked = context.activeMarkDates.has(context.today);
  const todayPlannedRest = Boolean(todayPlan?.isRest);
  const limit = state.restLimitThisWeek ?? context.weekRestQuota[weekStartKey(context.today)] ?? 0;
  const used = state.restUsedThisWeek ?? 0;
  const canMarkToday =
    !todayPaused && !context.trainedToday && !todayPlannedRest && !todayMarked && used < limit;
  return {
    weekStart: weekStartKey(context.today),
    limit,
    used,
    todayMarked,
    todayTrained: context.trainedToday,
    todayPlannedRest,
    todayPaused,
    canMarkToday,
  };
}

async function loadActiveContext(): Promise<
  { kind: 'no-routine' } | { kind: 'ok'; context: StreakContext; profile: UserProfile }
> {
  const today = todayKey();
  const profile = (await db.userProfile.get('me').catch(() => null)) ?? null;
  if (!profile) {
    return { kind: 'no-routine' };
  }
  const cycle = await resolveDisplayCycle(profile);
  const hasPlan = cycle.weekMap.some(day => day !== null);
  if (!hasPlan) {
    return { kind: 'no-routine' };
  }
  const context = await buildContext(profile, today, cycle);
  return { kind: 'ok', context, profile };
}

export type StreakEligibilitySnapshot =
  | { kind: 'no-routine' }
  | {
      kind: 'ok';
      today: string;
      days: StreakDay[];
      weekRestQuota: Record<string, number>;
    };

/** Días y cuota de la racha para el análisis de elegibilidad del ranking. */
export async function loadStreakEligibilitySnapshot(): Promise<StreakEligibilitySnapshot> {
  const loaded = await loadActiveContext();
  if (loaded.kind !== 'ok') {
    return { kind: 'no-routine' };
  }
  const { context } = loaded;
  return {
    kind: 'ok',
    today: context.today,
    days: context.days,
    weekRestQuota: context.weekRestQuota,
  };
}

function enqueueMarkSync(id: string): void {
  import('@/services/sync/opQueue')
    .then(({ enqueueForCurrentUser }) => enqueueForCurrentUser('streakRestMarks', id))
    .catch(() => {});
}

/**
 * Marca hoy como descanso (solo el día de hoy). Valida la cuota semanal en
 * datos además de deshabilitar el botón en la UI. Nunca borra filas.
 */
export async function markRestToday(): Promise<void> {
  const loaded = await loadActiveContext();
  if (loaded.kind !== 'ok') {
    throw new Error('No hay una rutina activa.');
  }
  const { context } = loaded;
  const state = computeStreakV2(context.days, context.today, {
    weekRestQuota: context.weekRestQuota,
  });
  const quota = buildRestQuota(context, state);
  if (quota.todayMarked) {
    return;
  }
  if (quota.todayPaused) {
    throw new Error('La racha está en pausa hoy.');
  }
  if (quota.todayTrained) {
    throw new Error('Hoy ya registraste un entrenamiento.');
  }
  if (quota.todayPlannedRest) {
    throw new Error('Hoy ya es un día de descanso de tu rutina.');
  }
  if (quota.used >= quota.limit) {
    throw new Error(`Ya usaste tus ${quota.limit} descansos de esta semana.`);
  }

  const today = context.today;
  const existing = await db.streakRestMarks.get(today).catch(() => undefined);
  const row: StreakRestMark = {
    id: today,
    date: today,
    markedAt: new Date().toISOString(),
    // Si se había cancelado hoy mismo, se reactiva limpiando el estado.
    ...(existing ? { canceledAt: null } : {}),
  };
  await db.streakRestMarks.put(row);
  enqueueMarkSync(today);
}

/** Cancela la marca de descanso de hoy completando canceledAt (no borra). */
export async function cancelRestToday(): Promise<void> {
  const today = todayKey();
  const existing = await db.streakRestMarks.get(today).catch(() => undefined);
  if (!existing || existing.canceledAt) {
    return;
  }
  await db.streakRestMarks.put({ ...existing, canceledAt: new Date().toISOString() });
  enqueueMarkSync(today);
}

export async function loadStreak(): Promise<StreakView> {
  const loaded = await loadActiveContext();
  if (loaded.kind !== 'ok') {
    return { kind: 'no-routine' };
  }
  const { context } = loaded;
  const today = context.today;
  const v2 = isStreakV2Enabled();
  const state = v2
    ? computeStreakV2(context.days, today, { weekRestQuota: context.weekRestQuota })
    : computeStreak(context.days, today);

  const activePause = context.pauses.find(pause => pauseCovers(pause, today)) ?? null;
  const nextPause = context.pauses.find(pause => pause.start > today) ?? null;

  return {
    kind: 'active',
    state,
    pauses: context.pauses,
    pausedUntil: activePause?.end ?? null,
    nextPause,
    ...(v2 ? { restQuota: buildRestQuota(context, state) } : {}),
  };
}
