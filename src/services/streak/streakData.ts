/**
 * Datos de la racha individual: perfil, ciclo activo, días entrenados y
 * pausas declaradas. Todo local (Dexie); la racha nunca consulta la red.
 */
import { resolveDisplayCycle } from '@/services/planning/displayCycle';
import { db } from '@/services/storage/db';
import { loadTrainedDates } from '@/services/training/programDays';
import { getTrainingDayForDate } from '@/utils/cycle';
import { dayKeyOffset, isDateKey, todayKey } from '@/utils/dates';
import { computeStreak, type StreakDay, type StreakState } from './streak';

/** La racha se reconstruye como máximo con este historial. */
export const STREAK_HISTORY_DAYS = 400;

export interface StreakPause {
  start: string;
  end: string;
  createdAt: string;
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

export async function loadStreak(): Promise<StreakView> {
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

  const start = dayKeyOffset(today, -(STREAK_HISTORY_DAYS - 1));
  const [trainedDates, pauses] = await Promise.all([
    loadTrainedDates(start),
    Promise.resolve(normalizePauses(profile.streakPauses)),
  ]);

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
    });
  }

  const activePause = pauses.find(pause => pauseCovers(pause, today)) ?? null;
  const nextPause = pauses.find(pause => pause.start > today) ?? null;

  return {
    kind: 'active',
    state: computeStreak(days, today),
    pauses,
    pausedUntil: activePause?.end ?? null,
    nextPause,
  };
}
