/**
 * Motor puro de la racha individual. Recibe los días ya resueltos (plan,
 * entrenamiento y pausa) y devuelve el estado sin tocar red ni Dexie.
 *
 * Reglas v1: entreno cumplido +1; descanso planificado +1; falta −5 (−10 si la
 * anterior también falló) con piso 0; una ficha cubre la falta; 7 días válidos
 * consecutivos dan 1 ficha (máx. 5); la pausa congela incluso si hay entreno;
 * hoy pendiente no penaliza (gracia de 24 h). La racha nunca usa peso,
 * hidratación ni nutrición.
 *
 * Reglas v2 (cuota semanal + penales suaves): el descanso válido por semana es
 * una cuota R igual a los días de descanso de la rutina (o marcas "Hoy
 * descanso" activas) en orden cronológico; la primera falta sin ficha no resta
 * (queda "en riesgo"), la segunda resta MISS_PENALTY y la tercera o más
 * CONSECUTIVE_MISS_PENALTY. Todo valor editable vive en este archivo.
 */
import { weekStartKey } from '@/utils/dates';

export const MAX_CHIPS = 5;
export const VALID_DAYS_PER_CHIP = 7;
export const MISS_PENALTY = 5;
export const CONSECUTIVE_MISS_PENALTY = 10;
/** v2: primera falta consecutiva sin ficha (marca "racha en riesgo"). */
export const FIRST_MISS_PENALTY = 0;

export type StreakTodayStatus = 'trained' | 'rest' | 'pending' | 'missed' | 'paused' | 'none';

export interface StreakDay {
  date: string;
  plannedTraining: boolean;
  plannedRest: boolean;
  trained: boolean;
  paused: boolean;
  /** v2: marca "Hoy descanso" activa (no cancelada) para este día. */
  restMarked?: boolean;
}

export interface StreakState {
  days: number;
  maxDays: number;
  chips: number;
  /** Días válidos consecutivos hacia la próxima ficha (0..6). */
  validRun: number;
  todayStatus: StreakTodayStatus;
  /** La última falta no fue cubierta por ficha (para −10). */
  lastFailed: boolean;
  /** v2: faltas consecutivas sin ficha (0 = sin riesgo). */
  consecutiveMisses?: number;
  /** v2: hay una falta sin ficha pendiente ("racha en riesgo"). */
  atRisk?: boolean;
  /** v2: descansos válidos usados en la semana de `today`. */
  restUsedThisWeek?: number;
  /** v2: cupo R de descansos de la semana de `today`. */
  restLimitThisWeek?: number;
}

function indexDays(days: StreakDay[], today: string): StreakDay[] {
  const byDate = new Map<string, StreakDay>();
  for (const day of days) {
    if (day.date && day.date <= today) {
      byDate.set(day.date, day);
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function computeStreak(days: StreakDay[], today: string): StreakState {
  const ordered = indexDays(days, today);

  let streakDays = 0;
  let maxDays = 0;
  let chips = 0;
  let validRun = 0;
  let lastFailed = false;
  let todayStatus: StreakTodayStatus = 'none';

  const awardValidDay = () => {
    validRun += 1;
    if (validRun >= VALID_DAYS_PER_CHIP) {
      chips = Math.min(MAX_CHIPS, chips + 1);
      validRun = 0;
    }
  };

  for (const day of ordered) {
    const isToday = day.date === today;

    if (day.paused) {
      // La pausa gana siempre: no suma, no resta, no consume ficha.
      lastFailed = false;
      validRun = 0;
      if (isToday) {
        todayStatus = 'paused';
      }
      continue;
    }

    if (day.trained || day.plannedRest) {
      streakDays += 1;
      maxDays = Math.max(maxDays, streakDays);
      awardValidDay();
      lastFailed = false;
      if (isToday) {
        todayStatus = day.trained ? 'trained' : 'rest';
      }
      continue;
    }

    if (day.plannedTraining) {
      if (isToday) {
        // Gracia de 24 h: el día de hoy todavía se puede cumplir.
        todayStatus = 'pending';
        continue;
      }
      validRun = 0;
      if (chips > 0) {
        chips -= 1;
        lastFailed = false;
      } else {
        streakDays = Math.max(
          0,
          streakDays - (lastFailed ? CONSECUTIVE_MISS_PENALTY : MISS_PENALTY)
        );
        lastFailed = true;
      }
      continue;
    }

    // Día sin plan y sin entreno: neutral (no inventa faltas).
    validRun = 0;
    lastFailed = false;
  }

  return { days: streakDays, maxDays, chips, validRun, todayStatus, lastFailed };
}

export interface StreakV2Options {
  /**
   * Descansos de rutina por semana (clave lunes YYYY-MM-DD). Si falta una
   * semana, se infiere contando los días `plannedRest` presentes.
   */
  weekRestQuota?: Record<string, number>;
}

export function computeStreakV2(
  days: StreakDay[],
  today: string,
  options: StreakV2Options = {}
): StreakState {
  const ordered = indexDays(days, today);

  const inferredQuota = new Map<string, number>();
  for (const day of ordered) {
    if (!day.plannedRest) {
      continue;
    }
    const week = weekStartKey(day.date);
    inferredQuota.set(week, (inferredQuota.get(week) ?? 0) + 1);
  }
  const quotaFor = (week: string): number =>
    options.weekRestQuota?.[week] ?? inferredQuota.get(week) ?? 0;

  let streakDays = 0;
  let maxDays = 0;
  let chips = 0;
  let validRun = 0;
  let consecutiveMisses = 0;
  let todayStatus: StreakTodayStatus = 'none';
  const weekUsed: Record<string, number> = {};

  const awardValidDay = () => {
    validRun += 1;
    if (validRun >= VALID_DAYS_PER_CHIP) {
      chips = Math.min(MAX_CHIPS, chips + 1);
      validRun = 0;
    }
  };

  const resetFailure = () => {
    consecutiveMisses = 0;
  };

  const applyMiss = () => {
    validRun = 0;
    if (chips > 0) {
      chips -= 1;
      resetFailure();
      return;
    }
    consecutiveMisses += 1;
    const penalty =
      consecutiveMisses === 1
        ? FIRST_MISS_PENALTY
        : consecutiveMisses === 2
          ? MISS_PENALTY
          : CONSECUTIVE_MISS_PENALTY;
    streakDays = Math.max(0, streakDays - penalty);
  };

  for (const day of ordered) {
    const isToday = day.date === today;

    if (day.paused) {
      resetFailure();
      validRun = 0;
      if (isToday) {
        todayStatus = 'paused';
      }
      continue;
    }

    if (day.trained) {
      streakDays += 1;
      maxDays = Math.max(maxDays, streakDays);
      awardValidDay();
      resetFailure();
      if (isToday) {
        todayStatus = 'trained';
      }
      continue;
    }

    const week = weekStartKey(day.date);
    const candidateRest = day.plannedRest || day.restMarked === true;
    if (candidateRest) {
      const used = weekUsed[week] ?? 0;
      if (used < quotaFor(week)) {
        weekUsed[week] = used + 1;
        streakDays += 1;
        maxDays = Math.max(maxDays, streakDays);
        awardValidDay();
        resetFailure();
        if (isToday) {
          todayStatus = 'rest';
        }
        continue;
      }
      // Cupo agotado: el excedente solo es falta si era día de entreno planificado.
      if (day.plannedTraining) {
        if (isToday) {
          todayStatus = 'pending';
          continue;
        }
        applyMiss();
        continue;
      }
      // Descanso del plan excedido o marca en día sin plan: neutral.
      validRun = 0;
      resetFailure();
      continue;
    }

    if (day.plannedTraining) {
      if (isToday) {
        // Gracia de 24 h: el día de hoy todavía se puede cumplir.
        todayStatus = 'pending';
        continue;
      }
      applyMiss();
      continue;
    }

    // Día sin plan y sin entreno: neutral (no inventa faltas).
    validRun = 0;
    resetFailure();
  }

  const todayWeek = weekStartKey(today);
  return {
    days: streakDays,
    maxDays,
    chips,
    validRun,
    todayStatus,
    lastFailed: consecutiveMisses > 0,
    consecutiveMisses,
    atRisk: consecutiveMisses > 0,
    restUsedThisWeek: weekUsed[todayWeek] ?? 0,
    restLimitThisWeek: quotaFor(todayWeek),
  };
}
