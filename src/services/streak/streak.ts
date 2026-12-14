/**
 * Motor puro de la racha individual. Recibe los días ya resueltos (plan,
 * entrenamiento y pausa) y devuelve el estado sin tocar red ni Dexie.
 *
 * Reglas: entreno cumplido +1; descanso planificado +1; falta −5 (−10 si la
 * anterior también falló) con piso 0; una ficha cubre la falta; 7 días válidos
 * consecutivos dan 1 ficha (máx. 5); la pausa congela incluso si hay entreno;
 * hoy pendiente no penaliza (gracia de 24 h). La racha nunca usa peso,
 * hidratación ni nutrición.
 */

export const MAX_CHIPS = 5;
export const VALID_DAYS_PER_CHIP = 7;
export const MISS_PENALTY = 5;
export const CONSECUTIVE_MISS_PENALTY = 10;

export type StreakTodayStatus = 'trained' | 'rest' | 'pending' | 'missed' | 'paused' | 'none';

export interface StreakDay {
  date: string;
  plannedTraining: boolean;
  plannedRest: boolean;
  trained: boolean;
  paused: boolean;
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
}

export function computeStreak(days: StreakDay[], today: string): StreakState {
  const byDate = new Map<string, StreakDay>();
  for (const day of days) {
    if (day.date && day.date <= today) {
      byDate.set(day.date, day);
    }
  }
  const ordered = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));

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
