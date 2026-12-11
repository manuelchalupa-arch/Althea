/**
 * Motor de Energía / Puntos de Impulso.
 *
 * Reglas deterministas y sin estado externo: recibe los pilares de cada día y
 * devuelve puntos, racha y resultado por día. Máximo 3 puntos; un fallo aislado
 * por semana lo absorbe el congelamiento; 7 días perfectos recuperan 1 punto.
 * El día de hoy nunca resta (gracia de 24 h para cargas retroactivas).
 */
import { weekStartKey } from '@/utils/dates';

export const MAX_ENERGY = 3;
export const ENERGY_WINDOW_DAYS = 28;
export const PERFECT_DAYS_PER_POINT = 7;

export type PillarStatus = 'met' | 'pending' | 'missed' | 'rest';
export type EnergyDayStatus =
  'perfect' | 'partial' | 'failed' | 'frozen' | 'protected' | 'neutral' | 'pending';

export interface EnergyDayInput {
  date: string;
  plannedTraining: boolean;
  plannedRest: boolean;
  trained: boolean;
  restChecked: boolean;
  hydration: 'met' | 'missed' | 'no-goal';
  weighedWeek: boolean;
  weekComplete: boolean;
}

export interface EnergyDayResult {
  date: string;
  status: EnergyDayStatus;
  freezeUsed: boolean;
  pillars: {
    training: PillarStatus;
    rest: PillarStatus;
    hydration: PillarStatus;
    weigh: PillarStatus;
  };
}

export interface EnergyState {
  points: number;
  maxPoints: number;
  /** Progreso hacia el próximo punto (0..6). */
  perfectDays: number;
  perfectDaysTotal: number;
  freezesUsed: number;
  days: EnergyDayResult[];
  today: EnergyDayResult | null;
  message: string;
}

function pillarsFor(day: EnergyDayInput): EnergyDayResult['pillars'] {
  const training: PillarStatus = day.trained
    ? 'met'
    : day.plannedRest
      ? 'rest'
      : day.plannedTraining
        ? 'missed'
        : 'pending';
  const rest: PillarStatus = day.plannedRest || day.restChecked ? 'met' : 'missed';
  const hydration: PillarStatus = day.hydration === 'missed' ? 'missed' : 'met';
  const weigh: PillarStatus = day.weighedWeek || !day.weekComplete ? 'met' : 'missed';
  return { training, rest, hydration, weigh };
}

function messageFor(points: number, today: EnergyDayResult | null): string {
  if (!today) {
    return 'Aún no hay datos de hoy. Tu energía se calcula con lo que registres.';
  }
  if (today.pillars.training === 'rest') {
    return 'Hoy toca descanso: sostener el ritmo también es parte del plan.';
  }
  if (points === MAX_ENERGY) {
    return 'Tu impulso está al máximo. Mantener el equilibrio ya es progresar.';
  }
  if (points === 2) {
    return 'Vas bien. Un día a la vez alcanza.';
  }
  if (points === 1) {
    return 'Queda espacio para recuperar el ritmo, sin prisa.';
  }
  return 'Hoy es un buen día para retomar. Sin culpa y a tu paso.';
}

export function computeEnergy(days: EnergyDayInput[], today: string): EnergyState {
  const ordered = [...days]
    .filter((day, index, list) => list.findIndex(other => other.date === day.date) === index)
    .sort((a, b) => a.date.localeCompare(b.date));

  let points = MAX_ENERGY;
  let streak = 0;
  let perfectTotal = 0;
  const freezesByWeek = new Map<string, number>();
  const results: EnergyDayResult[] = [];
  let todayResult: EnergyDayResult | null = null;

  const awardPerfectDay = () => {
    streak += 1;
    perfectTotal += 1;
    if (streak >= PERFECT_DAYS_PER_POINT) {
      if (points < MAX_ENERGY) {
        points += 1;
        streak -= PERFECT_DAYS_PER_POINT;
      } else {
        streak = PERFECT_DAYS_PER_POINT - 1;
      }
    }
  };

  for (const day of ordered) {
    if (day.date > today) {
      continue;
    }
    const pillars = pillarsFor(day);
    const week = weekStartKey(day.date);

    if (day.date === today) {
      todayResult = { date: day.date, status: 'pending', freezeUsed: false, pillars };
      results.push(todayResult);
      continue;
    }

    if (day.plannedRest) {
      // El descanso planificado nunca resta, pero un día perfecto sigue
      // exigiendo hidratación y pesaje cuando corresponden.
      const balanced = pillars.hydration === 'met' && pillars.weigh === 'met';
      if (balanced) {
        awardPerfectDay();
      } else {
        streak = 0;
      }
      results.push({
        date: day.date,
        status: balanced ? 'protected' : 'partial',
        freezeUsed: false,
        pillars,
      });
      continue;
    }

    if (!day.plannedTraining && !day.trained) {
      results.push({ date: day.date, status: 'neutral', freezeUsed: false, pillars });
      continue;
    }

    if (!day.trained) {
      const used = freezesByWeek.get(week) ?? 0;
      if (used < 1) {
        freezesByWeek.set(week, used + 1);
        results.push({ date: day.date, status: 'frozen', freezeUsed: true, pillars });
      } else {
        points = Math.max(0, points - 1);
        streak = 0;
        results.push({ date: day.date, status: 'failed', freezeUsed: false, pillars });
      }
      continue;
    }

    const balanced =
      pillars.rest === 'met' && pillars.hydration === 'met' && pillars.weigh === 'met';
    if (balanced) {
      awardPerfectDay();
      results.push({ date: day.date, status: 'perfect', freezeUsed: false, pillars });
    } else {
      streak = 0;
      results.push({ date: day.date, status: 'partial', freezeUsed: false, pillars });
    }
  }

  const freezesUsed = freezesByWeek.get(weekStartKey(today)) ?? 0;

  return {
    points,
    maxPoints: MAX_ENERGY,
    perfectDays: streak,
    perfectDaysTotal: perfectTotal,
    freezesUsed,
    days: results,
    today: todayResult,
    message: messageFor(points, todayResult),
  };
}
