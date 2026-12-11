/**
 * Carga los datos locales que alimentan la Energía y las métricas del módulo
 * social. Sin red: todo sale de Dexie. El plan sale del ciclo activo; un día
 * sin plan y sin sesión es neutral (no penaliza).
 */
import { db } from '@/services/storage/db';
import type { PostWorkoutSurvey } from '@/services/training/domain';
import { getCycleFromProfile, getTrainingDayForDate } from '@/utils/cycle';
import { dayKeyOffset, todayKey, weekStartKey } from '@/utils/dates';
import { computeEnergy, ENERGY_WINDOW_DAYS, type EnergyDayInput, type EnergyState } from './energy';
import {
  aggregateMetrics,
  computeSessionMetrics,
  type MetricSessionInput,
  type MetricTotals,
  type SessionMetrics,
} from './metrics';

const TRAINED_STATUSES = new Set(['COMPLETED', 'PARTIAL']);

export interface SocialMetricsBundle {
  sessions: MetricSessionInput[];
  perSession: SessionMetrics[];
  totals: MetricTotals;
}

function inWindow(keys: string[], start: string): Set<string> {
  return new Set(keys.filter(key => key >= start));
}

export async function loadEnergyState(): Promise<EnergyState> {
  const today = todayKey();
  const start = dayKeyOffset(today, -(ENERGY_WINDOW_DAYS - 1));

  const profileRaw = await db.userProfile.get('me').catch(() => null);
  const profile = profileRaw ?? null;
  const cycle = getCycleFromProfile(profile);
  const hasPlan = cycle.weekMap.some(day => day !== null);
  const cycleStart =
    typeof cycle.startDate === 'string' && cycle.startDate > start ? cycle.startDate : start;

  const [
    trainingSessions,
    cfResults,
    activitySessions,
    recoveryChecks,
    hydrationLogs,
    bottleLogs,
    measurements,
  ] = await Promise.all([
    db.trainingSessions
      .where('calendarDate')
      .aboveOrEqual(start)
      .toArray()
      .catch(() => []),
    db.cfResults
      .where('date')
      .aboveOrEqual(start)
      .toArray()
      .catch(() => []),
    db.activitySessions
      .where('calendarDate')
      .aboveOrEqual(start)
      .toArray()
      .catch(() => []),
    db.recoveryChecks
      .where('localDate')
      .aboveOrEqual(start)
      .toArray()
      .catch(() => []),
    db.hydrationLogs
      .where('localDate')
      .aboveOrEqual(start)
      .toArray()
      .catch(() => []),
    db.hydrationBottleLogs
      .where('localDate')
      .aboveOrEqual(start)
      .toArray()
      .catch(() => []),
    db.bodyMeasurements
      .where('localDate')
      .aboveOrEqual(start)
      .toArray()
      .catch(() => []),
  ]);

  const trainedDates = new Set<string>();
  for (const session of trainingSessions) {
    if (TRAINED_STATUSES.has(String(session.sessionStatus))) {
      trainedDates.add(String(session.calendarDate));
    }
  }
  for (const result of cfResults) {
    trainedDates.add(String(result.date));
  }
  for (const session of activitySessions) {
    trainedDates.add(String(session.calendarDate));
  }

  const restDates = inWindow(
    recoveryChecks.map(check => String(check.localDate)),
    start
  );
  const weighedWeeks = new Set(
    measurements
      .filter(item => Number(item.weightKg) > 0)
      .map(item => weekStartKey(String(item.localDate)))
  );

  const waterByDate = new Map<string, number>();
  for (const log of hydrationLogs) {
    const key = String(log.localDate);
    waterByDate.set(key, (waterByDate.get(key) ?? 0) + Number(log.amountMl || 0));
  }
  for (const log of bottleLogs) {
    const key = String(log.localDate);
    waterByDate.set(key, (waterByDate.get(key) ?? 0) + Number(log.amountMl || 0));
  }

  const goalMl = Number(profile?.hydrationGoalMl) || 0;
  const days: EnergyDayInput[] = [];
  for (let offset = 0; offset < ENERGY_WINDOW_DAYS; offset += 1) {
    const date = dayKeyOffset(start, offset);
    if (date < cycleStart) {
      continue;
    }
    const plan = hasPlan ? getTrainingDayForDate(date, cycle) : null;
    const week = weekStartKey(date);
    const weekEnd = dayKeyOffset(week, 6);
    const water = waterByDate.get(date) ?? 0;
    days.push({
      date,
      plannedTraining: Boolean(plan && !plan.isRest),
      plannedRest: Boolean(plan?.isRest),
      trained: trainedDates.has(date),
      restChecked: restDates.has(date),
      hydration: goalMl <= 0 ? 'no-goal' : water >= goalMl ? 'met' : 'missed',
      weighedWeek: weighedWeeks.has(week),
      weekComplete: weekEnd < today,
    });
  }

  return computeEnergy(days, today);
}

export async function loadMetrics(): Promise<SocialMetricsBundle> {
  const today = todayKey();
  const start = dayKeyOffset(today, -180);

  const [sessionsRaw, surveys] = await Promise.all([
    db.trainingSessions
      .where('calendarDate')
      .aboveOrEqual(start)
      .toArray()
      .catch(() => []),
    db.postWorkoutSurveys
      .where('calendarDate')
      .aboveOrEqual(start)
      .toArray()
      .catch(() => []),
  ]);

  const trainedSessions = sessionsRaw.filter(session =>
    TRAINED_STATUSES.has(String(session.sessionStatus))
  );
  const setRecords = trainedSessions.length
    ? await db.setRecords
        .where('sessionId')
        .anyOf(trainedSessions.map(session => session.sessionId))
        .toArray()
        .catch(() => [])
    : [];

  const setsBySession = new Map<string, MetricSessionInput['sets']>();
  for (const record of setRecords) {
    const set = record as {
      sessionId?: string;
      actualReps?: number;
      actualWeight?: number | null;
      status?: string;
    };
    if (!set.sessionId) {
      continue;
    }
    const list = setsBySession.get(set.sessionId) ?? [];
    list.push({
      reps: Number(set.actualReps) || 0,
      weightKg: typeof set.actualWeight === 'number' ? set.actualWeight : null,
      status: String(set.status || ''),
    });
    setsBySession.set(set.sessionId, list);
  }

  const rpeBySession = new Map<string, number>();
  for (const survey of surveys as PostWorkoutSurvey[]) {
    if (typeof survey.rpe === 'number' && survey.rpe >= 1 && survey.rpe <= 10) {
      rpeBySession.set(survey.sessionId, survey.rpe);
    }
  }

  const sessions: MetricSessionInput[] = trainedSessions.map(session => ({
    sessionId: session.sessionId,
    date: String(session.calendarDate),
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    completedAt: session.completedAt,
    totalPausedDurationSec: session.totalPausedDurationSec,
    status: String(session.sessionStatus),
    sets: setsBySession.get(session.sessionId) ?? [],
    rpe: rpeBySession.get(session.sessionId),
  }));

  return {
    sessions,
    perSession: sessions.map(computeSessionMetrics),
    totals: aggregateMetrics(sessions, today),
  };
}
