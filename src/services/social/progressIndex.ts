/**
 * Motor puro del Índice de Progreso (IP). Compara la ventana actual de 28 días
 * contra la base propia (primeras 6 sesiones dentro de los primeros 14 días),
 * normaliza la fuerza, las reps y los isométricos por peso corporal y mapea el
 * cambio a 0-100 con tope ±50 %. No usa red, Dexie ni nutrición.
 */
import { dayKeyOffset, daysBetween } from '@/utils/dates';
import { epley } from './metrics';

export const PROGRESS_WINDOW_DAYS = 28;
export const BASELINE_MAX_SESSIONS = 6;
export const BASELINE_MAX_DAYS = 14;
export const GROWTH_CAP_PCT = 50;

export const PILLAR_WEIGHTS = {
  strength: 45,
  reps: 15,
  isometrics: 15,
  consistency: 15,
  hydration: 10,
} as const;

export type ProgressPillar = keyof typeof PILLAR_WEIGHTS;

export type MeasurementMode = 'WEIGHT_REPS' | 'REPS' | 'DURATION';

export interface ProgressSetInput {
  exerciseId: string;
  mode?: MeasurementMode;
  reps?: number;
  weightKg?: number | null;
  durationSec?: number;
  status: string;
}

export interface ProgressSessionInput {
  sessionId: string;
  date: string;
  sets: ProgressSetInput[];
}

export interface WeightMeasurement {
  date: string;
  weightKg: number;
}

export interface HydrationDay {
  date: string;
  waterMl: number;
  goalMl: number;
}

export interface ProgressInput {
  today: string;
  sessions: ProgressSessionInput[];
  measurements: WeightMeasurement[];
  plannedDates: string[];
  trainedDates: string[];
  hydrationDays: HydrationDay[];
}

export interface ProgressIndexResult {
  ip: number | null;
  calibrated: boolean;
  weightMode: 'relative' | 'absolute';
  weightBaseKg: number | null;
  weightCurrentKg: number | null;
  pillars: Record<ProgressPillar, number | null>;
  activePillars: ProgressPillar[];
  sessionsBase: number;
  sessionsCurrent: number;
  constancyDone: number;
  constancyPlanned: number;
  hydrationDays: number;
}

export interface ProgressSessionRef {
  sessionId: string;
  date: string;
}

export interface ProgressSelection<T extends ProgressSessionRef> {
  baseline: T[];
  current: T[];
  calibrated: boolean;
  firstDate: string | null;
}

export function emptyProgressIndex(): ProgressIndexResult {
  return {
    ip: null,
    calibrated: false,
    weightMode: 'absolute',
    weightBaseKg: null,
    weightCurrentKg: null,
    pillars: {
      strength: null,
      reps: null,
      isometrics: null,
      consistency: null,
      hydration: null,
    },
    activePillars: [],
    sessionsBase: 0,
    sessionsCurrent: 0,
    constancyDone: 0,
    constancyPlanned: 0,
    hydrationDays: 0,
  };
}

/**
 * Base = sesiones dentro de los primeros 14 días, con tope de 6. Actual = las
 * sesiones de la ventana de 28 días que no pertenecen a la base.
 */
export function selectProgressSessions<T extends ProgressSessionRef>(
  sessions: T[],
  today: string
): ProgressSelection<T> {
  const ordered = [...sessions]
    .filter(session => session.date && session.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.sessionId.localeCompare(b.sessionId));
  if (!ordered.length) {
    return { baseline: [], current: [], calibrated: false, firstDate: null };
  }
  const firstDate = ordered[0].date;
  const limitDate = dayKeyOffset(firstDate, BASELINE_MAX_DAYS - 1);
  const baseline: T[] = [];
  for (const session of ordered) {
    if (session.date > limitDate || baseline.length >= BASELINE_MAX_SESSIONS) {
      break;
    }
    baseline.push(session);
  }
  const calibrated =
    ordered.length >= BASELINE_MAX_SESSIONS ||
    daysBetween(firstDate, today) + 1 >= BASELINE_MAX_DAYS;
  const baselineIds = new Set(baseline.map(session => session.sessionId));
  const currentStart = dayKeyOffset(today, -(PROGRESS_WINDOW_DAYS - 1));
  const current = ordered.filter(
    session => session.date >= currentStart && !baselineIds.has(session.sessionId)
  );
  return { baseline, current, calibrated, firstDate };
}

function average(values: number[]): number {
  if (!values.length) {
    return 0;
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Promedio dentro de la ventana; si no hay, la medición anterior más cercana. */
function windowWeight(
  measurements: WeightMeasurement[],
  start: string,
  end: string
): number | null {
  const valid = measurements.filter(
    item => Number.isFinite(item.weightKg) && item.weightKg > 0 && item.date <= end
  );
  const inWindow = valid.filter(item => item.date >= start);
  if (inWindow.length) {
    return average(inWindow.map(item => item.weightKg));
  }
  const before = valid
    .filter(item => item.date < start)
    .sort((a, b) => a.date.localeCompare(b.date));
  return before.length ? before[before.length - 1].weightKg : null;
}

function inferMode(set: ProgressSetInput): MeasurementMode {
  if (set.mode === 'WEIGHT_REPS' || set.mode === 'REPS' || set.mode === 'DURATION') {
    return set.mode;
  }
  if (Number(set.durationSec) > 0) {
    return 'DURATION';
  }
  if (Number(set.weightKg) > 0) {
    return 'WEIGHT_REPS';
  }
  return 'REPS';
}

interface ExerciseAggregate {
  e1rm: number;
  repsAverage: number;
  secondsAverage: number;
}

/** e1RM máximo del ejercicio y promedio de reps/segundos por sesión. */
function aggregateExercises(sessions: ProgressSessionInput[]): Map<string, ExerciseAggregate> {
  const totals = new Map<
    string,
    {
      e1rm: number;
      repsTotal: number;
      repsSessions: number;
      secondsTotal: number;
      secondsSessions: number;
    }
  >();

  for (const session of sessions) {
    const perSession = new Map<string, { e1rm: number; reps: number; seconds: number }>();
    for (const set of session.sets) {
      if (set.status !== 'COMPLETED') {
        continue;
      }
      const reps = Math.max(0, Number(set.reps) || 0);
      const weight = Number(set.weightKg);
      const seconds = Math.max(0, Number(set.durationSec) || 0);
      const entry = perSession.get(set.exerciseId) ?? { e1rm: 0, reps: 0, seconds: 0 };
      const mode = inferMode(set);
      if (mode === 'WEIGHT_REPS') {
        if (Number.isFinite(weight) && weight > 0 && reps > 0) {
          entry.e1rm = Math.max(entry.e1rm, epley(weight, reps));
        }
      } else if (mode === 'DURATION') {
        entry.seconds += seconds;
      } else {
        entry.reps += reps;
      }
      perSession.set(set.exerciseId, entry);
    }

    for (const [exerciseId, entry] of perSession) {
      const total = totals.get(exerciseId) ?? {
        e1rm: 0,
        repsTotal: 0,
        repsSessions: 0,
        secondsTotal: 0,
        secondsSessions: 0,
      };
      total.e1rm = Math.max(total.e1rm, entry.e1rm);
      if (entry.reps > 0) {
        total.repsTotal += entry.reps;
        total.repsSessions += 1;
      }
      if (entry.seconds > 0) {
        total.secondsTotal += entry.seconds;
        total.secondsSessions += 1;
      }
      totals.set(exerciseId, total);
    }
  }

  const result = new Map<string, ExerciseAggregate>();
  for (const [exerciseId, total] of totals) {
    result.set(exerciseId, {
      e1rm: total.e1rm,
      repsAverage: total.repsSessions ? total.repsTotal / total.repsSessions : 0,
      secondsAverage: total.secondsSessions ? total.secondsTotal / total.secondsSessions : 0,
    });
  }
  return result;
}

/** 0 % = 50 puntos, +50 % = 100, −50 % = 0. */
function progressScore(base: number, current: number): number | null {
  if (!(base > 0) || !(current > 0)) {
    return null;
  }
  const pct = ((current - base) / base) * 100;
  return 50 + clamp(pct, -GROWTH_CAP_PCT, GROWTH_CAP_PCT);
}

function averageScore(scores: number[]): number | null {
  return scores.length ? round1(average(scores)) : null;
}

export function computeProgressIndex(input: ProgressInput): ProgressIndexResult {
  const todaysSessions = input.sessions.filter(
    session => session.date && session.date <= input.today
  );
  const selection = selectProgressSessions(todaysSessions, input.today);
  const windowStart = dayKeyOffset(input.today, -(PROGRESS_WINDOW_DAYS - 1));

  const baseWeight = selection.baseline.length
    ? windowWeight(
        input.measurements,
        selection.baseline[0].date,
        selection.baseline[selection.baseline.length - 1].date
      )
    : null;
  const currentWeight = windowWeight(input.measurements, windowStart, input.today);
  const relative = baseWeight !== null && currentWeight !== null;
  const baseDivisor = relative ? baseWeight : 1;
  const currentDivisor = relative ? currentWeight : 1;

  const baseExercises = aggregateExercises(selection.baseline);
  const currentExercises = aggregateExercises(selection.current);

  const strengthScores: number[] = [];
  const repsScores: number[] = [];
  const isometricScores: number[] = [];
  for (const [exerciseId, base] of baseExercises) {
    const current = currentExercises.get(exerciseId);
    if (!current) {
      continue;
    }
    const strength = progressScore(base.e1rm / baseDivisor, current.e1rm / currentDivisor);
    if (strength !== null) {
      strengthScores.push(strength);
    }
    const reps = progressScore(
      base.repsAverage / baseDivisor,
      current.repsAverage / currentDivisor
    );
    if (reps !== null) {
      repsScores.push(reps);
    }
    const isometrics = progressScore(
      base.secondsAverage / baseDivisor,
      current.secondsAverage / currentDivisor
    );
    if (isometrics !== null) {
      isometricScores.push(isometrics);
    }
  }

  const trainedSet = new Set(input.trainedDates);
  const planned = [...new Set(input.plannedDates)].filter(
    date => date <= input.today && (date < input.today || trainedSet.has(date))
  );
  const constancyDone = planned.filter(date => trainedSet.has(date)).length;
  const consistency = planned.length
    ? round1(clamp((constancyDone / planned.length) * 100, 0, 100))
    : null;

  const hydrationDays = input.hydrationDays.filter(day => day.date < input.today && day.goalMl > 0);
  const hydration = hydrationDays.length
    ? round1(average(hydrationDays.map(day => clamp((day.waterMl / day.goalMl) * 100, 0, 100))))
    : null;

  const pillars: Record<ProgressPillar, number | null> = {
    strength: averageScore(strengthScores),
    reps: averageScore(repsScores),
    isometrics: averageScore(isometricScores),
    consistency,
    hydration,
  };
  const activePillars = (Object.keys(PILLAR_WEIGHTS) as ProgressPillar[]).filter(
    pillar => pillars[pillar] !== null
  );
  const totalWeight = activePillars.reduce((sum, pillar) => sum + PILLAR_WEIGHTS[pillar], 0);
  const ip =
    selection.calibrated && totalWeight > 0
      ? clamp(
          Math.round(
            activePillars.reduce(
              (sum, pillar) => sum + (pillars[pillar] as number) * PILLAR_WEIGHTS[pillar],
              0
            ) / totalWeight
          ),
          0,
          100
        )
      : null;

  return {
    ip,
    calibrated: selection.calibrated,
    weightMode: relative ? 'relative' : 'absolute',
    weightBaseKg: baseWeight !== null ? round1(baseWeight) : null,
    weightCurrentKg: currentWeight !== null ? round1(currentWeight) : null,
    pillars,
    activePillars,
    sessionsBase: selection.baseline.length,
    sessionsCurrent: selection.current.length,
    constancyDone,
    constancyPlanned: planned.length,
    hydrationDays: hydrationDays.length,
  };
}
