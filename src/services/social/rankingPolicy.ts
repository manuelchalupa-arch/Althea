/**
 * Política pura del ranking general: reserva de puestos, cálculo de puesto y
 * elegibilidad por cumplimiento de rutina. Todos los parámetros ajustables
 * viven acá. Ninguna función devuelve ni expone la cantidad de participantes.
 */
import type { StreakDay } from '@/services/streak/streak';
import { dayKeyOffset, weekStartKey } from '@/utils/dates';

export const RESERVED_TOP_COUNT = 20;
export const RESERVED_TOP_RELEASE_AT = 100;
export const ELIGIBILITY_WINDOW_DAYS = 28;
export const ELIGIBILITY_MIN_SESSIONS_PER_WEEK = 1;
export const STREAK_DAYS_MAX = 999;

export type RankingEligibilityReason = 'no-routine' | 'misses' | 'weekly-sessions' | 'paused-all';

export interface RankingEligibilityResult {
  eligible: boolean;
  reasons: RankingEligibilityReason[];
}

export interface RankingEligibilityInput {
  hasActiveRoutine: boolean;
  today: string;
  days: StreakDay[];
  /** Descansos de rutina por semana (clave lunes YYYY-MM-DD). */
  weekRestQuota?: Record<string, number>;
}

/**
 * Reserva activa mientras no se alcancen `RESERVED_TOP_RELEASE_AT` participantes.
 * Un conteo inválido o desconocido mantiene la reserva activa (nunca desbloquea
 * por error).
 */
export function isTopReserved(participantCount: number): boolean {
  return !Number.isFinite(participantCount) || participantCount < RESERVED_TOP_RELEASE_AT;
}

/** Puesto = elegibles estrictamente arriba + 1 + desplazamiento de reserva. */
export function positionForAbove(countAbove: number, reserved: boolean): number {
  const above = Number.isFinite(countAbove) ? Math.max(0, Math.floor(countAbove)) : 0;
  return above + 1 + (reserved ? RESERVED_TOP_COUNT : 0);
}

export function rankingPosition(countAbove: number, participantCount: number): number {
  return positionForAbove(countAbove, isTopReserved(participantCount));
}

export const RANKING_DAYS_CAP = 100;

/**
 * Puntaje del ranking: IP + días de uso (con tope). El IP solo mide el salto
 * reciente contra tu propia base; sin los días, un usuario de dos días con IP
 * alta pasa a quien lleva meses trabajando. Días desconocidos puntúan como 0.
 */
export function rankingScore(ip: number, daysActive: number | null | undefined): number {
  const base = Number.isFinite(ip) ? Math.max(0, Math.min(100, Math.round(ip))) : 0;
  const days = Number.isFinite(daysActive as number)
    ? Math.max(0, Math.floor(daysActive as number))
    : 0;
  return base + Math.min(days, RANKING_DAYS_CAP);
}

export function clampStreakDays(days: number): number {
  if (!Number.isFinite(days)) {
    return 0;
  }
  return Math.max(0, Math.min(STREAK_DAYS_MAX, Math.floor(days)));
}

/**
 * Elegibilidad ("cumple con su rutina") en los últimos `ELIGIBILITY_WINDOW_DAYS`
 * días: sin faltas (las fichas no cuentan: una falta cubierta igual descalifica),
 * al menos `ELIGIBILITY_MIN_SESSIONS_PER_WEEK` sesión por semana calendario ya
 * cerrada y racha no pausada todo el período. Hoy conserva la gracia de 24 h.
 */
export function computeRankingEligibility(
  input: RankingEligibilityInput
): RankingEligibilityResult {
  if (!input.hasActiveRoutine) {
    return { eligible: false, reasons: ['no-routine'] };
  }

  const { today, days } = input;
  const byDate = new Map<string, StreakDay>();
  for (const day of days) {
    if (day.date && day.date <= today) {
      byDate.set(day.date, day);
    }
  }

  const windowStart = dayKeyOffset(today, -(ELIGIBILITY_WINDOW_DAYS - 1));

  // Cuota semanal: la provista manda; si falta, se infiere de los descansos del plan.
  const inferred = new Map<string, number>();
  for (const day of byDate.values()) {
    if (!day.plannedRest) {
      continue;
    }
    const week = weekStartKey(day.date);
    inferred.set(week, (inferred.get(week) ?? 0) + 1);
  }
  const quotaFor = (week: string): number => input.weekRestQuota?.[week] ?? inferred.get(week) ?? 0;

  // Faltas en la ventana, clasificando igual que la racha v2 pero sin fichas.
  let hasMiss = false;
  const weekUsed = new Map<string, number>();
  const startWeek = weekStartKey(windowStart);
  const ordered = [...byDate.values()]
    .filter(day => day.date >= startWeek)
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const day of ordered) {
    if (day.paused || day.trained) {
      continue;
    }
    const week = weekStartKey(day.date);
    const used = weekUsed.get(week) ?? 0;
    const candidateRest = day.plannedRest || day.restMarked === true;
    if (candidateRest) {
      if (used < quotaFor(week)) {
        weekUsed.set(week, used + 1);
        continue;
      }
      if (day.plannedTraining && day.date !== today && day.date >= windowStart) {
        hasMiss = true;
      }
      continue;
    }
    if (day.plannedTraining && day.date !== today && day.date >= windowStart) {
      hasMiss = true;
    }
  }

  // Al menos una sesión por semana calendario ya cerrada dentro de la ventana.
  // La semana en curso todavía se puede cumplir hoy.
  let weeklySessionsOk = true;
  if (ELIGIBILITY_MIN_SESSIONS_PER_WEEK > 0) {
    const requiredWeeks = new Set<string>();
    for (let offset = 0; offset < ELIGIBILITY_WINDOW_DAYS; offset += 1) {
      const date = dayKeyOffset(windowStart, offset);
      const week = weekStartKey(date);
      if (dayKeyOffset(week, 6) < today) {
        requiredWeeks.add(week);
      }
    }
    const sessionsByWeek = new Map<string, number>();
    for (const day of byDate.values()) {
      if (!day.trained || day.date < windowStart || day.date > today) {
        continue;
      }
      const week = weekStartKey(day.date);
      sessionsByWeek.set(week, (sessionsByWeek.get(week) ?? 0) + 1);
    }
    for (const week of requiredWeeks) {
      if ((sessionsByWeek.get(week) ?? 0) < ELIGIBILITY_MIN_SESSIONS_PER_WEEK) {
        weeklySessionsOk = false;
        break;
      }
    }
  }

  // Racha pausada durante todos los días de la ventana.
  let pausedEveryDay = true;
  for (let offset = 0; offset < ELIGIBILITY_WINDOW_DAYS; offset += 1) {
    const date = dayKeyOffset(windowStart, offset);
    if (!byDate.get(date)?.paused) {
      pausedEveryDay = false;
      break;
    }
  }

  const reasons: RankingEligibilityReason[] = [];
  if (hasMiss) {
    reasons.push('misses');
  }
  if (!weeklySessionsOk) {
    reasons.push('weekly-sessions');
  }
  if (pausedEveryDay) {
    reasons.push('paused-all');
  }
  return { eligible: reasons.length === 0, reasons };
}
