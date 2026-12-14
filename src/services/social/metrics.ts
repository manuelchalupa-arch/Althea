/**
 * Métricas de entrenamiento para rankings y logros.
 *
 * Todo se calcula desde series COMPLETED y fechas locales. El RPE es opcional:
 * solo ajusta la carga interna, nunca el volumen mostrado. Sin sensores ni
 * Bluetooth en esta versión.
 */
import { dayKeyOffset, daysBetween, weekStartKey } from '@/utils/dates';

export const GROWTH_CAP_PCT = 50;

export interface MetricSetInput {
  reps?: number;
  weightKg?: number | null;
  status: string;
}

export interface MetricSessionInput {
  sessionId: string;
  date: string;
  startedAt?: string;
  endedAt?: string;
  completedAt?: string;
  totalPausedDurationSec?: number;
  status: string;
  sets: MetricSetInput[];
  rpe?: number;
}

export interface SessionMetrics {
  sessionId: string;
  date: string;
  volumeKg: number;
  reps: number;
  bodyweightReps: number;
  durationMin: number;
  densityKgPerMin: number;
  e1rmKg: number;
  rpeFactor: number;
  adjustedVolumeKg: number;
}

export interface MetricTotals {
  sessions7d: number;
  sessions28d: number;
  weekVolumeKg: number;
  monthVolumeKg: number;
  avgDensity: number;
  e1rmBest: number;
  calibrated: boolean;
  growthPct: number | null;
}

export function rpeFactor(rpe?: number): number {
  const value = Number(rpe);
  if (!Number.isFinite(value) || value < 1 || value > 10) {
    return 1;
  }
  return Math.min(1.25, Math.max(0.75, 1 + (value - 5) * 0.05));
}

export function epley(weightKg: number, reps: number): number {
  if (weightKg <= 0 || reps <= 0 || reps > 30) {
    return 0;
  }
  return weightKg * (1 + reps / 30);
}

function durationMinutes(session: MetricSessionInput): number {
  if (!session.startedAt) {
    return 0;
  }
  const end = session.endedAt ?? session.completedAt;
  if (!end) {
    return 0;
  }
  const start = Date.parse(session.startedAt);
  const finish = Date.parse(end);
  if (!Number.isFinite(start) || !Number.isFinite(finish) || finish <= start) {
    return 0;
  }
  const paused = Math.max(0, Number(session.totalPausedDurationSec) || 0);
  const minutes = (finish - start) / 60000 - paused / 60;
  return minutes > 0 ? Math.min(300, minutes) : 0;
}

export function computeSessionMetrics(session: MetricSessionInput): SessionMetrics {
  let volumeKg = 0;
  let reps = 0;
  let bodyweightReps = 0;
  let e1rmKg = 0;

  for (const set of session.sets) {
    if (set.status !== 'COMPLETED') {
      continue;
    }
    const setReps = Math.max(0, Number(set.reps) || 0);
    const weight = Number(set.weightKg);
    reps += setReps;
    if (Number.isFinite(weight) && weight > 0) {
      volumeKg += setReps * weight;
      e1rmKg = Math.max(e1rmKg, epley(weight, setReps));
    } else {
      bodyweightReps += setReps;
    }
  }

  const durationMin = durationMinutes(session);
  const factor = rpeFactor(session.rpe);

  return {
    sessionId: session.sessionId,
    date: session.date,
    volumeKg: Math.round(volumeKg * 10) / 10,
    reps,
    bodyweightReps,
    durationMin: Math.round(durationMin * 10) / 10,
    densityKgPerMin: durationMin > 0 ? Math.round((volumeKg / durationMin) * 10) / 10 : 0,
    e1rmKg: Math.round(e1rmKg * 10) / 10,
    rpeFactor: factor,
    adjustedVolumeKg: Math.round(volumeKg * factor * 10) / 10,
  };
}

function average(values: number[]): number {
  if (!values.length) {
    return 0;
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function pctChange(current: number, base: number): number | null {
  if (base <= 0 || current <= 0) {
    return null;
  }
  return Math.max(-GROWTH_CAP_PCT, Math.min(GROWTH_CAP_PCT, ((current - base) / base) * 100));
}

/**
 * Agrega sesiones ya ordenadas o no: el orden se normaliza por fecha.
 * La calibración termina a los 14 días o con 6 sesiones; hasta entonces el
 * crecimiento es `null` (se muestra "calibrando", nunca un número inventado).
 */
export function aggregateMetrics(sessions: MetricSessionInput[], today: string): MetricTotals {
  const metrics = sessions
    .map(computeSessionMetrics)
    .filter(item => item.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));

  const weekStart = weekStartKey(today);
  const monthStart = dayKeyOffset(today, -27);
  const inWeek = metrics.filter(item => item.date >= weekStart);
  const inMonth = metrics.filter(item => item.date >= monthStart);

  const firstDate = metrics[0]?.date;
  const calibrationDays = firstDate ? daysBetween(firstDate, today) + 1 : 0;
  const calibrated = metrics.length >= 6 || calibrationDays >= 14;

  const baselineCount = Math.min(6, metrics.length);
  const baseline = metrics.slice(0, baselineCount);
  const current = metrics.slice(baselineCount);
  const currentCount = Math.min(6, current.length);
  const currentSample = currentCount ? current.slice(-currentCount) : [];

  let growthPct: number | null = null;
  if (calibrated && currentSample.length > 0) {
    const volumeGrowth = pctChange(
      average(currentSample.map(item => item.volumeKg)),
      average(baseline.map(item => item.volumeKg))
    );
    // e1RM 0 significa "sin series con carga", no "fuerza cero": se excluye.
    const e1rmBase = average(baseline.map(item => item.e1rmKg).filter(value => value > 0));
    const e1rmGrowth = pctChange(
      average(currentSample.map(item => item.e1rmKg).filter(value => value > 0)),
      e1rmBase
    );
    const samples = [volumeGrowth, e1rmGrowth].filter((value): value is number => value !== null);
    growthPct = samples.length ? Math.round(average(samples) * 10) / 10 : null;
  }

  return {
    sessions7d: inWeek.length,
    sessions28d: inMonth.length,
    weekVolumeKg: Math.round(inWeek.reduce((sum, item) => sum + item.volumeKg, 0)),
    monthVolumeKg: Math.round(inMonth.reduce((sum, item) => sum + item.volumeKg, 0)),
    avgDensity:
      Math.round(
        average(inMonth.filter(item => item.durationMin > 0).map(item => item.densityKgPerMin)) * 10
      ) / 10,
    e1rmBest: Math.round(Math.max(0, ...metrics.map(item => item.e1rmKg)) * 10) / 10,
    calibrated,
    growthPct,
  };
}
